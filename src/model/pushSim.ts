import type { Aabb } from '../game/room/collision';

/** A convex piece of a footprint on the floor (its corners in order) with its height range, metres. */
export interface Part {
  pts: [number, number][];
  lo: number;
  hi: number;
}

/** A pushed thing: its collider around its own spot, moved in place by stepPushed. */
export interface PushedBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** The collider, relative to (x, z). */
  parts: Part[];
  /** Whether other things run into it (collision on and the thing shown). */
  solid: boolean;
  heavy: boolean;
  /** Moving, or moved by one that is. Two resting things are left where the builder put them. */
  active: boolean;
}

/** The floor the things stay on: its bounding box and the walls standing inside it (absolute). */
export interface Floor {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  walls: Part[];
}

/** How much a heavy thing gives way next to a light one (1). */
const HEAVY_GIVE = 0.25;
/** Heights that only touch (one thing standing on another) are not a collision. */
const TOUCH = 0.05;
/** Corners of the polygon that stands for a cylinder. */
const ROUND = 16;

/** Solids as parts around (x, z): a box by its four corners, a cylinder as a many-sided one. */
export function partsOf(solids: readonly Aabb[], x: number, z: number): Part[] {
  return solids.map((b) => {
    const s = b.shape;
    let pts: [number, number][];
    if (s?.kind === 'cyl') {
      pts = Array.from({ length: ROUND }, (_, i): [number, number] => {
        const a = (i / ROUND) * Math.PI * 2;
        return [s.cx + s.r * Math.cos(a), s.cz + s.r * Math.sin(a)];
      });
    } else if (s) {
      // Local x runs along (cos, -sin), local z along (sin, cos).
      const at = (u: number, v: number): [number, number] => [s.cx + u * s.hx * s.cos + v * s.hz * s.sin, s.cz - u * s.hx * s.sin + v * s.hz * s.cos];
      pts = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
    } else {
      pts = [
        [b.minX, b.minZ],
        [b.maxX, b.minZ],
        [b.maxX, b.maxZ],
        [b.minX, b.maxZ],
      ];
    }
    return { pts: pts.map(([px, pz]): [number, number] => [px - x, pz - z]), lo: b.minY ?? -Infinity, hi: b.maxY ?? Infinity };
  });
}

interface Contact {
  /** Unit way from the first to the second, and how deep they are in each other along it. */
  nx: number;
  nz: number;
  depth: number;
}

/** The shortest way to part two convex pieces standing at (ax, az) and (bx, bz); null when clear. */
function partsContact(a: Part, ax: number, az: number, b: Part, bx: number, bz: number): Contact | null {
  if (a.lo >= b.hi - TOUCH || b.lo >= a.hi - TOUCH) return null;
  let best: Contact | null = null;
  for (const pts of [a.pts, b.pts]) {
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % pts.length]!;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 1e-9) continue;
      const nx = (q[1] - p[1]) / len;
      const nz = (p[0] - q[0]) / len;
      let a0 = Infinity;
      let a1 = -Infinity;
      let b0 = Infinity;
      let b1 = -Infinity;
      for (const [x, z] of a.pts) {
        const t = (x + ax) * nx + (z + az) * nz;
        a0 = Math.min(a0, t);
        a1 = Math.max(a1, t);
      }
      for (const [x, z] of b.pts) {
        const t = (x + bx) * nx + (z + bz) * nz;
        b0 = Math.min(b0, t);
        b1 = Math.max(b1, t);
      }
      const ahead = a1 - b0;
      const behind = b1 - a0;
      const depth = Math.min(ahead, behind);
      if (depth <= 1e-4) return null;
      if (!best || depth < best.depth) best = ahead <= behind ? { nx, nz, depth } : { nx: -nx, nz: -nz, depth };
    }
  }
  return best;
}

/** The deepest contact between two things. */
function contact(a: PushedBody, b: PushedBody): Contact | null {
  let best: Contact | null = null;
  for (const p of a.parts) {
    for (const q of b.parts) {
      const c = partsContact(p, a.x, a.z, q, b.x, b.z);
      if (c && (!best || c.depth > best.depth)) best = c;
    }
  }
  return best;
}

/** The bounds of a thing's whole collider around its spot. */
function extent(b: PushedBody) {
  const xs = b.parts.flatMap((p) => p.pts.map((v) => v[0]));
  const zs = b.parts.flatMap((p) => p.pts.map((v) => v[1]));
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

/** Puts a thing at (x, z), or as near as the walls let its collider stand. */
function place(b: PushedBody, x: number, z: number, floor: Floor): void {
  const e = extent(b);
  b.x = Math.min(floor.maxX - e.maxX, Math.max(floor.minX - e.minX, x));
  b.z = Math.min(floor.maxZ - e.maxZ, Math.max(floor.minZ - e.minZ, z));
  for (const wall of floor.walls) {
    for (const part of b.parts) {
      const c = partsContact(wall, 0, 0, part, b.x, b.z);
      if (!c) continue;
      b.x += c.nx * c.depth;
      b.z += c.nz * c.depth;
    }
  }
}

/**
 * How a round body at (x, z) meets a thing's collider: the gap to it (0 inside) and the way from
 * the body into the thing; null when farther than `radius`.
 */
export function touch(b: PushedBody, x: number, z: number, radius: number): { gap: number; nx: number; nz: number } | null {
  let best: { gap: number; nx: number; nz: number } | null = null;
  for (const { pts } of b.parts) {
    let gap = Infinity;
    let cx = 0;
    let cz = 0;
    let left = 0;
    let right = 0;
    let mx = 0;
    let mz = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % pts.length]!;
      const ex = q[0] - p[0];
      const ez = q[1] - p[1];
      const rx = x - b.x - p[0];
      const rz = z - b.z - p[1];
      if (ex * rz - ez * rx > 0) left++;
      else right++;
      const t = Math.min(1, Math.max(0, (rx * ex + rz * ez) / (ex * ex + ez * ez || 1)));
      const dx = t * ex - rx;
      const dz = t * ez - rz;
      const d = Math.hypot(dx, dz);
      if (d < gap) {
        gap = d;
        cx = dx;
        cz = dz;
      }
      mx += (b.x + p[0]) / pts.length;
      mz += (b.z + p[1]) / pts.length;
    }
    const inside = !left || !right;
    if (!inside && gap >= radius) continue;
    if (inside) gap = 0;
    if (best && gap >= best.gap) continue;
    // Inside (or on the very edge): the way is towards the piece's middle.
    if (gap < 1e-4) {
      cx = mx - x;
      cz = mz - z;
    }
    const d = Math.hypot(cx, cz);
    if (d < 1e-4) continue;
    best = { gap, nx: cx / d, nz: cz / d };
  }
  return best;
}

/**
 * Moves the pushed things `dt` seconds on: they bounce off the walls and off each other's colliders
 * and never end up inside one another (things already merged come apart once one is pushed).
 */
export function stepPushed(bodies: PushedBody[], dt: number, floor: Floor, bounce: number): void {
  const moving = bodies.filter((b) => b.active);
  if (!moving.length) return;
  // Short steps, so a fast thing does not jump through a thin one.
  const far = Math.max(...moving.map((b) => Math.hypot(b.vx, b.vz))) * dt;
  const thin = Math.min(
    ...bodies.map((b) => {
      const e = extent(b);
      return Math.min(e.maxX - e.minX, e.maxZ - e.minZ);
    }),
  );
  const steps = Math.min(32, Math.max(1, Math.ceil(far / Math.max(0.02, thin * 0.4))));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    for (const b of bodies) {
      if (!b.active) continue;
      const x = b.x + b.vx * h;
      const z = b.z + b.vz * h;
      place(b, x, z, floor);
      if (Math.abs(b.x - x) > 1e-9) b.vx = -b.vx * bounce;
      if (Math.abs(b.z - z) > 1e-9) b.vz = -b.vz * bounce;
    }
    for (let round = 0; round < 8; round++) {
      let touched = false;
      for (let m = 0; m < bodies.length; m++) {
        for (let n = m + 1; n < bodies.length; n++) {
          if (collide(bodies[m]!, bodies[n]!, floor, bounce)) touched = true;
        }
      }
      if (!touched) break;
    }
  }
}

/** Parts two overlapping things and bounces them apart. False when there was nothing to do. */
function collide(a: PushedBody, b: PushedBody, floor: Floor, bounce: number): boolean {
  if ((!a.active && !b.active) || !a.solid || !b.solid) return false;
  const c = contact(a, b);
  if (!c) return false;
  const { nx, nz } = c;
  const ia = a.heavy ? HEAVY_GIVE : 1;
  const ib = b.heavy ? HEAVY_GIVE : 1;
  /** Moves a thing `by` metres along the way from a to b (negative: back); how far it really got. */
  const move = (t: PushedBody, by: number) => {
    const was = t.x * nx + t.z * nz;
    place(t, t.x + nx * by, t.z + nz * by, floor);
    return t.x * nx + t.z * nz - was;
  };
  const gotA = -move(a, (-c.depth * ia) / (ia + ib));
  const gotB = move(b, (c.depth * ib) / (ia + ib));
  // One of them stands against a wall: the other takes the rest.
  let rest = c.depth - gotA - gotB;
  if (rest > 1e-4) rest += move(a, -rest);
  if (rest > 1e-4) move(b, rest);
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing > 0) {
    const j = ((1 + bounce) * closing) / (ia + ib);
    a.vx -= nx * j * ia;
    a.vz -= nz * j * ia;
    b.vx += nx * j * ib;
    b.vz += nz * j * ib;
  }
  a.active = true;
  b.active = true;
  return true;
}

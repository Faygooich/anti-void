/** A pushed thing on the floor: a circle with a height range, moved in place by stepPushed. */
export interface PushedBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
  r: number;
  /** Bottom and top, metres: things at different heights pass each other. */
  lo: number;
  hi: number;
  heavy: boolean;
  /** Moving, or moved by one that is. Two resting things are left where the builder put them. */
  active: boolean;
}

/** Brings a circle back inside the room. */
export type KeepInside = (x: number, z: number, r: number) => { x: number; z: number };

/** How much a heavy thing gives way next to a light one (1). */
const HEAVY_GIVE = 0.25;
/** Heights that only touch (one thing standing on another) are not a collision. */
const TOUCH = 0.05;

/**
 * Moves the pushed things `dt` seconds on: they bounce off the walls and off each other and never
 * end up inside one another (things already merged come apart as soon as one of them is pushed).
 */
export function stepPushed(bodies: PushedBody[], dt: number, keep: KeepInside, bounce: number): void {
  if (!bodies.some((b) => b.active)) return;
  // Short steps, so a fast thing does not jump through a small one.
  const far = Math.max(...bodies.map((b) => Math.hypot(b.vx, b.vz))) * dt;
  const small = Math.min(...bodies.map((b) => b.r));
  const steps = Math.min(24, Math.max(1, Math.ceil(far / (small * 0.5))));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    for (const b of bodies) {
      if (!b.active) continue;
      const x = b.x + b.vx * h;
      const z = b.z + b.vz * h;
      const at = keep(x, z, b.r);
      if (at.x !== x) b.vx = -b.vx * bounce;
      if (at.z !== z) b.vz = -b.vz * bounce;
      b.x = at.x;
      b.z = at.z;
    }
    for (let round = 0; round < 8; round++) {
      let touched = false;
      for (let m = 0; m < bodies.length; m++) {
        for (let n = m + 1; n < bodies.length; n++) {
          if (collide(bodies[m]!, bodies[n]!, keep, bounce)) touched = true;
        }
      }
      if (!touched) break;
    }
  }
}

/** Parts two overlapping things and bounces them apart. False when there was nothing to do. */
function collide(a: PushedBody, b: PushedBody, keep: KeepInside, bounce: number): boolean {
  if (!a.active && !b.active) return false;
  if (a.lo >= b.hi - TOUCH || b.lo >= a.hi - TOUCH) return false;
  const reach = a.r + b.r;
  let dx = b.x - a.x;
  let dz = b.z - a.z;
  let d = Math.hypot(dx, dz);
  if (d >= reach - 1e-4) return false;
  if (d < 1e-4) {
    // Exactly one inside the other: apart along the way they move, or along x.
    dx = a.vx - b.vx;
    dz = a.vz - b.vz;
    d = Math.hypot(dx, dz);
    if (d < 1e-4) {
      dx = 1;
      dz = 0;
      d = 1;
    }
  }
  const nx = dx / d;
  const nz = dz / d;
  const ia = a.heavy ? HEAVY_GIVE : 1;
  const ib = b.heavy ? HEAVY_GIVE : 1;
  const overlap = () => reach - ((b.x - a.x) * nx + (b.z - a.z) * nz);
  /** Moves a thing `by` metres along the line from a to b (negative: back). */
  const move = (t: PushedBody, by: number) => {
    const at = keep(t.x + nx * by, t.z + nz * by, t.r);
    t.x = at.x;
    t.z = at.z;
  };
  const deep = overlap();
  move(a, (-deep * ia) / (ia + ib));
  move(b, (deep * ib) / (ia + ib));
  // One of them stands against a wall: the other takes the rest.
  const rest = overlap();
  if (rest > 1e-4) {
    move(a, -rest);
    move(b, Math.max(0, overlap()));
  }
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

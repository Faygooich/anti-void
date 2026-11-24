import { shapeOf, type RoomShape } from '../../model/roomShape';
import type { RoomDimensions } from '../../types/subspace';

/**
 * The exact footprint of a solid that is not an axis-aligned box: a box turned about the vertical
 * (local x runs along (cos, -sin) in x/z, like the objects are turned) or a cylinder.
 */
export type Footprint =
  | { kind: 'obb'; cx: number; cz: number; hx: number; hz: number; cos: number; sin: number }
  | { kind: 'cyl'; cx: number; cz: number; r: number };

/**
 * A solid: its footprint on the floor plane plus, optionally, its height range. Solids with a
 * height are also platforms — a Матия can stand on top of them. `minX…maxZ` always bound the
 * footprint (a quick reject, and the whole footprint for a plain box); `shape` is the exact form
 * of a turned box or a cylinder inside those bounds.
 */
export interface Aabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Bottom and top of the box, metres. Without them the box is an endless wall. */
  minY?: number;
  maxY?: number;
  id?: string;
  shape?: Footprint;
  /**
   * While the solid is moving (a rule's glide, a turn): its footprint a frame ago. A body it runs
   * into is pushed out on the side it was on then, never through to the other side, however far the
   * solid went in one long frame.
   */
  was?: Footprint;
}

/** A point in a box footprint's own axes (x along (cos, -sin), as the objects are turned). */
function toLocal(f: { cx: number; cz: number; cos: number; sin: number }, x: number, z: number): { lx: number; lz: number } {
  const dx = x - f.cx;
  const dz = z - f.cz;
  return { lx: dx * f.cos - dz * f.sin, lz: dx * f.sin + dz * f.cos };
}

/** Tops lower than this above the feet are simply stepped onto (rugs, low steps, curbs). */
export const STEP_UP = 0.25;

/** How much of the body must be over a top to stand on it: a Матия doesn't hang on a corner by one toe. */
const GROUND_REACH = 0.7;

/** After a push-out the body is this far clear of the solid, so touching never counts as overlapping. */
const SKIN = 1e-5;

/** The moving body's vertical extent: feet height and how tall it is. */
export interface Body {
  y: number;
  height: number;
}

/** A box stops the body only where their heights overlap: jump over it, walk under it. */
function blocks(b: Aabb, body: Body | undefined): boolean {
  if (!body) return true;
  return body.y < (b.maxY ?? Infinity) - STEP_UP && body.y + body.height > (b.minY ?? -Infinity);
}

interface Push {
  /** Unit direction out of the solid, and how deep the circle is in it. */
  nx: number;
  nz: number;
  depth: number;
}

/** How a circle at (x, z) of `r` sits in a solid: null when clear, else the shortest way out. */
function overlap(b: Aabb, x: number, z: number, r: number): Push | null {
  if (x + r <= b.minX || x - r >= b.maxX || z + r <= b.minZ || z - r >= b.maxZ) return null;
  const s = b.shape;
  if (s?.kind === 'cyl') {
    const dx = x - s.cx;
    const dz = z - s.cz;
    const d = Math.hypot(dx, dz);
    const sum = s.r + r;
    if (d >= sum) return null;
    return d < 1e-9 ? { nx: 1, nz: 0, depth: sum } : { nx: dx / d, nz: dz / d, depth: sum - d };
  }
  const cx = s ? s.cx : (b.minX + b.maxX) / 2;
  const cz = s ? s.cz : (b.minZ + b.maxZ) / 2;
  const hx = s ? s.hx : (b.maxX - b.minX) / 2;
  const hz = s ? s.hz : (b.maxZ - b.minZ) / 2;
  const cos = s ? s.cos : 1;
  const sin = s ? s.sin : 0;
  const { lx, lz } = toLocal({ cx, cz, cos, sin }, x, z);
  const ex = lx - Math.min(hx, Math.max(-hx, lx));
  const ez = lz - Math.min(hz, Math.max(-hz, lz));
  const d = Math.hypot(ex, ez);
  let nlx: number;
  let nlz: number;
  let depth: number;
  // A moving solid: out on the side the body was on a frame ago, when the centre got in or past it.
  const was = b.was?.kind === 'obb' ? b.was : null;
  if (was && d < r) {
    const p = toLocal(was, x, z);
    const ox = Math.abs(p.lx) - was.hx;
    const oz = Math.abs(p.lz) - was.hz;
    if (ox > 0 || oz > 0) {
      const alongX = ox >= oz;
      const side = (alongX ? Math.sign(p.lx) : Math.sign(p.lz)) || 1;
      const l = alongX ? lx : lz;
      if (d === 0 || Math.sign(l) !== side) {
        nlx = alongX ? side : 0;
        nlz = alongX ? 0 : side;
        depth = (alongX ? hx : hz) - side * l + r;
        return { nx: nlx * cos + nlz * sin, nz: -nlx * sin + nlz * cos, depth };
      }
    }
  }
  if (d > 0) {
    if (d >= r) return null;
    nlx = ex / d;
    nlz = ez / d;
    depth = r - d;
  } else {
    // The centre is inside: out through the nearest face, not the one the body happens to face.
    const px = hx - Math.abs(lx);
    const pz = hz - Math.abs(lz);
    if (px < pz) {
      nlx = lx < 0 ? -1 : 1;
      nlz = 0;
      depth = px + r;
    } else {
      nlx = 0;
      nlz = lz < 0 ? -1 : 1;
      depth = pz + r;
    }
  }
  return { nx: nlx * cos + nlz * sin, nz: -nlx * sin + nlz * cos, depth };
}

/** Whether the point (x, z) lies on the solid's footprint (its exact shape, not just the bounds). */
export function coversPoint(b: Aabb, x: number, z: number): boolean {
  return overlap(b, x, z, 1e-4) !== null;
}

export interface MoveOptions {
  /** Out in the void (past the room's walls): no room clamp, only this limit on |x| and |z|. */
  free?: number;
}

export interface MoveResult {
  x: number;
  z: number;
  touched: string[];
  /** Still overlapping a solid, or held inside a wall by a solid that pushes the other way: no room to stand. */
  stuck: boolean;
}

/**
 * Moves a circle of `radius` from (x,z) by (dx,dz) through the room's walls and the solids.
 * The move is cut into short steps (never more than half a radius, so nothing thin is skipped);
 * after each one the circle is pushed out of whatever it overlaps along the shortest way out, a
 * few rounds over, so corners and seams settle. Walls come first and solids last: a solid
 * squeezed against a wall wins and can push the body through it.
 */
export function moveWithCollision(
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  room: RoomDimensions,
  boxes: readonly Aabb[],
  body?: Body,
  opts: MoveOptions = {},
): MoveResult {
  const touched = new Set<string>();
  const free = opts.free;
  const box = shapeOf(room).box;
  const loX = free === undefined ? box.minX + radius : -free;
  const hiX = free === undefined ? box.maxX - radius : free;
  const loZ = free === undefined ? box.minZ + radius : -free;
  const hiZ = free === undefined ? box.maxZ - radius : free;
  // Walls inside the bounding box (a room drawn from cells that is no rectangle) count as walls too:
  // pushed out of first in each round, so a solid still wins over them as over the outer walls.
  const solid = [...(free === undefined ? innerWalls(room) : []), ...boxes.filter((b) => blocks(b, body))];

  const steps = Math.min(32, Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius * 0.5))));
  let px = x;
  let pz = z;
  let pushed = false;
  for (let i = 0; i < steps; i++) {
    px = Math.min(hiX, Math.max(loX, px + dx / steps));
    pz = Math.min(hiZ, Math.max(loZ, pz + dz / steps));
    for (let round = 0; round < 6; round++) {
      pushed = false;
      for (const b of solid) {
        const o = overlap(b, px, pz, radius);
        if (!o) continue;
        px += o.nx * (o.depth + SKIN);
        pz += o.nz * (o.depth + SKIN);
        if (b.id) touched.add(b.id);
        pushed = true;
      }
      if (!pushed) break;
    }
  }
  const held = px < loX - 1e-4 || px > hiX + 1e-4 || pz < loZ - 1e-4 || pz > hiZ + 1e-4;
  return { x: px, z: pz, touched: [...touched], stuck: pushed || (held && free === undefined) };
}

/** How thick the walls inside a room's bounding box are as solids, metres (always less than a cell). */
const INNER_WALL = 2;
const innerCache = new WeakMap<RoomShape, Aabb[]>();

/**
 * The walls of a room drawn from cells that stand inside its bounding box — the sides of a cut-out
 * corner, of a hole — as endless solids just outside each stretch (the box's own sides are the
 * clamp, as in any room). Endless both ways: no jumping over them, ceiling or not. Each stretch is
 * one solid however many cells long, so nothing catches on the seams between cells.
 */
export function innerWalls(room: RoomDimensions): Aabb[] {
  const shape = shapeOf(room);
  let out = innerCache.get(shape);
  if (out) return out;
  out = [];
  const { box } = shape;
  const t = INNER_WALL;
  for (const p of shape.parts.north) if (p.line > box.minZ) out.push({ minX: p.from, maxX: p.to, minZ: p.line - t, maxZ: p.line });
  for (const p of shape.parts.south) if (p.line < box.maxZ) out.push({ minX: p.from, maxX: p.to, minZ: p.line, maxZ: p.line + t });
  for (const p of shape.parts.west) if (p.line > box.minX) out.push({ minX: p.line - t, maxX: p.line, minZ: p.from, maxZ: p.to });
  for (const p of shape.parts.east) if (p.line < box.maxX) out.push({ minX: p.line, maxX: p.line + t, minZ: p.from, maxZ: p.to });
  innerCache.set(shape, out);
  return out;
}

/**
 * What the feet at (x, y, z) rest on: the highest box top under them that is no higher than a
 * step above the feet — or the floor (0). The body needs to be mostly over the edge.
 */
export function groundAt(x: number, z: number, y: number, radius: number, boxes: readonly Aabb[]): { y: number; id: string | null } {
  let best = 0;
  let id: string | null = null;
  const r = radius * GROUND_REACH;
  for (const b of boxes) {
    if (b.maxY === undefined || b.maxY <= best || b.maxY > y + STEP_UP) continue;
    if (!overlap(b, x, z, r)) continue;
    best = b.maxY;
    id = b.id ?? null;
  }
  return { y: best, id };
}

/** True when a circle overlaps a solid (with a small margin) — used for "touch" triggers. */
export function circleTouchesBox(x: number, z: number, radius: number, b: Aabb, margin = 0.05): boolean {
  return overlap(b, x, z, radius + margin) !== null;
}

import type { RoomDimensions } from '../../types/subspace';

/**
 * A solid box: its footprint on the floor plane plus, optionally, its height range. Boxes with a
 * height are also platforms — a Матия can stand on top of them.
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
}

/** Tops lower than this above the feet are simply stepped onto (rugs, low steps, curbs). */
export const STEP_UP = 0.25;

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

/**
 * Moves a circle of `radius` from (x,z) by (dx,dz), sliding along walls and object boxes.
 * Axes are resolved separately — cheap, stable, and good enough for a room of sprites.
 * Returns the new position and the ids of boxes that were touched.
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
): { x: number; z: number; touched: string[] } {
  const touched = new Set<string>();
  const hw = room.width / 2 - radius;
  const hd = room.depth / 2 - radius;
  const solid = boxes.filter((b) => blocks(b, body));

  let nx = Math.min(hw, Math.max(-hw, x + dx));
  for (const b of solid) {
    if (z + radius <= b.minZ || z - radius >= b.maxZ) continue;
    if (nx + radius > b.minX && nx - radius < b.maxX) {
      nx = dx > 0 ? b.minX - radius : dx < 0 ? b.maxX + radius : x;
      if (b.id) touched.add(b.id);
    }
  }
  let nz = Math.min(hd, Math.max(-hd, z + dz));
  for (const b of solid) {
    if (nx + radius <= b.minX || nx - radius >= b.maxX) continue;
    if (nz + radius > b.minZ && nz - radius < b.maxZ) {
      nz = dz > 0 ? b.minZ - radius : dz < 0 ? b.maxZ + radius : z;
      if (b.id) touched.add(b.id);
    }
  }
  return { x: nx, z: nz, touched: [...touched] };
}

/**
 * What the feet at (x, y, z) rest on: the highest box top under them that is no higher than a
 * step above the feet — or the floor (0). The body needs to be at least half over the edge, so a
 * Матия doesn't hang on a corner by one toe.
 */
export function groundAt(x: number, z: number, y: number, radius: number, boxes: readonly Aabb[]): { y: number; id: string | null } {
  let best = 0;
  let id: string | null = null;
  const r = radius * 0.5;
  for (const b of boxes) {
    if (b.maxY === undefined || b.maxY <= best || b.maxY > y + STEP_UP) continue;
    if (x + r <= b.minX || x - r >= b.maxX || z + r <= b.minZ || z - r >= b.maxZ) continue;
    best = b.maxY;
    id = b.id ?? null;
  }
  return { y: best, id };
}

/** True when a circle overlaps a box (with a small margin) — used for "touch" triggers. */
export function circleTouchesBox(x: number, z: number, radius: number, b: Aabb, margin = 0.05): boolean {
  const cx = Math.min(b.maxX, Math.max(b.minX, x));
  const cz = Math.min(b.maxZ, Math.max(b.minZ, z));
  return Math.hypot(x - cx, z - cz) <= radius + margin;
}

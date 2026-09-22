import type { RoomDimensions } from '../../types/subspace';

/** Axis-aligned footprint on the floor plane. */
export interface Aabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  id?: string;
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
): { x: number; z: number; touched: string[] } {
  const touched = new Set<string>();
  const hw = room.width / 2 - radius;
  const hd = room.depth / 2 - radius;

  let nx = Math.min(hw, Math.max(-hw, x + dx));
  for (const b of boxes) {
    if (z + radius <= b.minZ || z - radius >= b.maxZ) continue;
    if (nx + radius > b.minX && nx - radius < b.maxX) {
      nx = dx > 0 ? b.minX - radius : dx < 0 ? b.maxX + radius : x;
      if (b.id) touched.add(b.id);
    }
  }
  let nz = Math.min(hd, Math.max(-hd, z + dz));
  for (const b of boxes) {
    if (nx + radius <= b.minX || nx - radius >= b.maxX) continue;
    if (nz + radius > b.minZ && nz - radius < b.maxZ) {
      nz = dz > 0 ? b.minZ - radius : dz < 0 ? b.maxZ + radius : z;
      if (b.id) touched.add(b.id);
    }
  }
  return { x: nx, z: nz, touched: [...touched] };
}

/** True when a circle overlaps a box (with a small margin) — used for "touch" triggers. */
export function circleTouchesBox(x: number, z: number, radius: number, b: Aabb, margin = 0.05): boolean {
  const cx = Math.min(b.maxX, Math.max(b.minX, x));
  const cz = Math.min(b.maxZ, Math.max(b.minZ, z));
  return Math.hypot(x - cx, z - cz) <= radius + margin;
}

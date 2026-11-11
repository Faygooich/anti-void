import { OOB } from '../../config/oob';
import { distanceToShape, shapeOf } from '../../model/roomShape';
import type { RoomDimensions } from '../../types/subspace';

/** What being out in the void does to the picture and the sound, all derived from where the Матия stands. */
export interface OobLevel {
  /** Metres from the nearest wall (0 inside the room). */
  distance: number;
  /** 0 the picture as it is, 1 black: the fog's darkness where it is thickest. */
  dark: number;
  /** Metres round the Матия the fog leaves clear, and over how many more it thickens to `dark`. */
  fogClear: number;
  fogSoft: number;
  /** How much of its own light the room keeps, seen from out here (1 all). */
  roomLight: number;
  /** 1 full colour, 0 grey. */
  saturation: number;
  /** 1 the room's music as it is, 0 silent. */
  music: number;
  /** 0 nothing, 1 the space at its most broken. */
  warp: number;
  /** 0 nothing, 1 the wildest lag of the last stretch before Lowerspace. */
  frenzy: number;
}

export const NO_OOB: OobLevel = { distance: 0, dark: 0, fogClear: 0, fogSoft: 1, roomLight: 1, saturation: 1, music: 1, warp: 0, frenzy: 0 };

/**
 * Distance from a point to the room's floor: 0 anywhere on it (every cell of a room drawn from cells
 * is the room, however far from the old 12 × 12 m), to the nearest edge or corner outside — a
 * cut-out corner of an L is outside like any other void.
 */
export function distanceOutside(x: number, z: number, room: RoomDimensions): number {
  return distanceToShape(room, x, z);
}

/** Distance to the room's bounding rectangle (0 inside it). */
function distanceToBox(x: number, z: number, room: RoomDimensions): number {
  const b = shapeOf(room).box;
  return Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));
}

/** The value of a table of [distance, value] rows at `d`. */
function along(rows: readonly (readonly [number, number])[], d: number): number {
  const first = rows[0]!;
  if (d <= first[0]) return first[1];
  for (let i = 1; i < rows.length; i++) {
    const [d1, v1] = rows[i]!;
    if (d > d1) continue;
    const [d0, v0] = rows[i - 1]!;
    return v0 + ((v1 - v0) * (d - d0)) / (d1 - d0);
  }
  return rows[rows.length - 1]![1];
}

/** The effects at a spot of the floor; nothing at all inside the room. */
export function oobLevel(x: number, z: number, room: RoomDimensions): OobLevel {
  const distance = distanceOutside(x, z, room);
  if (distance <= 0) return NO_OOB;
  return {
    distance,
    dark: along(OOB.dark, distance),
    fogClear: along(OOB.fogClear, distance),
    fogSoft: along(OOB.fogSoft, distance),
    roomLight: along(OOB.roomLight, distance),
    saturation: along(OOB.saturation, distance),
    music: along(OOB.music, distance),
    warp: along(OOB.warp, distance),
    frenzy: along(OOB.frenzy, distance),
  };
}

/**
 * The nearest point at least `r` metres from the room's bounding rectangle, or null when (x, z) already is:
 * what keeps a Матия behind the invisible wall past the point of no return. The wall runs at `r` along each
 * side and rounds each corner (that far out the cut-out corners of a room's plan make no difference).
 */
export function keepOut(x: number, z: number, room: RoomDimensions, r: number): { x: number; z: number } | null {
  if (distanceToBox(x, z, room) >= r) return null;
  const b = shapeOf(room).box;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const hw = (b.maxX - b.minX) / 2;
  const hd = (b.maxZ - b.minZ) / 2;
  const ax = Math.abs(x - cx);
  const az = Math.abs(z - cz);
  const sx = x - cx < 0 ? -1 : 1;
  const sz = z - cz < 0 ? -1 : 1;
  const options: { x: number; z: number }[] = [];
  if (ax <= hw) options.push({ x: ax, z: hd + r });
  if (az <= hd) options.push({ x: hw + r, z: az });
  if (ax > hw && az > hd) {
    const dx = ax - hw;
    const dz = az - hd;
    const len = Math.hypot(dx, dz) || 1;
    options.push({ x: hw + (dx / len) * r, z: hd + (dz / len) * r });
  }
  const best = options.reduce((a, b) => (Math.hypot(b.x - ax, b.z - az) < Math.hypot(a.x - ax, a.z - az) ? b : a));
  return { x: cx + best.x * sx, z: cz + best.z * sz };
}

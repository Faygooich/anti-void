import type { Vec3 } from '../types/character';
import type { RoomDimensions, WallId } from '../types/subspace';

/**
 * Wall coordinate frames, as seen from inside the room looking at the wall:
 * `right` is the wall's local +x, `normal` points into the room, `origin` is the wall's
 * bottom-centre. Shared by rendering, collision, placement and the interaction engine.
 */
export interface WallFrame {
  origin: Vec3;
  right: Vec3;
  normal: Vec3;
  /** Wall length along `right`. */
  length: number;
}

export function wallFrame(wall: WallId, room: RoomDimensions): WallFrame {
  const hw = room.width / 2;
  const hd = room.depth / 2;
  switch (wall) {
    case 'north':
      return { origin: { x: 0, y: 0, z: -hd }, right: { x: 1, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 }, length: room.width };
    case 'south':
      return { origin: { x: 0, y: 0, z: hd }, right: { x: -1, y: 0, z: 0 }, normal: { x: 0, y: 0, z: -1 }, length: room.width };
    case 'east':
      return { origin: { x: hw, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, normal: { x: -1, y: 0, z: 0 }, length: room.depth };
    case 'west':
      return { origin: { x: -hw, y: 0, z: 0 }, right: { x: 0, y: 0, z: -1 }, normal: { x: 1, y: 0, z: 0 }, length: room.depth };
  }
}

/** World point of wall-local (x along, y up, d off the surface). */
export function wallPoint(frame: WallFrame, x: number, y: number, d = 0): Vec3 {
  return {
    x: frame.origin.x + frame.right.x * x + frame.normal.x * d,
    y: y,
    z: frame.origin.z + frame.right.z * x + frame.normal.z * d,
  };
}

/** Inverse of `wallPoint` for a point on the wall: local x along the wall. */
export function wallLocalX(frame: WallFrame, p: { x: number; z: number }): number {
  return (p.x - frame.origin.x) * frame.right.x + (p.z - frame.origin.z) * frame.right.z;
}

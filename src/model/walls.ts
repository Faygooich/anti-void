import type { Vec3 } from '../types/character';
import type { RoomDimensions, SurfaceId, WallId } from '../types/subspace';
import { shapeOf, wallPart, type WallPart } from './roomShape';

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

export function wallFrame(wall: WallId, room: RoomDimensions, part = 0): WallFrame {
  return partFrame(wallPart(room, wall, part));
}

/** The frame of one stretch of wall (a whole wall in a rectangular room). */
export function partFrame(p: WallPart): WallFrame {
  const mid = (p.from + p.to) / 2;
  const length = p.to - p.from;
  switch (p.side) {
    case 'north':
      return { origin: { x: mid, y: 0, z: p.line }, right: { x: 1, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 }, length };
    case 'south':
      return { origin: { x: mid, y: 0, z: p.line }, right: { x: -1, y: 0, z: 0 }, normal: { x: 0, y: 0, z: -1 }, length };
    case 'east':
      return { origin: { x: p.line, y: 0, z: mid }, right: { x: 0, y: 0, z: 1 }, normal: { x: -1, y: 0, z: 0 }, length };
    case 'west':
      return { origin: { x: p.line, y: 0, z: mid }, right: { x: 0, y: 0, z: -1 }, normal: { x: 1, y: 0, z: 0 }, length };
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

/**
 * Any room surface as seen from inside the room: local x runs along `right`, local y along `up`,
 * `normal` points into the room, and `origin` is local (0, 0). The surface spans x within
 * ±length/2 and y from `bottom` to `bottom + height`. Walls: y is the height above the floor.
 * Floor and ceiling: (0, 0) is the room's centre and y runs towards the far (north) wall on the
 * floor, the near (south) one on the ceiling — so that looking up, the picture is not mirrored.
 */
export interface SurfaceFrame {
  origin: Vec3;
  right: Vec3;
  up: Vec3;
  normal: Vec3;
  length: number;
  height: number;
  bottom: number;
}

export function surfaceFrame(id: SurfaceId, room: RoomDimensions, part = 0): SurfaceFrame {
  if (id === 'floor' || id === 'ceiling') {
    // The flat surfaces keep the world's origin as their (0, 0) whatever the floor plan, so a rug
    // never moves when cells come and go; their span is the bounding box made even round it.
    const b = shapeOf(room).box;
    const length = 2 * Math.max(Math.abs(b.minX), Math.abs(b.maxX));
    const height = 2 * Math.max(Math.abs(b.minZ), Math.abs(b.maxZ));
    if (id === 'floor') return { origin: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: -1 }, normal: { x: 0, y: 1, z: 0 }, length, height, bottom: -height / 2 };
    return { origin: { x: 0, y: room.height, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, normal: { x: 0, y: -1, z: 0 }, length, height, bottom: -height / 2 };
  }
  const f = wallFrame(id, room, part);
  return { ...f, up: { x: 0, y: 1, z: 0 }, height: room.height, bottom: 0 };
}

/** The frame of the surface a poster hangs on: its wall's part, or the floor/ceiling. */
export function objectFrame(o: { wallId: SurfaceId; part?: number }, room: RoomDimensions): SurfaceFrame {
  return surfaceFrame(o.wallId, room, o.part ?? 0);
}

export function isFlatSurface(id: SurfaceId): id is 'floor' | 'ceiling' {
  return id === 'floor' || id === 'ceiling';
}

/** World point of surface-local (x, y, d off the surface). */
export function surfacePoint(f: SurfaceFrame, x: number, y: number, d = 0): Vec3 {
  return {
    x: f.origin.x + f.right.x * x + f.up.x * y + f.normal.x * d,
    y: f.origin.y + f.right.y * x + f.up.y * y + f.normal.y * d,
    z: f.origin.z + f.right.z * x + f.up.z * y + f.normal.z * d,
  };
}

/** Inverse of `surfacePoint` for a point on the surface. */
export function surfaceLocal(f: SurfaceFrame, p: Vec3): { x: number; y: number } {
  const dx = p.x - f.origin.x;
  const dy = p.y - f.origin.y;
  const dz = p.z - f.origin.z;
  return { x: dx * f.right.x + dy * f.right.y + dz * f.right.z, y: dx * f.up.x + dy * f.up.y + dz * f.up.z };
}

import * as THREE from 'three';
import { CELL, cellCount, GRID, HALF, roomCells, shapeOf } from '../../model/roomShape';
import type { RoomDimensions } from '../../types/subspace';

/**
 * The room's floor plan for shaders: its bounding box and, in a room drawn from cells, which cells
 * are floor. One set of uniforms shared by every material that needs to know (lamp shadows,
 * particles), set by RoomView whenever the room changes.
 */
export const roomMask = {
  /** minX, minZ, maxX, maxZ. Huge until a room is laid out (nothing is cut). */
  avRoomRect: { value: new THREE.Vector4(-1e4, -1e4, 1e4, 1e4) },
  /** The 12 rows of cells as numbers (bit c = column c); used only when `avRoomUseCells` is 1. */
  avRoomCells: { value: new Array<number>(GRID).fill(0) },
  avRoomUseCells: { value: 0 },
};

export function setRoomMask(room: RoomDimensions): void {
  const s = shapeOf(room);
  roomMask.avRoomRect.value.set(s.box.minX, s.box.minZ, s.box.maxX, s.box.maxZ);
  const cells = roomCells(room);
  // A plain rectangle needs no cells: the box says it all (and old rooms stay exactly as they were).
  roomMask.avRoomUseCells.value = isRectangular(room) ? 0 : 1;
  roomMask.avRoomCells.value = cells ? [...cells] : new Array<number>(GRID).fill(0);
}

/** A plain rectangle: no cells, or cells filling their whole bounding box. */
export function isRectangular(room: RoomDimensions): boolean {
  const cells = roomCells(room);
  if (!cells) return true;
  const b = shapeOf(room).box;
  return cellCount(cells) * CELL * CELL === (b.maxX - b.minX) * (b.maxZ - b.minZ);
}

/** GLSL: the uniforms and `bool avOnFloor(vec2 xz)` — is this point of the world over the room's floor? */
export const ROOM_MASK_GLSL = /* glsl */ `
uniform vec4 avRoomRect;
uniform float avRoomCells[${GRID}];
uniform float avRoomUseCells;
bool avOnFloor(vec2 p) {
  if (p.x < avRoomRect.x || p.y < avRoomRect.y || p.x > avRoomRect.z || p.y > avRoomRect.w) return false;
  if (avRoomUseCells < 0.5) return true;
  float c = clamp(floor((p.x + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)}), 0.0, ${(GRID - 1).toFixed(1)});
  float r = clamp(floor((p.y + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)}), 0.0, ${(GRID - 1).toFixed(1)});
  float row = 0.0;
  for (int i = 0; i < ${GRID}; i++) if (float(i) == r) row = avRoomCells[i];
  return mod(floor(row / exp2(c) + 0.001), 2.0) > 0.5;
}`;

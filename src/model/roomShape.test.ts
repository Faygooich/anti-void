import { describe, expect, it } from 'vitest';
import type { RoomDimensions, SpatialObject, WallObject } from '../types/subspace';
import { ROOM_DEFAULTS } from '../config/render';
import {
  adaptToRoom,
  cellsFromLegacy,
  DEFAULT_CELLS,
  distanceToShape,
  GRID,
  inShape,
  isConnected,
  isLegacyRoom,
  nearestInside,
  partCorners,
  randomInside,
  roomFromCells,
  shapeOf,
  withCell,
} from './roomShape';
import { roomDimensionsSchema, subspaceSchema, repairSubspace } from './schemas';
import { createEmptySubspace, createSpatialObject, createWallObject } from './subspace';
import { objectFrame, surfaceFrame, surfacePoint, wallFrame } from './walls';

const usual: RoomDimensions = { ...ROOM_DEFAULTS };

/** Cells from a picture: one string per row from the north, '#' = a cell, rows placed from `r0`, columns from `c0`. */
function draw(rows: string[], c0 = 5, r0 = 5): number[] {
  let cells = Array.from({ length: GRID }, () => 0);
  rows.forEach((row, i) => [...row].forEach((ch, j) => ch === '#' && (cells = withCell(cells, c0 + j, r0 + i, true))));
  return cells;
}

// An L: the usual 2×2 room plus one cell east of its south row.
//   ##.
//   ###
const L = roomFromCells(draw(['##.', '###']), 4.5);

describe('room shape', () => {
  it('reads a usual room as the four middle cells, exactly the old ±6 m box', () => {
    const s = shapeOf(usual);
    expect(s.legacy).toBe(false);
    expect(s.box).toEqual({ minX: -6, maxX: 6, minZ: -6, maxZ: 6 });
    expect(roomFromCells(DEFAULT_CELLS, 4.5)).toMatchObject({ width: 12, depth: 12 });
    for (const side of ['north', 'south', 'east', 'west'] as const) expect(s.parts[side]).toHaveLength(1);
  });

  it('keeps the old wall frames in a usual room and in a legacy one', () => {
    expect(wallFrame('north', usual)).toEqual({ origin: { x: 0, y: 0, z: -6 }, right: { x: 1, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 }, length: 12 });
    expect(wallFrame('west', usual)).toEqual({ origin: { x: -6, y: 0, z: 0 }, right: { x: 0, y: 0, z: -1 }, normal: { x: 1, y: 0, z: 0 }, length: 12 });
    const legacy: RoomDimensions = { width: 30, depth: 24, height: 6 };
    expect(isLegacyRoom(legacy)).toBe(true);
    expect(wallFrame('east', legacy)).toEqual({ origin: { x: 15, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, normal: { x: -1, y: 0, z: 0 }, length: 24 });
    expect(surfaceFrame('floor', legacy)).toMatchObject({ length: 30, height: 24, bottom: -12 });
  });

  it('splits an L room into wall parts numbered from the left as seen from inside', () => {
    const s = shapeOf(L);
    expect(s.box).toEqual({ minX: -6, maxX: 12, minZ: -6, maxZ: 6 });
    // North-facing: the top of the 2×2 at z -6, and the step's top at z 0 (x 6..12).
    expect(s.parts.north.map((p) => [p.line, p.from, p.to])).toEqual([
      [-6, -6, 6],
      [0, 6, 12],
    ]);
    // East-facing: the 2×2's upper east side (x 6, z -6..0) and the step's east end (x 12, z 0..6).
    expect(s.parts.east.map((p) => [p.line, p.from, p.to])).toEqual([
      [6, -6, 0],
      [12, 0, 6],
    ]);
    // South: one wall all along the bottom row.
    expect(s.parts.south.map((p) => [p.line, p.from, p.to])).toEqual([[6, -6, 12]]);
    const f = wallFrame('north', L, 1);
    expect(f.origin).toEqual({ x: 9, y: 0, z: 0 });
    expect(f.length).toBe(6);
  });

  it('tells inside corners from the outer corners of a jut', () => {
    const s = shapeOf(usual);
    for (const side of ['north', 'south', 'east', 'west'] as const) {
      const c = partCorners(s, s.parts[side][0]!);
      expect(c.left && c.right).toBeTruthy();
    }
    const l = shapeOf(L);
    // The step's top (z 0, x 6..12): its left end meets the 2×2's east wall from the outside — no corner there.
    expect(partCorners(l, l.parts.north[1]!)).toEqual({ left: null, right: 'east' });
    // The 2×2's upper east side ends at the step: an outer corner too.
    expect(partCorners(l, l.parts.east[0]!)).toEqual({ left: 'north', right: null });
  });

  it('knows what is floor, how far the void is and where the nearest floor is', () => {
    expect(inShape(L, 9, 3)).toBe(true);
    expect(inShape(L, 9, -3)).toBe(false); // the cut-out corner of the L
    expect(distanceToShape(L, 9, -3)).toBeCloseTo(3);
    expect(distanceToShape(L, 0, -10)).toBeCloseTo(4);
    expect(nearestInside(L, 9, -2, 0.5)).toEqual({ x: 9, z: 0.5 });
    expect(nearestInside(L, 2, 2, 0.5)).toEqual({ x: 2, z: 2 });
    for (let i = 0; i < 50; i++) {
      const p = randomInside(L, 0.4);
      expect(inShape(L, p.x, p.z)).toBe(true);
    }
  });

  it('accepts only one piece', () => {
    expect(isConnected(draw(['##', '##']))).toBe(true);
    expect(isConnected(draw(['#.', '.#']))).toBe(false);
    expect(isConnected(draw(['###', '#.#', '###']))).toBe(true); // a ring is one piece
    expect(isConnected(Array(GRID).fill(0))).toBe(false);
  });

  it('rounds a legacy room out to cells without cutting anything off', () => {
    const cells = cellsFromLegacy({ width: 30, depth: 24, height: 6 });
    const s = shapeOf(roomFromCells(cells, 6));
    expect(s.box).toEqual({ minX: -18, maxX: 18, minZ: -12, maxZ: 12 });
    expect(cellsFromLegacy(usual)).toEqual([...DEFAULT_CELLS]);
  });

  it('validates the floor plan and drops a broken one on repair', () => {
    expect(roomDimensionsSchema.safeParse({ width: 72, depth: 72, height: 20, cells: Array(GRID).fill(4095) }).success).toBe(true);
    expect(roomDimensionsSchema.safeParse({ width: 78, depth: 12, height: 4.5 }).success).toBe(false);
    const data = { ...createEmptySubspace('A'), room: { width: 12, depth: 12, height: 4.5, cells: [1, 2] } };
    expect(subspaceSchema.safeParse(data).success).toBe(false);
    const fixed = repairSubspace(data);
    expect(fixed?.subspace.room.cells).toBeUndefined();
  });
});

describe('fitting things to a new floor plan', () => {
  it('changes nothing when the plan stays', () => {
    const things = [createSpatialObject('box', 1, 1), createWallObject('poster', 'north', 2, 1.5), createWallObject('rug', 'floor', 1, 1)];
    expect(adaptToRoom(things, { x: 0, y: 0 }, usual, roomFromCells(DEFAULT_CELLS, 4.5))).toEqual({ objects: [], spawn: null });
  });

  it('keeps world places when cells are added, and posters follow their side', () => {
    // Grow north: the 2×2 plus the row above it. The north wall moves from z -6 to z -12.
    const big = roomFromCells(draw(['##', '##', '##'], 5, 4), 4.5);
    const box = createSpatialObject('box', 1, 1);
    const poster = createWallObject('poster', 'north', 2, 1.5);
    const east = createWallObject('clock', 'east', 3, 2);
    const { objects, spawn } = adaptToRoom([box, poster, east], { x: 0, y: 0 }, usual, big);
    expect(spawn).toBeNull();
    const byName = new Map(objects.map((o) => [o.name, o]));
    expect(byName.has('box')).toBe(false);
    // Same numbers on the moved north wall: nothing to change, it goes with the wall.
    expect(byName.has('poster')).toBe(false);
    expect(surfacePoint(objectFrame(poster, big), poster.local.x, poster.local.y)).toEqual({ x: 2, y: 1.5, z: -12 });
    // The east wall got longer northwards: its middle moved, the clock keeps its world z (3).
    const c = byName.get('clock') as WallObject;
    expect(surfacePoint(objectFrame(c, big), c.local.x, c.local.y).z).toBeCloseTo(3);
  });

  it('moves what stood on cells taken away to the nearest floor that stays, the spawn too', () => {
    const before = L;
    const after = roomFromCells(DEFAULT_CELLS, 3);
    const lost = createSpatialObject('chair', 9, 3);
    const outside = { ...createSpatialObject('far', 40, 0), unbounded: true } as SpatialObject;
    const high = createWallObject('shelf', 'south', 0, 4);
    const { objects, spawn } = adaptToRoom([lost, outside, high], { x: 10, y: 4 }, before, after);
    const chair = objects.find((o) => o.name === 'chair') as SpatialObject;
    expect(chair.position.x).toBeCloseTo(6 - 0.4);
    expect(chair.position.z).toBeCloseTo(3);
    expect(objects.find((o) => o.name === 'far')).toBeUndefined();
    const shelf = objects.find((o) => o.name === 'shelf') as WallObject;
    expect(shelf.local.y).toBe(3);
    expect(inShape(after, shelf.local.x * -1, 6)).toBe(true);
    expect(spawn).toEqual({ x: 5.6, y: 4 });
  });

  it('puts a poster of a gone part on the nearest part of its side', () => {
    const before = L;
    const after = roomFromCells(DEFAULT_CELLS, 4.5);
    const onStep = { ...createWallObject('sign', 'north', 1, 2), part: 1 } as WallObject; // world x 10 on z 0
    const { objects } = adaptToRoom([onStep], { x: 0, y: 0 }, before, after);
    const s = objects[0] as WallObject;
    expect(s.part).toBeUndefined();
    expect(surfacePoint(objectFrame(s, after), s.local.x, s.local.y)).toEqual({ x: 6, y: 2, z: -6 });
  });
});

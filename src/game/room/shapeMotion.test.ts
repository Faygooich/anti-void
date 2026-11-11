import { describe, expect, it } from 'vitest';
import { buildNavGrid, findPath, standable } from '../../model/navgrid';
import { GRID, inShape, roomFromCells, withCell } from '../../model/roomShape';
import { distanceOutside, keepOut, oobLevel } from '../oob/outOfBounds';
import { innerWalls, moveWithCollision } from './collision';

/**
 * Walking in rooms drawn from cells. The L: a 4×4 square (x, z -12..12) without its north-east 2×2
 * (x 0..12, z -12..0) — the cut-out corner is outside, as the void past any wall.
 */
function lRoom() {
  let cells = Array.from({ length: GRID }, () => 0);
  const rows = ['##..', '##..', '####', '####'];
  rows.forEach((row, i) => [...row].forEach((ch, j) => ch === '#' && (cells = withCell(cells, 4 + j, 4 + i, true))));
  return roomFromCells(cells, 4.5);
}
const L = lRoom();
const R = 0.35;
const body = { y: 0, height: 1.7 };

function walk(x: number, z: number, vx: number, vz: number, seconds = 2, b = body) {
  let p = { x, z, stuck: false };
  for (let t = 0; t < seconds; t += 1 / 60) p = moveWithCollision(p.x, p.z, vx / 60, vz / 60, R, L, [], b);
  return p;
}

describe('walking in a room drawn from cells', () => {
  it('a plain rectangle has no inner walls (as before)', () => {
    expect(innerWalls({ width: 12, depth: 12, height: 4.5 })).toEqual([]);
    expect(innerWalls({ width: 30, depth: 24, height: 6 })).toEqual([]);
    expect(innerWalls(L)).toHaveLength(2);
  });

  it('stops at the walls of the cut-out corner', () => {
    // From the west half walking east along z = -6: the cut-out starts at x = 0.
    expect(walk(-6, -6, 3, 0).x).toBeCloseTo(-R, 2);
    // From the south half walking north at x = 6: the cut-out's south side is z = 0.
    expect(walk(6, 6, 0, -3).z).toBeCloseTo(R, 2);
  });

  it('slides along an inner wall and round the inside corner, never catching on seams of cells', () => {
    // Along the cut-out's south side (z = 0) eastwards: goes all the way to the room's east wall.
    const p = walk(1, R + 0.01, 4, 0, 4);
    expect(p.x).toBeCloseTo(12 - R, 2);
    expect(p.z).toBeCloseTo(R + 0.01, 3);
    // Diagonally into the inside corner where the cut-out's west side meets the north wall (x 0, z -12):
    // ends in the corner, both walls kept.
    const q = walk(-3, -9, 3, -3, 3);
    expect(q.x).toBeCloseTo(-R, 2);
    expect(q.z).toBeCloseTo(-12 + R, 2);
    // Into the cut-out's outer corner (x 0, z 0) from the south-west: round it, never into the void.
    const c = walk(-3, 3, 3, -3, 3);
    expect(Math.hypot(c.x, c.z)).toBeGreaterThanOrEqual(R - 1e-3);
    expect(c.x <= 1e-3 || c.z >= -1e-3).toBe(true);
  });

  it('NPCs walk round the cut-out corner, never through it', () => {
    const g = buildNavGrid(L, []);
    expect(standable(g, { x: 6, z: -6 })).toBe(false);
    expect(standable(g, { x: -6, z: -6 })).toBe(true);
    const way = findPath(g, { x: -6, z: -9 }, { x: 9, z: 6 });
    expect(way.reached).toBe(true);
    // Every leg stays on the floor: sample along each straight piece.
    for (let i = 1; i < way.points.length; i++) {
      const a = way.points[i - 1]!;
      const b = way.points[i]!;
      for (let t = 0; t <= 1; t += 0.05) expect(inShape(L, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)).toBe(true);
    }
    // The biggest room keeps the grid small enough to search.
    const big = buildNavGrid(roomFromCells(Array(GRID).fill(4095), 4.5), []);
    expect(big.cols * big.rows).toBeLessThanOrEqual(40_000);
  });

  it('no jumping over the walls: they are endless upwards', () => {
    const high = { y: 30, height: 1.7 };
    expect(walk(-6, -6, 3, 0, 2, high).x).toBeCloseTo(-R, 2);
  });

  it('the cut-out corner is void for the out-of-bounds effects, every cell of the room is not', () => {
    expect(distanceOutside(6, -6, L)).toBeGreaterThan(0);
    expect(oobLevel(6, -6, L).distance).toBeCloseTo(6);
    for (const [x, z] of [
      [-11, -11],
      [11, 11],
      [-11, 11],
      [0, 6],
      [11.9, 0.1],
    ])
      expect(distanceOutside(x!, z!, L)).toBe(0);
    // The invisible wall far out keeps its distance from the whole room's box.
    const kept = keepOut(13, 0, L, 100)!;
    expect(kept.x).toBeCloseTo(112);
  });
});

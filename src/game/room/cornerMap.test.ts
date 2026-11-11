import { describe, expect, it } from 'vitest';
import { GRID, roomFromCells, shapeOf, withCell } from '../../model/roomShape';
import { CORNER_SHADE, cornerMap, seamFactor } from './cornerMap';

function lRoom() {
  let cells = Array.from({ length: GRID }, () => 0);
  for (const [c, r] of [
    [5, 5],
    [6, 5],
    [5, 6],
    [6, 6],
    [7, 6],
  ] as const)
    cells = withCell(cells, c, r, true);
  return roomFromCells(cells, 4.5);
}

describe('floor shade map', () => {
  it('shades like the box shader: full strength at a wall, none past the reach', () => {
    expect(seamFactor(0)).toBeCloseTo(1 - CORNER_SHADE.strength);
    expect(seamFactor(CORNER_SHADE.reach)).toBe(1);
  });

  it('darkens along the walls, more in an inside corner, and not where walls are taken away', () => {
    const shape = shapeOf(lRoom());
    const m = cornerMap(shape, () => false);
    const at = (x: number, z: number) => {
      const i = Math.floor(((x - m.rect[0]) / m.rect[2]) * m.width);
      const j = Math.floor(((z - m.rect[1]) / m.rect[3]) * m.height);
      return m.data[j * m.width + i]!;
    };
    expect(at(0, 3)).toBe(255); // the middle of the floor
    const wall = at(0, -5.97); // by the north wall
    const corner = at(-5.97, -5.97); // the north-west corner
    expect(wall).toBeLessThan(255);
    expect(corner).toBeLessThan(wall);
    const bare = cornerMap(shape, (side) => side === 'north');
    const j = Math.floor(((-5.97 - m.rect[1]) / m.rect[3]) * m.height);
    const i = Math.floor(((0 - m.rect[0]) / m.rect[2]) * m.width);
    expect(bare.data[j * bare.width + i]).toBe(255);
  });
});

import { describe, expect, it } from 'vitest';
import { OOB, OOB_NO_RETURN } from '../../config/oob';
import { distanceOutside, keepOut, NO_OOB, oobLevel } from './outOfBounds';

const room = { width: 12, depth: 8, height: 4.5 };

describe('distanceOutside', () => {
  it('is zero anywhere inside the room, walls included', () => {
    expect(distanceOutside(0, 0, room)).toBe(0);
    expect(distanceOutside(6, 4, room)).toBe(0);
    expect(distanceOutside(-5.9, 3.9, room)).toBe(0);
  });

  it('counts from the nearest wall along an axis', () => {
    expect(distanceOutside(10, 0, room)).toBeCloseTo(4);
    expect(distanceOutside(0, -9, room)).toBeCloseTo(5);
  });

  it('counts from the nearest corner diagonally', () => {
    expect(distanceOutside(9, 8, room)).toBeCloseTo(5);
  });
});

describe('oobLevel', () => {
  it('does nothing inside the room, and nothing in the first four metres out', () => {
    expect(oobLevel(1, 1, room)).toEqual(NO_OOB);
    const peek = oobLevel(6 + 3.9, 0, room);
    expect(peek.dark).toBe(0);
    expect(peek.saturation).toBe(1);
    expect(peek.music).toBe(1);
  });

  it('grows steadily with the distance: darker, greyer, quieter', () => {
    let last = oobLevel(6.01, 0, room);
    for (let d = 1; d <= 180; d += 1) {
      const now = oobLevel(6 + d, 0, room);
      expect(now.dark).toBeGreaterThanOrEqual(last.dark);
      expect(now.saturation).toBeLessThanOrEqual(last.saturation);
      expect(now.music).toBeLessThanOrEqual(last.music);
      expect(now.warp).toBeGreaterThanOrEqual(last.warp);
      last = now;
    }
  });

  it('hits the starting scale at its rows', () => {
    for (const key of ['dark', 'fogClear', 'fogSoft', 'roomLight', 'saturation', 'music', 'warp', 'frenzy'] as const) {
      for (const [d, v] of OOB[key]) if (d > 0) expect(oobLevel(6 + d, 0, room)[key]).toBeCloseTo(v);
    }
  });

  it('starts darkening slowly: nothing in the first eight metres, under a third at forty', () => {
    expect(oobLevel(6 + 8, 0, room).dark).toBe(0);
    expect(oobLevel(6 + 40, 0, room).dark).toBeLessThanOrEqual(0.3);
  });

  it('closes the fog in on the Матия the further she goes, and dims the far room only at the very end', () => {
    let last = oobLevel(6 + 8, 0, room);
    for (let d = 9; d <= 180; d++) {
      const now = oobLevel(6 + d, 0, room);
      expect(now.fogClear).toBeLessThanOrEqual(last.fogClear);
      expect(now.roomLight).toBeLessThanOrEqual(last.roomLight);
      last = now;
    }
    expect(oobLevel(6 + 60, 0, room).roomLight).toBe(0.9);
  });

  it('starts warping only past the point where the way back ends', () => {
    expect(oobLevel(6 + OOB_NO_RETURN - 1, 0, room).warp).toBe(0);
    expect(oobLevel(6 + 130, 0, room).warp).toBeCloseTo(0.5);
    expect(oobLevel(6 + 175, 0, room).warp).toBe(1);
  });

  it('saves the wildest lag for the last ten metres before she is taken', () => {
    expect(oobLevel(6 + 149, 0, room).frenzy).toBe(0);
    expect(oobLevel(6 + 155, 0, room).frenzy).toBeCloseTo(0.5);
    expect(oobLevel(6 + 160, 0, room).frenzy).toBe(1);
  });

  it('does not depend on the room the Матия left, only on how far she is from its wall', () => {
    const big = { width: 30, depth: 30, height: 6 };
    expect(oobLevel(15 + 60, 0, big)).toEqual(oobLevel(6 + 60, 0, room));
  });
});

describe('keepOut', () => {
  it('leaves alone a spot already that far out', () => {
    expect(keepOut(6 + 60, 0, room, 50)).toBeNull();
    expect(keepOut(-40, 60, room, 50)).toBeNull();
  });

  it('puts a spot that came too close back on the wall, along a side and round a corner', () => {
    expect(keepOut(6 + 30, 1, room, 50)).toEqual({ x: 56, z: 1 });
    expect(keepOut(2, -(4 + 20), room, 50)).toEqual({ x: 2, z: -54 });
    const c = keepOut(6 + 20, 4 + 20, room, 50)!;
    expect(distanceOutside(c.x, c.z, room)).toBeCloseTo(50);
    expect(c.x).toBeGreaterThan(6);
    expect(c.z).toBeGreaterThan(4);
  });
});

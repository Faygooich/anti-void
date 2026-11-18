import { describe, expect, it } from 'vitest';
import { findSpot, overlaps, pushOut, type Spot } from './placement';

const size = { w: 360, h: 196, pin: 52 };

describe('badge placement', () => {
  it('finds spots that never overlap, the same for the same ids', () => {
    const placed: Spot[] = [];
    for (let i = 0; i < 12; i++) {
      const at = findSpot(`b${i}`, placed, size);
      expect(at).not.toBeNull();
      expect(overlaps(at!, placed, size)).toBe(false);
      placed.push(at!);
    }
    expect(findSpot('b0', [], size)).toEqual(findSpot('b0', [], size));
  });
  it('pushes a dragged pin off its neighbour', () => {
    const other = { x: 50, y: 50 };
    const at = pushOut({ x: 51, y: 50 }, [other], size);
    expect(at).not.toBeNull();
    expect(overlaps(at!, [other], size)).toBe(false);
  });
  it('keeps two small pins close by their own size, not by a big one hanging elsewhere', () => {
    const big = { x: 15, y: 50, r: 52 };
    const small = { x: 60, y: 50, r: 26 };
    // 26 + 26 + gap apart is fine for two small pins, though the big one needs 52 + 26 + gap.
    const at = pushOut({ x: 60 + ((26 * 2 + 8) / size.w) * 100, y: 50, r: 26 }, [big, small], size);
    expect(at).not.toBeNull();
    expect(Math.abs(((at!.x - small.x) / 100) * size.w)).toBeLessThan(26 * 2 + 10);
    expect(overlaps({ x: 15 + ((52 + 26) / size.w) * 100, y: 50, r: 26 }, [big], size)).toBe(true);
  });
});

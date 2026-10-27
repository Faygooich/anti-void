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
});

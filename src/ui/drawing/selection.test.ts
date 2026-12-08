import { describe, expect, it } from 'vitest';
import { combine, invert, maskBounds, outlinePath, similarMask, wandMask } from './selection';

const mask = (w: number, cells: number[]) => {
  const m = new Uint8Array(w * w);
  for (const c of cells) m[c] = 1;
  return m;
};

describe('selection masks', () => {
  it('joins a new mask by the mode', () => {
    const old = mask(3, [0, 1]);
    const made = mask(3, [1, 2]);
    expect([...combine(old, made, 'new')!]).toEqual([0, 1, 1, 0, 0, 0, 0, 0, 0]);
    expect([...combine(old, made, 'add')!]).toEqual([1, 1, 1, 0, 0, 0, 0, 0, 0]);
    expect([...combine(old, made, 'sub')!]).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0]);
    // Taking away all of it, or from nothing, leaves no selection.
    expect(combine(mask(3, [1]), made, 'sub')).toBeNull();
    expect(combine(null, made, 'sub')).toBeNull();
    expect(combine(null, made, 'add')).toBe(made);
  });

  it('inverts and finds the box', () => {
    expect([...invert(mask(2, [0]), 4)!]).toEqual([0, 1, 1, 1]);
    expect(invert(mask(2, [0, 1, 2, 3]), 4)).toBeNull();
    expect(maskBounds(mask(4, [5, 10]), 4, 4)).toEqual({ x: 1, y: 1, w: 2, h: 2 });
    expect(maskBounds(mask(4, []), 4, 4)).toBeNull();
  });

  it('outlines a square as its four sides', () => {
    // A 2×2 block in a 4×4 canvas: two runs along the rows, two along the columns.
    const d = outlinePath(mask(4, [5, 6, 9, 10]), 4, 4);
    expect(d).toBe('M1 1H3M1 3H3M1 1V3M3 1V3');
    // Too many pieces: the box instead.
    expect(outlinePath(mask(4, [0, 2, 8, 10]), 4, 4, 2)).toBe('M0 0H3V3H0Z');
  });

  it('the wand takes what looks alike, round the click or everywhere', () => {
    // 3×1: red, blue, red.
    const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255, 250, 5, 0, 255]);
    expect([...wandMask(px, 3, 1, 0, 0, 32, true)]).toEqual([1, 0, 0]);
    expect([...wandMask(px, 3, 1, 0, 0, 32, false)]).toEqual([1, 0, 1]);
    expect([...similarMask(px, 3, 1, 0, 0, 0)]).toEqual([1, 0, 0]);
  });
});

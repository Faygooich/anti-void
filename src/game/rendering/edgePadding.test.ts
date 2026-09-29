import { describe, expect, it } from 'vitest';
import { padTransparent } from './edgePadding';

/** A w×h picture: an opaque `rgb` square in the top-left quarter, transparent white elsewhere. */
function picture(w: number, h: number, rgb: [number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = x < w / 2 && y < h / 2;
      d.set(inside ? [...rgb, 255] : [255, 255, 255, 0], i);
    }
  }
  return d;
}

describe('padTransparent', () => {
  it('fills transparent texels with the visible colour and keeps alpha', () => {
    const d = picture(9, 7, [200, 40, 10]);
    expect(padTransparent(d, 9, 7)).toBe(true);
    for (let i = 0; i < d.length; i += 4) {
      expect([d[i], d[i + 1], d[i + 2]]).toEqual([200, 40, 10]);
    }
    expect(d[(6 * 9 + 8) * 4 + 3]).toBe(0);
    expect(d[3]).toBe(255);
  });

  it('leaves visible texels, even half-transparent ones, as they are', () => {
    const d = picture(8, 8, [10, 20, 30]);
    d.set([250, 250, 250, 128], (1 * 8 + 1) * 4);
    padTransparent(d, 8, 8);
    expect([...d.slice((1 * 8 + 1) * 4, (1 * 8 + 1) * 4 + 4)]).toEqual([250, 250, 250, 128]);
  });

  it('does nothing to an opaque or a fully transparent picture', () => {
    const opaque = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]);
    expect(padTransparent(opaque, 2, 1)).toBe(false);
    const empty = new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 0]);
    expect(padTransparent(empty, 2, 1)).toBe(false);
    expect([...empty]).toEqual([255, 255, 255, 0, 255, 255, 255, 0]);
  });
});

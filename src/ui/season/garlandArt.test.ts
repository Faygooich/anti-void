import { describe, expect, it } from 'vitest';
import { garlandArt } from './garlandArt';

describe('garlandArt', () => {
  it('draws the same garland for the same screen and seed', () => {
    expect(garlandArt(1280, 7).url).toBe(garlandArt(1280, 7).url);
    expect(garlandArt(1280, 8).url).not.toBe(garlandArt(1280, 7).url);
  });

  it('keeps the colours in turn and every bulb with its paper circle inside its picture', () => {
    for (const phone of [false, true]) {
      const a = garlandArt(phone ? 390 : 1280, 3, phone);
      expect(a.bulbs.length).toBeGreaterThan(5);
      a.bulbs.forEach((b, i) => {
        if (i) expect(b.colour).toBe((a.bulbs[i - 1]!.colour + 1) % 3);
        expect(b.x - a.glass).toBeGreaterThan(a.left);
        expect(b.x + a.glass).toBeLessThan(a.left + a.width);
        expect(b.y + a.glass).toBeLessThan(a.top + a.height);
      });
    }
  });

  it('leaves out the bulbs the author has drawn, keeps their places', () => {
    const all = garlandArt(1280, 7);
    const own = garlandArt(1280, 7, false, new Set([0, 1, 2]));
    expect(own.bulbs.length).toBe(all.bulbs.length);
    expect(own.url.length).toBeLessThan(all.url.length);
  });
});

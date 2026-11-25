import { describe, expect, it } from 'vitest';
import { capSvg } from './snowCaps';

describe('capSvg', () => {
  it('draws the same snow for the same plate and seed, other snow for another seed', () => {
    expect(capSvg(300, 50, 25, 'big', 7).svg).toBe(capSvg(300, 50, 25, 'big', 7).svg);
    expect(capSvg(300, 50, 25, 'big', 8).svg).not.toBe(capSvg(300, 50, 25, 'big', 7).svg);
  });

  it('keeps the snow low enough not to reach what is above the plate', () => {
    for (let seed = 1; seed < 200; seed++) {
      expect(capSvg(300, 50, 25, 'big', seed).cap).toBeLessThanOrEqual(22);
      expect(capSvg(210, 34, 17, 'small', seed).cap).toBeLessThanOrEqual(16);
    }
  });

  it('stays a picture a style can carry', () => {
    let worst = 0;
    for (let seed = 1; seed < 50; seed++) worst = Math.max(worst, capSvg(900, 700, 16, 'big', seed).svg.length);
    expect(worst).toBeLessThan(160_000);
  });
});

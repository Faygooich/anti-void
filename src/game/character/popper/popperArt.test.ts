import { describe, expect, it } from 'vitest';
import { GARLAND_PALETTE, popperPalette } from './popperArt';

describe('the popper colours from the @nick', () => {
  it('the same nick gives the same colours, on any screen, in any case', () => {
    expect(popperPalette('faygooich')).toEqual(popperPalette('faygooich'));
    expect(popperPalette('FayGooich')).toEqual(popperPalette('faygooich'));
  });

  it('different nicks give different sets', () => {
    const nicks = ['faygooich', 'claude', 'four4444', 'tghrthe', 'subtale', 'garret', 'a', 'b', 'pop_ab12', 'snocube'];
    const sets = new Set(nicks.map((n) => popperPalette(n).streamers.join()));
    expect(sets.size).toBe(nicks.length);
  });

  it('every colour is a colour; no nick, the garland', () => {
    for (const n of ['x', 'игрок', '__', 'z'.repeat(32)]) {
      const p = popperPalette(n);
      for (const c of [...p.confetti, ...p.streamers]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.streamers.length).toBeGreaterThanOrEqual(4);
    }
    expect(popperPalette(null)).toBe(GARLAND_PALETTE);
    expect(popperPalette('')).toBe(GARLAND_PALETTE);
  });
});

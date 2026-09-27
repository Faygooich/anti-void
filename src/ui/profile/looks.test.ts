import { describe, expect, it } from 'vitest';
import { emptyProfile, type ProfileData } from '../../model/profile';
import { contrast, hardToRead, PALETTES } from './looks';

describe('profile looks', () => {
  it('measures contrast like WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('every ready-made palette reads well, and pale text on white does not', () => {
    for (const pal of PALETTES) {
      const base = emptyProfile();
      const p: ProfileData = { ...base, background: { ...base.background, ...pal.background }, colors: pal.colors };
      expect(hardToRead(p), pal.id).toBe(false);
    }
    const pale = emptyProfile();
    pale.colors = { ...pale.colors, text: '#dddddd' };
    expect(hardToRead(pale)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { emptyProfile, PICKED_PANEL_STYLES, type ProfileData } from '../../model/profile';
import { contrast, hardToRead, PALETTES, panelShape } from './looks';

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

  it('cuts «Пиксельные» on a grid of the line\'s width and gives «Рамка» a thick line', () => {
    const p = emptyProfile().panels;
    expect(panelShape(p)).toBe('14/2/none');
    expect(panelShape({ ...p, style: 'pixel2', shadow: 'hard' })).toBe('0/4/hard/pixel');
    expect(panelShape({ ...p, style: 'pixel2', borderWidth: 6 })).toBe('0/6/none/pixel');
    expect(panelShape({ ...p, style: 'outline2', borderWidth: 1 })).toBe('14/3/none');
  });

  it('offers the redrawn styles, not the first ones or «Тетрадь»', () => {
    expect(PICKED_PANEL_STYLES).toEqual(['sketch', 'modern', 'pixel2', 'retro2', 'outline2', 'none']);
  });
});

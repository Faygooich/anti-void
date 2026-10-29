import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from './character';
import { redrawStyle } from './redraw';
import { characterSchema } from './schemas';

describe('«Перерисовка» settings', () => {
  it('a Матия from before them is still valid and draws in ink, usual width', () => {
    const old = createDefaultCharacter('Пуговка');
    expect(characterSchema.safeParse(old).success).toBe(true);
    expect(redrawStyle(old)).toEqual({ color: '#2c2a27', width: 1 });
  });

  it('keeps her own colour and thickness', () => {
    const c = { ...createDefaultCharacter('Мятная'), redraw: { color: '#d06a8a', width: 1.8 } };
    const parsed = characterSchema.parse(c);
    expect(parsed.redraw).toEqual({ color: '#d06a8a', width: 1.8 });
    expect(redrawStyle(parsed)).toEqual({ color: '#d06a8a', width: 1.8 });
  });

  it('a half-set pen takes the rest from the defaults', () => {
    expect(redrawStyle({ ...createDefaultCharacter('a'), redraw: { width: 0.6 } })).toEqual({ color: '#2c2a27', width: 0.6 });
  });

  it('refuses a colour that is not #rrggbb and a thickness off the slider', () => {
    const base = createDefaultCharacter('b');
    expect(characterSchema.safeParse({ ...base, redraw: { color: 'red' } }).success).toBe(false);
    expect(characterSchema.safeParse({ ...base, redraw: { width: 9 } }).success).toBe(false);
  });
});

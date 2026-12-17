import { describe, expect, it } from 'vitest';
import { builtinProfile, composeProfile } from '../../model/profileParts';
import { animationProfileSchema } from '../../model/schemas';
import { rowSource, temperFrom } from './TemperPage';

describe('«Темпераменты»: an own temperament', () => {
  it('starts as its base in every row, with an own id and the name given', () => {
    const calm = builtinProfile('calm')!;
    const t = temperFrom(calm, 'Новый темперамент');
    expect(t.id).toMatch(/^own_[a-z0-9]+$/);
    expect(t.name).toEqual({ ru: 'Новый темперамент', en: 'Новый темперамент' });
    expect(t.emotes).toEqual(calm.emotes);
    for (const row of ['idle', 'walk', 'run', 'jump', 'activity', 'home'] as const) expect(rowSource(t, row)).toBe('calm');
    expect(animationProfileSchema.safeParse(t).success).toBe(true);
  });

  it('a row names its built-in; a missing one is the standing one', () => {
    const t = temperFrom(builtinProfile('butler')!, 'x');
    const mixed = { ...t, parts: { idle: { from: 'butler' }, walk: { from: 'grandpa' } } };
    expect(rowSource(mixed, 'walk')).toBe('grandpa');
    expect(rowSource(mixed, 'home')).toBe('butler');
    // Standing like the Butler takes his style.
    expect(composeProfile(mixed).style).toBe('butler');
  });
});

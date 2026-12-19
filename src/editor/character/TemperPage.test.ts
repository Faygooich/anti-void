import { describe, expect, it } from 'vitest';
import { builtinProfile, composeProfile } from '../../model/profileParts';
import { temperamentName } from '../../model/profiles';
import { animationProfileSchema } from '../../model/schemas';
import { ROWS, rowSource, temperFrom } from './TemperPage';

describe('«Темпераменты»: an own temperament', () => {
  it('starts as its base in every row, with an own id and the name given', () => {
    const calm = builtinProfile('calm')!;
    const t = temperFrom(calm, 'Новый темперамент');
    expect(t.id).toMatch(/^own_[a-z0-9]+$/);
    expect(t.name).toEqual({ ru: 'Новый темперамент', en: 'Новый темперамент' });
    expect(t.emotes).toEqual(calm.emotes);
    for (const row of ROWS) expect(rowSource(t, row)).toBe('calm');
    expect(animationProfileSchema.safeParse(t).success).toBe(true);
  });

  it('a row names its built-in; a missing one is the standing one', () => {
    const t = temperFrom(builtinProfile('butler')!, 'x');
    const mixed = { ...t, parts: { idle: { from: 'butler' }, walk: { from: 'grandpa' } } };
    expect(rowSource(mixed, 'walk')).toBe('grandpa');
    expect(rowSource(mixed, 'home')).toBe('butler');
    // «Занятия» not set apart follow the old common row, then the standing one.
    expect(rowSource({ ...mixed, parts: { ...mixed.parts, activity: { from: 'student' } } }, 'read')).toBe('student');
    expect(rowSource(mixed, 'type')).toBe('butler');
    // Standing like the Butler takes his style.
    expect(composeProfile(mixed).style).toBe('butler');
  });

  it('shows its own name where a Матия\'s temperament is named (profile «Матии», «Мои Матии»), worn or not', () => {
    const t = temperFrom(builtinProfile('butler')!, 'Задумчивый дворецкий');
    expect(temperamentName({ profileId: t.id, customProfile: t }, 'ru')).toBe('Задумчивый дворецкий');
    expect(temperamentName({ profileId: t.id, customProfile: t }, 'en')).toBe('Задумчивый дворецкий');
    // Kept but not worn: the built-in she wears is named.
    expect(temperamentName({ profileId: 'calm', customProfile: t }, 'ru')).toBe(builtinProfile('calm')!.name.ru);
  });
});

import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from './character';
import { allowedCharacter, BUILTIN_PROFILES, isAdminEmote, pickableProfiles, usesAdminProfile } from './profiles';
import { characterSchema } from './schemas';

describe('admin-only temperaments', () => {
  const cereteel = { ...createDefaultCharacter('Ц'), profileId: 'cereteel' };

  it('only admins get Церетэл in the picker', () => {
    expect(pickableProfiles(true).some((p) => p.id === 'cereteel')).toBe(true);
    expect(pickableProfiles(false).some((p) => p.id === 'cereteel')).toBe(false);
    expect(pickableProfiles(false).length).toBe(BUILTIN_PROFILES.length - 1);
  });

  it('swaps it for the default on anyone else, also dressed up as a custom temperament', () => {
    expect(allowedCharacter(cereteel, true)).toBe(cereteel);
    expect(allowedCharacter(cereteel, false).profileId).toBe('calm');
    const calm = BUILTIN_PROFILES.find((p) => p.id === 'calm')!;
    const borrowed = { ...createDefaultCharacter('Х'), profileId: 'x', customProfile: { ...calm, id: 'x', emotes: ['wave', 'poof'] as typeof calm.emotes } };
    expect(usesAdminProfile(borrowed)).toBe(true);
    expect(allowedCharacter(borrowed, false).customProfile).toBeNull();
    const plain = createDefaultCharacter('П');
    expect(allowedCharacter(plain, false)).toBe(plain);
  });

  it('knows its emotes', () => {
    expect(isAdminEmote('crown')).toBe(true);
    expect(isAdminEmote('wave')).toBe(false);
  });
});

describe('headwear', () => {
  it('characters from before it get an empty, switched-off slot', () => {
    const c = createDefaultCharacter('Старый') as unknown as { parts: Record<string, unknown> };
    delete c.parts.hat;
    const parsed = characterSchema.parse(c);
    expect(parsed.parts.hat.enabled).toBe(false);
    expect(parsed.parts.hat.sprite.assetId).toBeNull();
  });
});

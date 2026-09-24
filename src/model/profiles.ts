import type { AnimationProfile, CharacterData } from '../types/character';
import profilesJson from '../content/anim/profiles.json';

/**
 * Built-in temperaments, kept as data in content/anim/profiles.json (the animation studio,
 * tools/anim-studio, edits that file). The first five are only numbers; the rest also name a motion
 * style (game/character/motionStyles.ts) for gaits numbers can't express. A temperament can also
 * ship as `customProfile` inside a `.subspace`. The schema test keeps the file honest.
 */
export const BUILTIN_PROFILES = profilesJson as readonly AnimationProfile[];

export const DEFAULT_PROFILE_ID = 'calm';

export function resolveProfile(character: Pick<CharacterData, 'profileId' | 'customProfile'>): AnimationProfile {
  if (character.customProfile && character.customProfile.id === character.profileId) return character.customProfile;
  return BUILTIN_PROFILES.find((p) => p.id === character.profileId) ?? BUILTIN_PROFILES[0]!;
}

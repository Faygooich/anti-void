import type { AnimationProfile, CharacterData } from '../types/character';
import profilesJson from '../content/anim/profiles.json';
import { composeProfile, partSources } from './profileParts';

/**
 * Built-in temperaments, kept as data in content/anim/profiles.json (the animation studio,
 * tools/anim-studio, edits that file). The first five are only numbers; the rest also name a motion
 * style (game/character/motionStyles.ts) for gaits numbers can't express. A temperament can also
 * ship as `customProfile` inside a `.subspace`. The schema test keeps the file honest.
 */
export const BUILTIN_PROFILES = profilesJson as readonly AnimationProfile[];

export const DEFAULT_PROFILE_ID = 'calm';

export function resolveProfile(character: Pick<CharacterData, 'profileId' | 'customProfile'>): AnimationProfile {
  if (character.customProfile && character.customProfile.id === character.profileId) return composeProfile(character.customProfile);
  return BUILTIN_PROFILES.find((p) => p.id === character.profileId) ?? BUILTIN_PROFILES[0]!;
}

/**
 * Temperaments only an admin may wear. Nobody else sees them in the picker, and a room swaps them
 * for the default on anyone else's Матия — also when they come in a file, or dressed up as a
 * custom temperament that borrows their gait or emotes.
 */
export const ADMIN_PROFILE_IDS: readonly string[] = ['cereteel'];
const ADMIN_PROFILES = BUILTIN_PROFILES.filter((p) => ADMIN_PROFILE_IDS.includes(p.id));
const ADMIN_STYLES = new Set<string>(ADMIN_PROFILES.flatMap((p) => (p.style ? [p.style] : [])));
const ADMIN_EMOTES = new Set<string>(ADMIN_PROFILES.flatMap((p) => [...p.emotes, ...(p.idleGags ?? [])]));

/**
 * Emotes a player earns (an event's gift…), not tied to any temperament: whoever has one plays it on
 * any Матия (key 5, «Эмоция 5»), nobody else; the room drops it from anyone who hasn't it.
 * The server keeps who has which (earned_emotes); the source is what gave it.
 */
export const EARNED_EMOTES = ['popper'] as const;
export type EarnedEmote = (typeof EARNED_EMOTES)[number];
export const isEarnedEmote = (id: string): id is EarnedEmote => (EARNED_EMOTES as readonly string[]).includes(id);

/** An emote only admins' Матии play. */
export const isAdminEmote = (id: string): boolean => ADMIN_EMOTES.has(id);

/** The temperaments someone may pick. */
export const pickableProfiles = (admin: boolean): readonly AnimationProfile[] =>
  admin ? BUILTIN_PROFILES : BUILTIN_PROFILES.filter((p) => !ADMIN_PROFILE_IDS.includes(p.id));

/** Whether this Матия wears an admin-only temperament, or a custom one built from its parts. */
export function usesAdminProfile(character: Pick<CharacterData, 'profileId' | 'customProfile'>): boolean {
  const p = resolveProfile(character);
  if (ADMIN_PROFILE_IDS.includes(p.id) || partSources(p).some((id) => ADMIN_PROFILE_IDS.includes(id))) return true;
  return (!!p.style && ADMIN_STYLES.has(p.style)) || [...p.emotes, ...(p.idleGags ?? [])].some((e) => ADMIN_EMOTES.has(e));
}

/** The Матия as someone may wear it: without an admin-only temperament unless they are an admin. */
export function allowedCharacter<C extends Pick<CharacterData, 'profileId' | 'customProfile'>>(character: C, admin: boolean): C {
  if (admin || !usesAdminProfile(character)) return character;
  return { ...character, profileId: DEFAULT_PROFILE_ID, customProfile: null };
}

/** A Матия's temperament name, in the page's language. */
export function temperamentName(character: Pick<CharacterData, 'profileId' | 'customProfile'>, lang: 'ru' | 'en'): string {
  const p = resolveProfile(character) as { name?: { ru?: string; en?: string } | string };
  return typeof p.name === 'string' ? p.name : (p.name?.[lang] ?? p.name?.ru ?? '');
}

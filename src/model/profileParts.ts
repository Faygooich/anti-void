import type { AnimationProfile, BusyKind, MotionPart, ProfilePart } from '../types/character';
import { BUSY_KINDS, MOTION_PARTS, PART_NUMBERS } from '../types/character';
import profilesJson from '../content/anim/profiles.json';

/*
 * A home-made temperament is put together from parts of the built-in ones (AnimationProfile.parts):
 * it may stand like the Butler, walk like Grandpa, run like the Mime and jump like the Diva, each
 * part with its numbers tuned. The animator mixes the parts by how the Матия moves; everything else
 * reads the profile's own numbers, which composeProfile keeps in step with the parts.
 */

const BUILTINS = profilesJson as readonly AnimationProfile[];
const builtin = (id: string | undefined): AnimationProfile | undefined => (id ? BUILTINS.find((p) => p.id === id) : undefined);

/** A built-in temperament by id. */
export const builtinProfile = builtin;

/** One part as a whole temperament: the built-in it comes from with its numbers tuned. */
function partOf(base: AnimationProfile, part: ProfilePart | undefined): AnimationProfile {
  const from = builtin(part?.from);
  if (!from) return base;
  const tuned: AnimationProfile = { ...from };
  for (const k of PART_NUMBERS) {
    const v = part?.tune?.[k];
    if (typeof v === 'number' && Number.isFinite(v)) tuned[k] = v;
  }
  return tuned;
}

const partsCache = new WeakMap<AnimationProfile, Record<MotionPart, AnimationProfile>>();

/** The temperament each motion part plays (the profile itself where it names no part). */
export function motionParts(profile: AnimationProfile): Record<MotionPart, AnimationProfile> {
  let r = partsCache.get(profile);
  if (!r) {
    r = {} as Record<MotionPart, AnimationProfile>;
    // Parts that name the same built-in with the same numbers are one and the same.
    const seen = new Map<string, AnimationProfile>();
    for (const k of MOTION_PARTS) {
      const part = profile.parts?.[k];
      const key = builtin(part?.from) ? `${part!.from}:${PART_NUMBERS.map((n) => part!.tune?.[n] ?? '').join(',')}` : '';
      r[k] = seen.get(key) ?? partOf(profile, part);
      seen.set(key, r[k]);
    }
    partsCache.set(profile, r);
  }
  return r;
}

/** Whether the profile is put together from parts that differ from it. */
export function hasParts(profile: AnimationProfile): boolean {
  const ps = profile.parts;
  return !!ps && (MOTION_PARTS.some((k) => !!builtin(ps[k]?.from)) || !!builtin(ps.activity?.from) || BUSY_KINDS.some((k) => !!builtin(ps[k]?.from)) || !!builtin(ps.home?.from));
}

const composed = new WeakMap<AnimationProfile, AnimationProfile>();

/**
 * The profile with its own numbers taken from its parts, for everything that reads one temperament:
 * standing numbers and the style from the standing part, the walk speed (it scales the gait to the
 * real speed) from the walking one. A profile without parts comes back as it is.
 */
export function composeProfile(profile: AnimationProfile): AnimationProfile {
  if (!hasParts(profile)) return profile;
  let c = composed.get(profile);
  if (!c) {
    const { idle, walk } = motionParts(profile);
    c = { ...profile };
    for (const k of PART_NUMBERS) c[k] = idle[k];
    c.walkSpeed = walk.walkSpeed;
    if (idle !== profile) {
      if (idle.style) c.style = idle.style;
      else delete c.style;
    }
    composed.set(profile, c);
    // Asked again with what it gave, it is the same.
    composed.set(c, c);
    partsCache.set(c, motionParts(profile));
  }
  return c;
}

/**
 * Whose busy loop `kind` (or way of holding a thing, `carry`) the temperament plays: a built-in's id.
 * Each of «Занятия» may come from its own built-in; the rest from `activity`, then the profile itself.
 */
export function activitySource(profile: Pick<AnimationProfile, 'id' | 'parts'>, kind?: BusyKind | null): string {
  const ps = profile.parts;
  return (kind ? builtin(ps?.[kind]?.from)?.id : undefined) ?? builtin(ps?.activity?.from)?.id ?? profile.id;
}

/** Whose home-screen manner it has: a built-in's id. */
export function homeSource(profile: Pick<AnimationProfile, 'id' | 'parts'>): string {
  return builtin(profile.parts?.home?.from)?.id ?? profile.id;
}

/** Every built-in a profile borrows a part from. */
export function partSources(profile: AnimationProfile): string[] {
  const ps = profile.parts;
  if (!ps) return [];
  return [...MOTION_PARTS.map((k) => ps[k]?.from), ps.activity?.from, ...BUSY_KINDS.map((k) => ps[k]?.from), ps.home?.from].filter((x): x is string => !!builtin(x));
}

import { activitySource } from './profileParts';
import type { AnimationProfile, EmoteId } from '../types/character';
import { ACTIVITIES } from '../types/character';

/**
 * The little effects over a Матия that its owner can swap for pictures of their own: the glyphs
 * its emotes let out (a sleepy "z", the Diva's hearts and sparkles, a "!" or "?") and the Void
 * Spirit's ripple ring. The Counter's digits and signs stay text — they are what it counts.
 */
export const CUSTOM_PARTICLES = ['z', '…', '♥', '✦', '!', '?', '♪', 'ring'] as const;
export type ParticleKey = (typeof CUSTOM_PARTICLES)[number];

/** Which of those each emote lets out (kept honest by a test against game/character/emotes.ts). */
export const EMOTE_PARTICLES: Partial<Record<EmoteId, readonly ParticleKey[]>> = {
  goodNight: ['z'],
  faceDesk: ['…'],
  airKiss: ['♥'],
  paparazzi: ['✦'],
  mindPalace: ['!'],
  dissolve: ['ring'],
  dive: ['ring'],
  ripple: ['ring'],
  behold: ['ring'],
  poof: ['ring'],
  forgotWhy: ['!', '?'],
  pardon: ['?'],
  radioExercise: ['♪'],
  baka: ['!'],
  flustered: ['♥'],
};

/**
 * Which of those each temperament's activity loops let out (game/character/activity/<id>.ts, kept
 * honest by the same test): the "…" of typing everywhere, and a temperament's own on top.
 * A temperament without a set of its own plays the calm one.
 */
export const ACTIVITY_PARTICLES: Readonly<Record<string, readonly ParticleKey[]>> = {
  calm: ['…'],
  energetic: ['…', '!'],
  nervous: ['…'],
  confident: ['…'],
  funny: ['…', '?'],
  sleepy: ['…', 'z'],
  drained: ['…'],
  sleepwalker: ['…'],
  tragic: ['…'],
  butler: ['…'],
  diva: ['…', '✦'],
  mime: ['…', '♪'],
  slowmo: ['…'],
  student: ['…'],
  counter: ['…'],
  voidSpirit: ['…', 'ring'],
  fidget: ['…'],
  grandpa: ['…', '?'],
  tsundere: ['…'],
  cereteel: ['…', 'ring'],
};

/** The particles a temperament shows, in the order above; empty when it has none. */
export function profileParticles(profile: Pick<AnimationProfile, 'id' | 'emotes' | 'idleGags' | 'parts'>): ParticleKey[] {
  // Every busy loop's temperament brings its particles (they may come from different ones).
  const found = new Set<ParticleKey>(ACTIVITIES.flatMap((k) => ACTIVITY_PARTICLES[activitySource(profile, k)] ?? ACTIVITY_PARTICLES.calm ?? []));
  for (const e of [...profile.emotes, ...(profile.idleGags ?? [])]) for (const k of EMOTE_PARTICLES[e] ?? []) found.add(k);
  return CUSTOM_PARTICLES.filter((k) => found.has(k));
}

/** The particle an effect event is, when it is one that can be swapped. */
export function particleKey(ev: { kind: 'glyph'; text: string } | { kind: 'ring' } | { kind: 'popper' }): ParticleKey | null {
  if (ev.kind === 'ring') return 'ring';
  if (ev.kind !== 'glyph') return null;
  return (CUSTOM_PARTICLES as readonly string[]).includes(ev.text) ? (ev.text as ParticleKey) : null;
}

import tuningJson from '../../content/anim/tuning.json';
import type { CodeEmoteId, EmoteId } from '../../types/character';
import type { EmoteDef, Pose } from './CharacterAnimator';
import { EMOTES } from './emotes';
import type { EmoteClip } from './keyed/clip';
import { keyedEmote } from './keyed/evaluate';
import { KEYED_EMOTES } from './keyed/registry';

/**
 * The emotes the game plays: the code emotes of emotes.ts and the keyframed ones of
 * content/anim/emotes (a keyframed emote with a code emote's id replaces it), with the timing and
 * strength tweaks of content/anim/tuning.json applied on top. All of it is authored in the
 * animation studio (tools/anim-studio).
 */

export interface EmoteTuning {
  /** Playback speed: 2 plays the emote twice as fast (and it lasts half as long). */
  speed?: number;
  /** Strength: scales how far the emote moves the body away from the pose it started from. */
  amp?: number;
  /** Ease in/out time, seconds (emotes with the classic sine envelope ignore it). */
  ease?: number;
}

export type EmoteTable = Record<EmoteId, EmoteDef>;
export type TuningTable = Partial<Record<EmoteId, EmoteTuning>>;

export const EMOTE_TUNING = tuningJson as TuningTable;

/** Pose fields an emote's strength scales; layers, the tilt pivot and planted legs are switches. */
const SCALED: readonly (keyof Pose)[] = [
  'bodyY', 'bodyRot', 'squash', 'headRot', 'headY', 'armL', 'armR', 'legL', 'legR',
  'armLBend', 'armRBend', 'legLBend', 'legRBend', 'armLScale', 'armRScale', 'legLScale', 'legRScale',
  'legLTurn', 'legRTurn', 'legLX', 'legRX', 'tail', 'spin', 'figureRot', 'figureY',
];

/** The animator's ease time for emotes that don't set one (see CharacterAnimator.applyEmote). */
const DEFAULT_EASE = 0.3;

export function tuneEmote(def: EmoteDef, tune: EmoteTuning | undefined): EmoteDef {
  const speed = tune?.speed ?? 1;
  const amp = tune?.amp ?? 1;
  if (speed === 1 && amp === 1 && tune?.ease === undefined) return def;
  const before = {} as Record<keyof Pose, number>;
  return {
    ...def,
    seconds: def.seconds / speed,
    ease: tune?.ease ?? (def.ease ?? DEFAULT_EASE) / speed,
    apply(p, e) {
      const inner = { ...e, t: e.t * speed, at: (time: number) => e.at(time / speed) };
      if (amp === 1) return def.apply(p, inner);
      const q = p as unknown as Record<keyof Pose, number>;
      for (const k of SCALED) before[k] = q[k];
      def.apply(p, inner);
      for (const k of SCALED) q[k] = before[k] + (q[k] - before[k]) * amp;
    },
  };
}

export function buildEmoteTable(tuning: TuningTable, clips: readonly EmoteClip[]): EmoteTable {
  const table = {} as Record<string, EmoteDef>;
  for (const id of Object.keys(EMOTES) as CodeEmoteId[]) table[id] = EMOTES[id];
  for (const clip of clips) table[clip.id] = keyedEmote(clip);
  for (const id of Object.keys(table)) table[id] = tuneEmote(table[id]!, tuning[id as EmoteId]);
  return table as EmoteTable;
}

export const GAME_EMOTES = buildEmoteTable(EMOTE_TUNING, KEYED_EMOTES);

/** Does the emote go round and round until something else is done (sit, lie down, a dance)? */
export const isLoopEmote = (id: EmoteId): boolean => !!GAME_EMOTES[id]?.loop;

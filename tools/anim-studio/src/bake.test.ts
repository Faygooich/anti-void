import { describe, expect, it } from 'vitest';
import { CharacterAnimator, type EmoteCtx, type Pose } from '../../../src/game/character/CharacterAnimator';
import { EMOTES } from '../../../src/game/character/emotes';
import { emoteClipSchema } from '../../../src/game/character/keyed/clip';
import { keyedEmote } from '../../../src/game/character/keyed/evaluate';
import { DEFAULT_RIG } from '../../../src/game/character/rig';
import { BUILTIN_PROFILES } from '../../../src/model/profiles';
import { CODE_EMOTE_IDS } from '../../../src/types/character';
import { bakeEmote } from './bake';

const CHANNELS: (keyof Pose)[] = ['bodyY', 'bodyRot', 'squash', 'headRot', 'headY', 'armL', 'armR', 'legL', 'legR', 'armLBend', 'armRBend', 'legLBend', 'legRBend', 'tail', 'figureRot', 'figureY'];

/** A standing pose of another temperament than the bake's, so "adds" and "sets" are really tested. */
const other = new CharacterAnimator({ ...BUILTIN_PROFILES[1]!, idleEmoteChance: 0 });
other.setPin({ idleT: 1.3 });
for (let i = 0; i < 40; i++) other.step(1 / 30, { speed: 0, walkSpeed: 3, motion: 'idle', grounded: true, facing: 1 });
const START = other.step(1 / 30, { speed: 0, walkSpeed: 3, motion: 'idle', grounded: true, facing: 1 });
const ctx = (t: number): EmoteCtx => ({ t, k: 1, A: 1, F: 1, rig: DEFAULT_RIG, at: () => false, fx: () => {} });

/** Largest difference between the code emote and its bake, between the baked frames. */
function worstMiss(id: (typeof CODE_EMOTE_IDS)[number]): number {
  const code = EMOTES[id];
  const baked = keyedEmote(bakeEmote(id, { ru: id, en: id }));
  let worst = 0;
  for (let t = 1 / 60; t < code.seconds; t += 1 / 15) {
    const a = { ...START };
    const b = { ...START };
    code.apply(a, ctx(t));
    baked.apply(b, ctx(t));
    for (const c of CHANNELS) worst = Math.max(worst, Math.abs((a[c] as number) - (b[c] as number)));
  }
  return worst;
}

describe('baking code emotes into keys', () => {
  // Channels a code emote only partly blends with the pose it starts from can't be keyed exactly;
  // on another temperament's stance they may miss by a few degrees — a starting point to edit.
  it('every code emote bakes into a valid clip that plays close to the code', () => {
    for (const id of CODE_EMOTE_IDS) {
      const clip = bakeEmote(id, { ru: id, en: id });
      expect(emoteClipSchema.safeParse(clip).success, id).toBe(true);
      expect(worstMiss(id), id).toBeLessThan(0.15);
    }
  });
});

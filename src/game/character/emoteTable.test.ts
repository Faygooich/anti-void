import { describe, expect, it } from 'vitest';
import { EMOTE_IDS } from '../../types/character';
import { CharacterAnimator, type EmoteCtx, type MotionInput, type Pose } from './CharacterAnimator';
import { EMOTE_TUNING, tuneEmote } from './emoteTable';
import { EMOTES } from './emotes';
import { BUILTIN_PROFILES } from '../../model/profiles';
import { DEFAULT_RIG } from './rig';

const idle: MotionInput = { speed: 0, walkSpeed: 3, motion: 'idle', grounded: true, facing: 1 };

/** Copies of one standing pose to apply emotes to (the idle clock starts at a random phase). */
const STANDING = new CharacterAnimator({ ...BUILTIN_PROFILES[0]!, idleEmoteChance: 0 }).step(1 / 30, idle);
const basePose = (): Pose => ({ ...STANDING });

const ctx = (t: number): EmoteCtx => ({ t, k: 1, A: 1, F: 1, rig: DEFAULT_RIG, at: () => false, fx: () => {} });

describe('emote tuning', () => {
  it('no tweak leaves the code emote as it is', () => {
    expect(tuneEmote(EMOTES.whyMe, undefined)).toBe(EMOTES.whyMe);
    expect(tuneEmote(EMOTES.whyMe, { speed: 1, amp: 1 })).toBe(EMOTES.whyMe);
  });

  it('speed shortens the emote and plays the same motion faster', () => {
    const fast = tuneEmote(EMOTES.whyMe, { speed: 2 });
    expect(fast.seconds).toBeCloseTo(EMOTES.whyMe.seconds / 2);
    const a = basePose();
    const b = basePose();
    EMOTES.whyMe.apply(a, ctx(1.2));
    fast.apply(b, ctx(0.6));
    expect(b.armR).toBeCloseTo(a.armR);
    expect(b.headRot).toBeCloseTo(a.headRot);
  });

  it('strength scales how far the emote moves the body', () => {
    const start = basePose();
    const full = basePose();
    const half = basePose();
    const none = basePose();
    EMOTES.whyMe.apply(full, ctx(1.2));
    tuneEmote(EMOTES.whyMe, { amp: 0.5 }).apply(half, ctx(1.2));
    tuneEmote(EMOTES.whyMe, { amp: 0 }).apply(none, ctx(1.2));
    expect(half.armR - start.armR).toBeCloseTo((full.armR - start.armR) / 2);
    expect(none.armR).toBeCloseTo(start.armR);
  });

  it('tuning.json only names real emotes with sane values', () => {
    for (const [id, t] of Object.entries(EMOTE_TUNING)) {
      expect(EMOTE_IDS).toContain(id);
      for (const v of Object.values(t)) expect(Number.isFinite(v) && v > 0 && v < 10).toBe(true);
    }
  });
});

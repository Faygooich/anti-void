import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES } from '../../../model/profiles';
import { ACTIVITIES, type AnimationProfile } from '../../../types/character';
import { CharacterAnimator, type MotionInput, type Pose } from '../CharacterAnimator';
import { ACTIVITY_SETS, activityClip } from '.';

const idle: MotionInput = { speed: 0, walkSpeed: 3, motion: 'idle', grounded: true, facing: 1 };
const walk: MotionInput = { speed: 3, walkSpeed: 3, motion: 'walk', grounded: true, facing: 1 };
const dt = 1 / 30;

const calm = BUILTIN_PROFILES.find((p) => p.id === 'calm')!;
const quiet = (p: AnimationProfile): AnimationProfile => ({ ...p, idleEmoteChance: 0 });
const steps = (a: CharacterAnimator, n: number, input = idle): Pose => {
  let p = a.step(dt, input);
  for (let i = 1; i < n; i++) p = a.step(dt, input);
  return p;
};
/** The biggest change of any angle between two frames. */
const jump = (a: Pose, b: Pose): number =>
  Math.max(...(['bodyRot', 'headRot', 'armL', 'armR', 'armLBend', 'armRBend', 'armLScale', 'armRScale'] as const).map((k) => Math.abs(a[k] - b[k])));

describe('activity loops', () => {
  it('every temperament plays a finite loop for every activity, both ways round', () => {
    for (const profile of BUILTIN_PROFILES) {
      for (const kind of ACTIVITIES) {
        expect(activityClip(profile.id, kind).loop, `${profile.id} ${kind}`).toBe(true);
        for (const F of [1, -1] as const) {
          const a = new CharacterAnimator(quiet(profile));
          a.setArtForward(F);
          a.setActivity(kind);
          for (let i = 0; i < 300; i++) {
            const p = a.step(dt, idle);
            expect(Object.values(p).every((v) => typeof v !== 'number' || Number.isFinite(v)), `${profile.id} ${kind}`).toBe(true);
          }
        }
      }
    }
  });

  it('never squashes an arm: at full strength every arm keeps at least 85 % of its length', () => {
    for (const profile of BUILTIN_PROFILES) {
      for (const kind of ACTIVITIES) {
        const a = new CharacterAnimator(quiet(profile));
        a.setActivity(kind);
        let shortest = Infinity;
        for (let i = 0; i < 240; i++) {
          const p = a.step(dt, idle);
          if ((a.activityClock?.k ?? 0) > 0.9) shortest = Math.min(shortest, p.armLScale, p.armRScale);
        }
        expect(shortest, `${profile.id} ${kind}`).toBeGreaterThanOrEqual(0.85);
      }
    }
  });

  it('every set has all four loops, and every temperament a set of its own', () => {
    for (const [id, set] of Object.entries(ACTIVITY_SETS)) for (const kind of ACTIVITIES) expect(set[kind], `${id} ${kind}`).toBeTruthy();
    for (const p of BUILTIN_PROFILES) expect(ACTIVITY_SETS[p.id], p.id).toBeTruthy();
  });

  it('keeps playing through a change of temperament and fades out when it ends', () => {
    const a = new CharacterAnimator(quiet(calm));
    a.setActivity('write');
    steps(a, 60);
    expect(a.activityClock?.k).toBeCloseTo(1);
    a.setProfile(quiet(BUILTIN_PROFILES.find((p) => p.id === 'energetic')!));
    steps(a, 60);
    expect(a.activity).toBe('write');
    expect(a.activityClock?.k).toBeGreaterThan(0.99);
    a.setActivity(null);
    steps(a, 10);
    expect(a.activityClock).not.toBe(null);
    steps(a, 10);
    expect(a.activityClock).toBe(null);
  });

  it('a loop with a way out of its own plays it at full weight and ends on the rest pose, without a jump', () => {
    const butler = quiet(BUILTIN_PROFILES.find((p) => p.id === 'butler')!);
    const def = activityClip('butler', 'write');
    expect(def.outro).toBeGreaterThan(0);
    const a = new CharacterAnimator(butler);
    a.setActivity('write');
    let prev = steps(a, 90);
    a.setActivity(null);
    let worst = 0;
    const frames = Math.ceil((def.outro! + 0.3) / dt);
    for (let i = 0; i < frames; i++) {
      const p = a.step(dt, idle);
      if (i < Math.floor(def.outro! / dt) - 1) expect(a.activityClock?.k, `frame ${i}`).toBeGreaterThan(0.99);
      worst = Math.max(worst, Math.abs(p.armL - prev.armL), Math.abs(p.armR - prev.armR));
      prev = { ...p };
    }
    expect(a.activityClock).toBe(null);
    expect(worst).toBeLessThan(0.45);
    // Back behind the back, exactly where the stance keeps the hands.
    const rest = steps(new CharacterAnimator(butler), 30);
    expect(prev.armL).toBeCloseTo(rest.armL, 3);
    expect(prev.armR).toBeCloseTo(rest.armR, 3);
    expect(prev.armRLayer).toBe(rest.armRLayer);
  });

  it('steps aside for walking and starts over after stopping', () => {
    const a = new CharacterAnimator(quiet(calm));
    a.setActivity('read');
    steps(a, 90);
    expect(a.activityClock!.t).toBeGreaterThan(2.5);
    steps(a, 20, walk);
    expect(a.activityClock!.k).toBe(0);
    expect(a.activityClock!.t).toBe(0);
    steps(a, 45);
    expect(a.activityClock!.k).toBeGreaterThan(0.9);
    expect(a.activityClock!.t).toBeLessThan(1.5);
  });

  it('lets an emote take the body and comes back after it; no idle gags meanwhile', () => {
    const a = new CharacterAnimator({ ...calm, idleEmoteChance: 1000 });
    a.setActivity('build');
    steps(a, 60);
    expect(a.currentEmote).toBe(null);
    a.playEmote('nod');
    steps(a, 120);
    expect(a.currentEmote).toBe(null);
    expect(a.activity).toBe('build');
    expect(a.activityClock!.k).toBeGreaterThan(0.99);
  });

  it('goes from one activity to the next without a jump', () => {
    const a = new CharacterAnimator(quiet(calm));
    a.setActivity('write');
    let prev = steps(a, 90);
    a.setActivity('type');
    let worst = 0;
    for (let i = 0; i < 60; i++) {
      const p = a.step(dt, idle);
      worst = Math.max(worst, jump(prev, p));
      prev = { ...p };
    }
    expect(worst).toBeLessThan(0.2);
  });
});

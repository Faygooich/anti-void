import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowedCharacter, BUILTIN_PROFILES, resolveProfile, usesAdminProfile } from '../../model/profiles';
import { activitySource, composeProfile, homeSource } from '../../model/profileParts';
import { animationProfileSchema } from '../../model/schemas';
import type { AnimationProfile, ProfileParts } from '../../types/character';
import { CharacterAnimator, type MotionInput, type Pose } from './CharacterAnimator';
import { mirrorPose } from './mirror';

const NUMERIC: (keyof Pose)[] = ['bodyY', 'bodyRot', 'squash', 'headRot', 'headY', 'armL', 'armR', 'legL', 'legR', 'armLBend', 'armRBend', 'legLBend', 'legRBend', 'armLScale', 'armRScale', 'legLScale', 'legRScale', 'legLTurn', 'legRTurn', 'legLX', 'legRX', 'tail', 'spin', 'figureRot', 'figurePivot', 'figureY', 'plantLegs', 'figureScale', 'hatX', 'hatY', 'hatRot', 'hatScale'];
const LAYERS: (keyof Pose)[] = ['armLLayer', 'armRLayer', 'legLLayer', 'legRLayer', 'hatLayer', 'frameState'];

const builtin = (id: string): AnimationProfile => BUILTIN_PROFILES.find((p) => p.id === id)!;
const still: MotionInput = { speed: 0, walkSpeed: 3, motion: 'idle', grounded: true, facing: 1 };
const walk: MotionInput = { speed: 3, walkSpeed: 3, motion: 'walk', grounded: true, facing: 1 };
const run: MotionInput = { speed: 5.5, walkSpeed: 3, motion: 'run', grounded: true, facing: 1 };
const jump: MotionInput = { speed: 0, walkSpeed: 3, motion: 'idle', grounded: false, facing: 1 };

/** A home-made temperament from parts (the calm numbers underneath, as the editor starts it). */
function custom(parts: ProfileParts, extra: Partial<AnimationProfile> = {}): AnimationProfile {
  return composeProfile({ ...builtin('calm'), id: 'mine', name: { ru: 'Моя', en: 'Mine' }, idleEmoteChance: 0, parts, ...extra });
}

/** Steps two animators through the same inputs with the same clocks; the largest difference seen. */
function race(a: AnimationProfile, b: AnimationProfile, script: [MotionInput, number][], from = 0): number {
  const x = new CharacterAnimator({ ...a, idleEmoteChance: 0 });
  const y = new CharacterAnimator({ ...b, idleEmoteChance: 0 });
  let worst = 0;
  let t = 0;
  for (const [input, seconds] of script) {
    for (let i = 0; i < seconds * 60; i++, t += 1 / 60) {
      // The same idle clock on both (it runs at each one's own idle speed otherwise).
      x.setPin({ idleT: t });
      y.setPin({ idleT: t });
      const p = x.step(1 / 60, input);
      const q = y.step(1 / 60, input);
      if (t < from) continue;
      for (const k of NUMERIC) worst = Math.max(worst, Math.abs((p[k] as number) - (q[k] as number)));
    }
  }
  return worst;
}

afterEach(() => vi.restoreAllMocks());

describe('a temperament put together from parts', () => {
  it('all from one built-in moves exactly like it', () => {
    const all = { from: 'butler' };
    const mine = custom({ idle: all, walk: all, run: all, jump: all });
    expect(race(mine, builtin('butler'), [[still, 2], [walk, 2], [run, 2], [jump, 0.6], [still, 1]])).toBeLessThan(1e-9);
  });

  it('stands like its standing part, walks like its walking one, runs and jumps like theirs', () => {
    const mine = custom({ idle: { from: 'butler' }, walk: { from: 'grandpa' }, run: { from: 'mime' }, jump: { from: 'diva' } });
    // Each only once its blend has settled; the lean and the step springs are the part's own.
    expect(race(mine, builtin('butler'), [[still, 3]], 1)).toBeLessThan(1e-6);
    expect(race(mine, builtin('grandpa'), [[walk, 5]], 4)).toBeLessThan(1e-3);
    expect(race(mine, builtin('mime'), [[run, 5]], 4)).toBeLessThan(1e-3);
    // A jump adds the jumping part's own flight to how she stands or moves: from a stand, the
    // Sleepyhead's rag-doll arms over the Butler's stand.
    const ragDoll = custom({ idle: { from: 'butler' }, jump: { from: 'sleepy' } });
    const plain = custom({ idle: { from: 'butler' } });
    expect(race(ragDoll, plain, [[still, 2]])).toBeLessThan(1e-9);
    expect(race(ragDoll, plain, [[jump, 1]], 0.5)).toBeGreaterThan(0.05);
  });

  it('moves from one part to the next without a jump its parts do not have themselves', () => {
    const script: [MotionInput, number][] = [[still, 1], [walk, 1.5], [run, 1.5], [jump, 0.5], [walk, 1], [still, 2]];
    const CH = ['bodyRot', 'headRot', 'armL', 'armR', 'legL', 'legR', 'figureY', 'bodyY'] as const;
    /** The largest change of each channel in one frame over the script. */
    const jolts = (profile: AnimationProfile) => {
      const a = new CharacterAnimator({ ...profile, idleEmoteChance: 0 });
      const worst = Object.fromEntries(CH.map((k) => [k, 0])) as Record<(typeof CH)[number], number>;
      let last: Pose | null = null;
      for (const [input, seconds] of script) {
        for (let i = 0; i < seconds * 60; i++) {
          const p = { ...a.step(1 / 60, input) };
          if (last) for (const k of CH) worst[k] = Math.max(worst[k], Math.abs(p[k] - last[k]));
          last = p;
        }
      }
      return worst;
    };
    const ids = ['voidSpirit', 'grandpa', 'student', 'tragic'];
    const mine = custom({ idle: { from: ids[0]! }, walk: { from: ids[1]! }, run: { from: ids[2]! }, jump: { from: ids[3]! } });
    const own = jolts(mine);
    const theirs = ids.map((id) => jolts(builtin(id)));
    // Grandpa's cane already flicks the arm 0.3 rad in a frame on its own: mixing adds nothing past that.
    for (const k of CH) expect(own[k], k).toBeLessThan(Math.max(...theirs.map((t) => t[k])) + 0.05);
  });

  it('tuned numbers change only their part', () => {
    const mine = custom({ walk: { from: 'calm', tune: { armSwing: 1.2 } } });
    expect(race(mine, builtin('calm'), [[still, 2]])).toBeLessThan(1e-9);
    expect(race(mine, builtin('calm'), [[walk, 3]], 2)).toBeGreaterThan(0.1);
  });

  it('keeps its own numbers in step with the parts for everything else that reads them', () => {
    const mine = custom({ idle: { from: 'sleepy' }, walk: { from: 'energetic' } });
    expect(mine.walkSpeed).toBe(builtin('energetic').walkSpeed);
    expect(mine.idleSpeed).toBe(builtin('sleepy').idleSpeed);
    expect(mine.style).toBe(builtin('sleepy').style);
    expect(composeProfile(mine)).toBe(mine);
    const old = { ...builtin('diva'), id: 'old-file' };
    expect(composeProfile(old)).toBe(old);
    const character = { profileId: 'mine', customProfile: { ...builtin('calm'), id: 'mine', parts: { idle: { from: 'sleepy' } } } };
    expect(resolveProfile(character).style).toBe('sleepy');
  });

  it('borrows busy loops and the home manner by name', () => {
    const mine = custom({ activity: { from: 'counter' }, home: { from: 'grandpa' } });
    expect(activitySource(mine)).toBe('counter');
    expect(homeSource(mine)).toBe('grandpa');
    expect(activitySource(custom({ activity: { from: 'nobody' } }))).toBe('mine');
  });

  it('is valid data, and numbers out of range are not', () => {
    expect(animationProfileSchema.safeParse(custom({ walk: { from: 'mime', tune: { bounce: 0.2 } } })).success).toBe(true);
    expect(animationProfileSchema.safeParse(custom({ walk: { from: 'mime', tune: { bounce: 9 } } })).success).toBe(false);
    expect(animationProfileSchema.safeParse(custom({}, { leftHanded: true })).success).toBe(true);
  });

  it("only an admin may wear one with a part of Церетэл's", () => {
    const character = { profileId: 'mine', customProfile: custom({ run: { from: 'cereteel' } }) };
    expect(usesAdminProfile(character)).toBe(true);
    expect(allowedCharacter(character, false).profileId).toBe('calm');
    expect(allowedCharacter(character, true)).toBe(character);
    expect(usesAdminProfile({ profileId: 'mine', customProfile: custom({ run: { from: 'mime' } }) })).toBe(false);
  });
});

describe('«Левша»', () => {
  it('mirroring a pose twice gives it back', () => {
    const a = new CharacterAnimator(builtin('diva'));
    a.playEmote('hairFlip');
    for (let i = 0; i < 40; i++) a.step(1 / 60, still);
    const p = { ...a.step(1 / 60, still) };
    const q = { ...p };
    mirrorPose(q);
    mirrorPose(q);
    for (const k of [...NUMERIC, ...LAYERS]) expect(q[k], k).toBe(p[k]);
  });

  it('waves with the other hand', () => {
    const peak = (leftHanded: boolean) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.3);
      const a = new CharacterAnimator({ ...builtin('calm'), idleEmoteChance: 0, leftHanded });
      a.playEmote('wave');
      let left = 0;
      let right = 0;
      for (let i = 0; i < 120; i++) {
        const p = a.step(1 / 60, still);
        left = Math.max(left, Math.abs(p.armL));
        right = Math.max(right, Math.abs(p.armR));
      }
      vi.restoreAllMocks();
      return { left, right };
    };
    const r = peak(false);
    const l = peak(true);
    expect(r.right).toBeGreaterThan(r.left + 1);
    expect(l.left).toBeGreaterThan(l.right + 1);
    expect(l.left).toBeCloseTo(r.right, 1);
  });
});

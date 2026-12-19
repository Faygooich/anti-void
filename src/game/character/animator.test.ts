import { describe, expect, it } from 'vitest';
import { EMOTE_NAMES } from '../../model/emotes';
import { BUILTIN_PROFILES } from '../../model/profiles';
import { animationProfileSchema } from '../../model/schemas';
import { EMOTE_IDS } from '../../types/character';
import { CharacterAnimator, type MotionInput, type Pose } from './CharacterAnimator';
import { face, hip, smallOfBack, solve } from './poseKit';
import { arcPoint, DEFAULT_RIG } from './rig';

const NUMERIC: (keyof Pose)[] = ['bodyY', 'bodyRot', 'squash', 'headRot', 'headY', 'armL', 'armR', 'legL', 'legR', 'armLBend', 'armRBend', 'legLBend', 'legRBend', 'armLScale', 'armRScale', 'legLScale', 'legRScale', 'legLTurn', 'legRTurn', 'legLX', 'legRX', 'tail', 'spin', 'figureRot', 'figurePivot', 'figureY', 'plantLegs', 'figureScale', 'hatX', 'hatY', 'hatRot', 'hatScale'];

function finitePose(p: Pose): boolean {
  return NUMERIC.every((k) => Number.isFinite(p[k] as number));
}

const idle: MotionInput = { speed: 0, walkSpeed: 3, motion: 'idle', grounded: true, facing: 1 };
const walk: MotionInput = { speed: 3, walkSpeed: 3, motion: 'walk', grounded: true, facing: -1 };
const run: MotionInput = { speed: 5.5, walkSpeed: 3, motion: 'run', grounded: true, facing: 1 };

describe('temperaments', () => {
  it('every built-in profile is valid and has its own four emotes', () => {
    const seen = new Set<string>();
    for (const p of BUILTIN_PROFILES) {
      expect(animationProfileSchema.safeParse(p).success).toBe(true);
      if (!p.style) continue;
      // Цундере has three, as Спокойный: the author's call.
      expect(p.emotes).toHaveLength(p.id === 'tsundere' ? 3 : 4);
      for (const e of [...p.emotes, ...(p.idleGags ?? [])]) {
        expect(seen.has(e), `${e} is used twice`).toBe(false);
        seen.add(e);
      }
    }
  });

  it('every emote has a name', () => {
    for (const id of EMOTE_IDS) expect(EMOTE_NAMES[id].ru && EMOTE_NAMES[id].en).toBeTruthy();
  });

  it('every style and emote produces a finite pose over time', () => {
    for (const profile of BUILTIN_PROFILES) {
      const a = new CharacterAnimator({ ...profile, idleEmoteChance: 0 });
      for (const input of [idle, walk, run]) {
        for (let i = 0; i < 120; i++) expect(finitePose(a.step(1 / 30, input))).toBe(true);
      }
    }
    const a = new CharacterAnimator({ ...BUILTIN_PROFILES[0]!, idleEmoteChance: 0 });
    for (const id of EMOTE_IDS) {
      a.setArtForward(id.length % 2 ? 1 : -1);
      a.playEmote(id);
      for (let i = 0; i < 200; i++) expect(finitePose(a.step(1 / 30, idle)), id).toBe(true);
    }
  });

  it('a loop emote keeps playing while standing and stops when the Матия moves', () => {
    const a = new CharacterAnimator({ ...BUILTIN_PROFILES[0]!, idleEmoteChance: 0 });
    a.playEmote('sweep');
    for (let i = 0; i < 600; i++) a.step(1 / 30, idle);
    expect(a.currentEmote).toBe('sweep');
    a.step(1 / 30, walk);
    expect(a.currentEmote).toBe(null);
  });

  it("a short emote keeps the loop under it by a key, and ends it when a rule plays it", () => {
    for (const solo of [false, true]) {
      const a = new CharacterAnimator({ ...BUILTIN_PROFILES[0]!, idleEmoteChance: 0 });
      a.playEmote('sitDown');
      for (let i = 0; i < 60; i++) a.step(1 / 30, idle);
      a.playEmote('wave', solo);
      for (let i = 0; i < 600; i++) a.step(1 / 30, idle);
      expect(a.currentEmote).toBe(solo ? null : 'sitDown');
    }
  });

  it('a jump in place ends a loop emote too (a seat), not only walking', () => {
    const a = new CharacterAnimator({ ...BUILTIN_PROFILES[0]!, idleEmoteChance: 0 });
    a.playEmote('sweep');
    for (let i = 0; i < 60; i++) a.step(1 / 30, idle);
    a.step(1 / 30, { ...idle, motion: 'jump', grounded: false });
    expect(a.currentEmote).toBe(null);
  });

  it('the arc IK puts the hand exactly on the face, the hip and the back', () => {
    for (const F of [1, -1]) {
      for (const [limb, target] of [
        [DEFAULT_RIG.armR, face(DEFAULT_RIG, F)],
        [DEFAULT_RIG.armL, face(DEFAULT_RIG, F)],
        [DEFAULT_RIG.armR, hip(DEFAULT_RIG, 'R')],
        [DEFAULT_RIG.armL, smallOfBack(DEFAULT_RIG, F)],
      ] as const) {
        const { angle, bend, scale } = solve(limb, target, { x: 0, y: -1 }, F);
        const tip = arcPoint(limb.length * scale, bend, limb.length * scale);
        const hx = limb.x + tip.x * Math.cos(angle) - tip.y * Math.sin(angle);
        const hy = limb.y + tip.x * Math.sin(angle) + tip.y * Math.cos(angle);
        expect(Math.hypot(hx - target.x, hy - target.y)).toBeLessThan(1e-6);
      }
    }
  });
});

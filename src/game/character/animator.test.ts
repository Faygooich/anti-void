import { describe, expect, it } from 'vitest';
import { EMOTE_NAMES } from '../../model/emotes';
import { BUILTIN_PROFILES } from '../../model/profiles';
import { animationProfileSchema } from '../../model/schemas';
import { EMOTE_IDS } from '../../types/character';
import { CharacterAnimator, type MotionInput, type Pose } from './CharacterAnimator';

const NUMERIC: (keyof Pose)[] = ['bodyY', 'bodyRot', 'squash', 'headRot', 'headY', 'armL', 'armR', 'legL', 'legR', 'tail', 'spin', 'figureRot', 'figurePivot', 'figureY'];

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
      expect(p.emotes).toHaveLength(4);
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
});

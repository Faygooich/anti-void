import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES } from '../../../model/profiles';
import { animationProfileSchema } from '../../../model/schemas';
import { EMOTE_IDS, MOTION_STYLE_IDS } from '../../../types/character';
import { CharacterAnimator, type EmoteCtx, type MotionCtx, type MotionInput, type Pose } from '../CharacterAnimator';
import { face } from '../poseKit';
import { arcPoint, DEFAULT_RIG, type Rig } from '../rig';
import { emoteClipSchema, emptyTracks, styleClipSchema, type EmoteClip, type LimbKey, type StyleClip } from './clip';
import { applyTracks, keyedEmote, keyedStyle, locate, sampleScalar, solveLimbKey } from './evaluate';
import { KEYED_EMOTES, KEYED_STYLES } from './registry';

const idle: MotionInput = { speed: 0, walkSpeed: 3, motion: 'idle', grounded: true, facing: 1 };
const STANDING = new CharacterAnimator({ ...BUILTIN_PROFILES[0]!, idleEmoteChance: 0 }).step(1 / 30, idle);
const pose = (): Pose => ({ ...STANDING });
const ctx = (t: number, k = 1, F = 1, rig: Rig = DEFAULT_RIG): EmoteCtx => ({ t, k, A: 1, F, rig, at: () => false, fx: () => {} });

/** Where a limb's tip ends up, torso space. */
function tip(rig: Rig, limb: 'armR', angle: number, bend: number, scale: number) {
  const r = rig[limb];
  const p = arcPoint(r.length, bend, r.length);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: r.x + (p.x * c - p.y * s) * scale, y: r.y + (p.x * s + p.y * c) * scale };
}

describe('keyframe sampling', () => {
  const keys = [
    { t: 0, v: 0, c: 'linear' as const },
    { t: 1, v: 2 },
    { t: 2, v: 1, c: 'step' as const },
    { t: 3, v: 5 },
  ];

  it('hits every key exactly and eases between them', () => {
    for (const k of keys) expect(sampleScalar(keys, 'bodyY', k.t, null)).toBeCloseTo(k.v);
    expect(sampleScalar(keys, 'bodyY', 0.5, null)).toBeCloseTo(1); // linear
    expect(sampleScalar(keys, 'bodyY', 1.5, null)).toBeCloseTo(1.5); // smooth, symmetric at the middle
    expect(sampleScalar(keys, 'bodyY', 1.25, null)!).toBeGreaterThan(1.5); // smooth starts slow
    expect(sampleScalar(keys, 'bodyY', 2.7, null)).toBeCloseTo(1); // step holds
    expect(sampleScalar(keys, 'bodyY', -1, null)).toBeCloseTo(0);
    expect(sampleScalar(keys, 'bodyY', 9, null)).toBeCloseTo(5);
  });

  it('wraps a loop from the last key back into the first', () => {
    const loop = [
      { t: 0.5, v: 0, c: 'linear' as const },
      { t: 1.5, v: 1, c: 'linear' as const },
    ];
    // Period 2: from t=1.5 (1) to t=2.5≡0.5 (0).
    expect(sampleScalar(loop, 'bodyY', 2, 2)).toBeCloseTo(0.5);
    expect(sampleScalar(loop, 'bodyY', 0, 2)).toBeCloseTo(0.5);
    expect(sampleScalar(loop, 'bodyY', 2.25, 2)).toBeCloseTo(0.25);
    expect(sampleScalar(loop, 'bodyY', 1, 2)).toBeCloseTo(0.5);
    expect(locate(loop, 3.5, 2)!.a.t).toBe(1.5);
  });
});

describe('keyed limbs', () => {
  it('a hand aimed at the face lands on the face whatever the proportions', () => {
    const tall: Rig = {
      ...DEFAULT_RIG,
      armR: { x: 0.26, y: 0.9, length: 0.75 },
      head: { x: 0, y: 1.35, w: 0.8, h: 0.75 },
    };
    const key: LimbKey = { t: 0, angle: 0, bend: 0, target: { anchor: 'face', dx: 0, dy: 0 } };
    for (const rig of [DEFAULT_RIG, tall]) {
      for (const F of [1, -1]) {
        const v = solveLimbKey(key, 'armR', rig, F);
        const p = tip(rig, 'armR', v.angle, v.bend, v.scale);
        const f = face(rig, F);
        expect(Math.hypot(p.x - f.x, p.y - f.y)).toBeLessThan(0.01);
      }
    }
  });

  it('angle keys are mirrored for art that faces left', () => {
    const key: LimbKey = { t: 0, angle: 1.2, bend: 0.3 };
    expect(solveLimbKey(key, 'armL', DEFAULT_RIG, -1)).toEqual({ angle: -1.2, bend: -0.3, scale: 1 });
  });
});

describe('keyed emotes and styles', () => {
  const clip: EmoteClip = {
    id: 'testClip',
    name: { ru: 'тест', en: 'test' },
    seconds: 2,
    tracks: {
      scalars: {
        bodyRot: { mode: 'set', keys: [{ t: 0, v: 0.4 }] },
        bodyY: { mode: 'add', keys: [{ t: 0, v: 0.1 }] },
      },
      limbs: { armR: { mode: 'set', keys: [{ t: 0, angle: 2, bend: 0 }] } },
    },
    events: [],
  };

  it('set tracks replace, add tracks add, both scaled by the envelope', () => {
    const def = keyedEmote(clip);
    const full = pose();
    def.apply(full, ctx(1));
    expect(full.bodyRot).toBeCloseTo(0.4);
    expect(full.bodyY).toBeCloseTo(STANDING.bodyY + 0.1);
    expect(full.armR).toBeCloseTo(2);
    const half = pose();
    def.apply(half, ctx(1, 0.5));
    expect(half.bodyRot).toBeCloseTo((STANDING.bodyRot + 0.4) / 2);
    expect(half.bodyY).toBeCloseTo(STANDING.bodyY + 0.05);
    const left = pose();
    def.apply(left, ctx(1, 1, -1));
    expect(left.bodyRot).toBeCloseTo(-0.4);
  });

  it('a keyed style layers its parts by how much the Матия stands, walks or runs', () => {
    const style: StyleClip = {
      id: 'testStyle',
      name: { ru: 'тест', en: 'test' },
      base: null,
      idle: { seconds: 2, tracks: { scalars: { headRot: { mode: 'set', keys: [{ t: 0, v: 0.3 }] } }, limbs: {} } },
      walk: { tracks: { scalars: { headRot: { mode: 'set', keys: [{ t: 0, v: -0.3 }] } }, limbs: {} } },
      run: { tracks: emptyTracks() },
    };
    const m = (wb: number, run: number): MotionCtx => ({ t: 0, time: 0, phase: 0, s: 0, wb, run, runLinger: run, settle: 0, moving: wb > 0, air: 0, A: 1, F: 1, rig: DEFAULT_RIG });
    const s = keyedStyle(style, null);
    const standing = pose();
    s.apply(standing, m(0, 0));
    expect(standing.headRot).toBeCloseTo(0.3);
    const walking = pose();
    s.apply(walking, m(1, 0));
    expect(walking.headRot).toBeCloseTo(-0.3);
  });

  it('applyTracks does nothing at zero weight', () => {
    const p = pose();
    applyTracks(p, clip.tracks, 0, null, 0, 1, DEFAULT_RIG);
    expect(p).toEqual(STANDING);
  });
});

describe('content/anim', () => {
  it('every saved keyframed emote and style is valid and known to the id lists', () => {
    for (const c of KEYED_EMOTES) {
      expect(emoteClipSchema.safeParse(c).success, c.id).toBe(true);
      expect(EMOTE_IDS).toContain(c.id);
    }
    for (const c of KEYED_STYLES) {
      expect(styleClipSchema.safeParse(c).success, c.id).toBe(true);
      expect(MOTION_STYLE_IDS).toContain(c.id);
    }
  });

  it('every temperament only names emotes and styles that exist', () => {
    for (const p of BUILTIN_PROFILES) expect(animationProfileSchema.safeParse(p).success, p.id).toBe(true);
  });
});

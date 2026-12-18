import { describe, expect, it } from 'vitest';
import profiles from '../../../src/content/anim/profiles.json';
import { createDefaultCharacter } from '../../../src/model/character';
import type { AnimationProfile, ProfileParts } from '../../../src/types/character';
import * as engine from './engine';
import { buildFigures, figureKit } from './figure';
import { lint } from './lint';
import { parseSteps, simulate } from './sim';
import type { Engine } from './types';

/*
 * A temperament put together from parts of others (CharacterAnimator: parts) is checked by the lab
 * the same way the built-ins are: through the walk, the run, the jump and the busy loops, every
 * pairing below must play with no warning - no arm going through the torso when two parts keep
 * it in different layers, no hand jerked off at the start of a change, a busy loop of one
 * temperament settling onto another's stance.
 */

const E = { ...engine, script: null } as Engine;
const all = profiles as unknown as AnimationProfile[];
const GAIT = 'stand 1.5, walk 2.5, run 2.5, stand 2, jump, stand 1';

function mix(spec: Record<string, string>, leftHanded = false): AnimationProfile {
  const idle = all.find((p) => p.id === (spec.idle ?? 'calm'))!;
  const walk = all.find((p) => p.id === (spec.walk ?? idle.id))!;
  const parts: ProfileParts = {};
  for (const k of ['idle', 'walk', 'run', 'jump', 'activity', 'home'] as const) if (spec[k]) parts[k] = { from: spec[k] };
  return { ...idle, id: 'mix', walkSpeed: walk.walkSpeed, parts, ...(leftHanded ? { leftHanded } : {}) };
}

function warnings(profile: AnimationProfile, steps: string, artLeft = false): string[] {
  const c = createDefaultCharacter('t');
  if (artLeft) c.artFacing = 'left';
  const kit = figureKit(E, c);
  const sim = simulate(E, kit, profile, parseSteps(steps, Object.keys(E.GAME_EMOTES)), { fps: 60, seed: 1, gags: false, script: null });
  return lint(sim, buildFigures(kit, sim.frames, !!profile.leftHanded), kit)
    .notes.filter((n) => n.level === 'WARN')
    .map((n) => `${n.t.toFixed(2)} ${n.text}`);
}

describe('a temperament from parts, in the lab', () => {
  const gaits = [
    { idle: 'voidSpirit', walk: 'grandpa', run: 'student', jump: 'tragic' },
    { idle: 'butler', walk: 'grandpa', run: 'mime', jump: 'diva' },
    { idle: 'cereteel', walk: 'sleepy', run: 'fidget', jump: 'slowmo' },
    { idle: 'grandpa', walk: 'voidSpirit', run: 'butler', jump: 'sleepy' },
    { idle: 'sleepwalker', walk: 'drained', run: 'energetic', jump: 'mime' },
  ];
  // The student's run swaps its arms' draw order on its own (the built-in does it too).
  const own = (w: string) => w.includes('arms swap draw order');

  for (const spec of gaits) {
    const name = Object.values(spec).join('/');
    it(`walks, runs and jumps without a pop: ${name}`, () => {
      expect(warnings(mix(spec), GAIT).filter((w) => !own(w))).toEqual([]);
    });
    it(`and so with the art drawn looking left: ${name}`, () => {
      expect(warnings(mix(spec), GAIT, true).filter((w) => !own(w))).toEqual([]);
    });
  }

  // «Анимации» → «Части»: strong numbers in every state still play with no pop - each state's numbers
  // fade in as she gets into it, a part's own pace comes back to the body's.
  const DEG = Math.PI / 180;
  const tunes: { name: string; base: string; tune: AnimationProfile['bodyTune'] }[] = [
    {
      name: 'fast arms on the run, lagging head, a raised tail',
      base: 'calm',
      tune: { leftArm: { run: { speed: 2, amp: 1.6 } }, rightArm: { run: { speed: 2, amp: 1.6 } }, head: { walk: { lag: 1, amp: 1.8, tilt: 20 * DEG } }, tail: { idle: { amp: 2, tilt: 30 * DEG } } },
    },
    {
      name: 'slow legs walking, legs tucked in the air, a trembling torso',
      base: 'butler',
      tune: { leftLeg: { walk: { speed: 0.6 }, jump: { tilt: 35 * DEG } }, rightLeg: { walk: { speed: 0.6 }, jump: { tilt: 35 * DEG } }, torso: { idle: { jitter: 1 }, run: { tilt: 15 * DEG } }, hat: { walk: { lag: 1, amp: 2 } } },
    },
  ];
  for (const x of tunes) {
    it(`tuned parts play without a pop: ${x.name}`, () => {
      const base = all.find((p) => p.id === x.base)!;
      expect(warnings({ ...base, bodyTune: x.tune }, GAIT).filter((w) => !own(w))).toEqual([]);
    });
  }

  const busy = [
    { idle: 'butler', activity: 'counter' },
    { idle: 'voidSpirit', activity: 'butler' },
    { idle: 'grandpa', activity: 'diva' },
    { idle: 'sleepy', activity: 'diva' },
    { idle: 'mime', activity: 'student' },
  ];
  for (const spec of busy) {
    for (const kind of ['type', 'write', 'read', 'build']) {
      it(`busy loop ${kind} of ${spec.activity} on the stance of ${spec.idle}`, () => {
        expect(warnings(mix(spec), `stand 1, activity ${kind} 8, walk 1.5, stand 1`)).toEqual([]);
      });
    }
    it(`left-handed, ${spec.activity} on ${spec.idle}`, () => {
      expect(warnings(mix(spec, true), 'stand 1, activity type 6, walk 1.5, stand 1')).toEqual([]);
    });
  }
});

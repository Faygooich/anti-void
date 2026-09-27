import { mix, smooth } from '../animMath';
import type { Pose } from '../CharacterAnimator';
import { BEHIND, type Side, sideSign } from '../poseKit';

/*
 * Helpers for Дед у подъезда. His rest pose keeps both hands clasped behind the back (drawn
 * behind the torso), so every gesture first has to bring a hand out from there — and bring it
 * back — without the arm popping from behind the torso to in front of it while it covers it.
 * The way out is always the same: the arm swings out to hang at its own side, clear of the
 * torso, and only there does it change its draw layer.
 */

const ARM = { L: 'armL', R: 'armR' } as const;
const BEND = { L: 'armLBend', R: 'armRBend' } as const;
const SCALE = { L: 'armLScale', R: 'armRScale' } as const;
const LAYER = { L: 'armLLayer', R: 'armRLayer' } as const;

/** The arm on the side the Матия looks toward (its side sign equals F), and the other one. */
export const lead = (F: number): Side => (F > 0 ? 'R' : 'L');
export const trail = (F: number): Side => (F > 0 ? 'L' : 'R');

/** Where a freed arm hangs: out at its own side, clear of the torso. */
export const HANG = 0.7;
/** Past this outward angle an arm is clear of the torso and may change its draw layer. */
export const CLEAR = 1.4;

/** Blends an arm toward a shoulder angle and curl (full length), leaving its draw layer alone. */
export function limb(p: Pose, side: Side, angle: number, bend: number, k: number): void {
  p[ARM[side]] = mix(p[ARM[side]], angle, k);
  p[BEND[side]] = mix(p[BEND[side]], bend, k);
  p[SCALE[side]] = mix(p[SCALE[side]], 1, k);
}

/**
 * The arm leaves the hands-behind-the-back rest: `out` 0 → 1 swings it from where the style left
 * it to hanging at its side (or, straight, to `angle` — outward, radians).
 */
export function unclasp(p: Pose, side: Side, out: number, k: number, angle = HANG): void {
  limb(p, side, sideSign(side) * angle, 0, out * k);
}

/**
 * The arm's draw layer: behind the torso until the arm has swung out past CLEAR (its outward
 * angle, radians — lower, the shoulder still covers the torso's edge), then `layer`; `latched`
 * keeps `layer` while the arm is out whatever its angle. Call it last, after every helper that
 * may have set a layer of its own.
 */
export function freedLayer(p: Pose, side: Side, k: number, layer: number, latched = false): void {
  if (k > 0.5) p[LAYER[side]] = latched || sideSign(side) * p[ARM[side]] >= CLEAR ? layer : BEHIND;
}

/** 0 → 1 over [a, b] with one soft overshoot: o = 1 → 4 %, 1.7 → 10 %, 2.5 → 19 %. */
export const arrive = (t: number, a: number, b: number, o = 1): number => {
  const v = smooth((t - a) / (b - a)) - 1;
  return 1 + v * v * ((o + 1) * v + o);
};

/** A 0 → 1 → 0 pulse from rest to rest: up over [a, a + up], down over the next `down` seconds. */
export const pulse = (t: number, a: number, up: number, down: number): number => {
  const x = (t - a) / up;
  if (x <= 0) return 0;
  if (x < 1) return smooth(x);
  return 1 - smooth((t - a - up) / down);
};

export { clamp01, seg } from '../animMath';
export { face, FRONT, reach, sideSign, temple } from '../poseKit';

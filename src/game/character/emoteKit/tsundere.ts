import { mix } from '../animMath';
import type { Pose } from '../CharacterAnimator';
import type { Rig } from '../rig';
import { FRONT, reach, type Side, sideSign } from '../poseKit';

/*
 * Helpers for Цундере. Her rest pose keeps the arms crossed over the chest (drawn in front of the
 * torso), so a gesture that needs a hand first takes it out of the cross — and puts it back —
 * without the arm popping from in front of the torso to its own layer while it covers it. The way
 * out is the one Дед uses for his hands behind the back: the arm swings out to hang at its own
 * side, and only there does it change its draw layer.
 */

const ARM = { L: 'armL', R: 'armR' } as const;
const BEND = { L: 'armLBend', R: 'armRBend' } as const;
const SCALE = { L: 'armLScale', R: 'armRScale' } as const;
const LAYER = { L: 'armLLayer', R: 'armRLayer' } as const;

/** Where a freed arm hangs: out at its own side, clear of the torso. */
export const HANG = 0.55;
/** Past this outward angle the arm no longer covers the torso and may change its draw layer. */
export const CLEAR = 0.4;

/**
 * Where each hand lies in the cross, torso space: on the other arm, just above the other elbow.
 * The right forearm lies over the left, a little higher; `tight` (0..1) hugs them in closer and
 * higher, as in «Хмф!».
 */
export function crossPoint(rig: Rig, side: Side, tight = 0): { x: number; y: number } {
  const w = rig.torso.right - rig.torso.left;
  const h = rig.torso.top - rig.torso.bottom;
  const s = sideSign(side);
  const y = rig.torso.bottom + (side === 'R' ? 0.6 : 0.52) * h + 0.06 * tight * h;
  return { x: -s * (0.3 - 0.06 * tight) * w, y };
}

/** Arms crossed over the chest, the elbows out and down; drawn in front of the torso. */
export function cross(p: Pose, rig: Rig, F: number, k: number, tight = 0, which: 'both' | Side = 'both'): void {
  for (const side of ['L', 'R'] as const) {
    if (which !== 'both' && which !== side) continue;
    reach(p, rig, side, crossPoint(rig, side, tight), F, k, { hint: { x: sideSign(side), y: -0.55 }, layer: FRONT });
  }
}

/** Blends an arm toward a shoulder angle and curl (full length), leaving its draw layer alone. */
export function limb(p: Pose, side: Side, angle: number, bend: number, k: number): void {
  p[ARM[side]] = mix(p[ARM[side]], angle, k);
  p[BEND[side]] = mix(p[BEND[side]], bend, k);
  p[SCALE[side]] = mix(p[SCALE[side]], 1, k);
}

/** The arm leaves the cross: `out` 0 → 1 swings it from where the style left it to hanging at its side. */
export function uncross(p: Pose, side: Side, out: number, k: number, angle = HANG): void {
  limb(p, side, sideSign(side) * angle, 0, out * k);
}

/**
 * The arm's draw layer: in front of the torso until it has swung out past CLEAR, then `layer`.
 * Call it last, after every helper that may have set a layer of its own.
 */
export function freedLayer(p: Pose, side: Side, k: number, layer: number): void {
  if (k > 0.5) p[LAYER[side]] = sideSign(side) * p[ARM[side]] >= CLEAR ? layer : FRONT;
}

/** The arm on the side the Матия looks toward, and the other one. */
export const lead = (F: number): Side => (F > 0 ? 'R' : 'L');
export const trail = (F: number): Side => (F > 0 ? 'L' : 'R');

import { mix } from '../animMath';
import type { Pose } from '../CharacterAnimator';
import type { Rig } from '../rig';
import { reach, type Side, sideSign } from '../poseKit';

/*
 * Helpers for Цундере. Her arms hang straight and a little stiff at her sides (fists, as if held
 * down on purpose); now and then, and in her emotes, she folds them: the upper arms down along her
 * sides, a rounded elbow (rig.ts arcPoint, `elbow`), the forearms across the chest one over the
 * other. Folded arms stay on their own layer — over the torso, under the head — so folding and
 * unfolding never switches a draw layer.
 */

const ARM = { L: 'armL', R: 'armR' } as const;
const BEND = { L: 'armLBend', R: 'armRBend' } as const;
const SCALE = { L: 'armLScale', R: 'armRScale' } as const;
const ELBOW = { L: 'armLElbow', R: 'armRElbow' } as const;
const LAYER = { L: 'armLLayer', R: 'armRLayer' } as const;

/** How far out from her sides the hanging arms are held, radians. */
export const HANG = 0.1;

/**
 * Where each hand lies when the arms are folded, torso space: just past the middle of the chest.
 * The hand sits about half an arm length below and across from its shoulder, so the arm folds about
 * a right angle at the elbow — the upper arm down her side, the forearm across. The forearm of the
 * arm away from where she looks (`trail`) lies over the other, clearly higher: the renderer puts
 * the hand nearer the other shoulder on top, and the busy loops want that arm on top too, so
 * leaving a fold for one never swaps the arms' draw order. That arm folds first and lets go last.
 * `tight` (0..1) folds them higher and further across, as in «Хмф!».
 */
export function crossPoint(rig: Rig, side: Side, F: number, tight = 0): { x: number; y: number } {
  const s = sideSign(side);
  const arm = side === 'L' ? rig.armL : rig.armR;
  const w = rig.torso.right - rig.torso.left;
  return {
    x: -s * (0.24 + 0.08 * tight) * w,
    y: arm.y - (0.5 - 0.08 * tight - (side === trail(F) ? 0.1 : 0)) * arm.length,
  };
}

/** Arms folded across the chest with rounded elbows out and down; the arms keep their own layer. */
export function fold(p: Pose, rig: Rig, F: number, k: number, tight = 0, which: 'both' | Side = 'both'): void {
  for (const side of ['L', 'R'] as const) {
    if (which !== 'both' && which !== side) continue;
    reach(p, rig, side, crossPoint(rig, side, F, tight), F, k, { hint: { x: sideSign(side), y: -0.9 }, layer: 0, elbow: 1 });
  }
}

/** Blends an arm toward a shoulder angle and curl, full length, no elbow, leaving its draw layer alone. */
export function limb(p: Pose, side: Side, angle: number, bend: number, k: number): void {
  p[ARM[side]] = mix(p[ARM[side]], angle, k);
  p[BEND[side]] = mix(p[BEND[side]], bend, k);
  p[SCALE[side]] = mix(p[SCALE[side]], 1, k);
  p[ELBOW[side]] = mix(p[ELBOW[side]], 0, k);
}

/** The arm hanging straight down at her side, `out` radians away from it (her own layer). */
export function hang(p: Pose, side: Side, k: number, out = HANG): void {
  limb(p, side, sideSign(side) * out, 0, k);
  if (k > 0.5) p[LAYER[side]] = 0;
}

/** The arm on the side the Матия looks toward, and the other one. */
export const lead = (F: number): Side => (F > 0 ? 'R' : 'L');
export const trail = (F: number): Side => (F > 0 ? 'L' : 'R');

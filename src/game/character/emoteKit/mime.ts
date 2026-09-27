/** Small timing helpers for the Мим / Неспешный / Изучающий людей emotes and gaits. */
import { mix, smooth } from '../animMath';
import type { Pose } from '../CharacterAnimator';
import { solve, type Pt, type Side } from '../poseKit';
import type { Rig } from '../rig';

export { clamp01 } from '../animMath';
export { face, step } from '../poseKit';

/**
 * 0 → 1 over [a, b] with one soft overshoot, zero speed at both ends.
 * `o` = 1 → about 4 %, 1.7 → about 10 %.
 */
export function back(t: number, a: number, b: number, o = 1): number {
  const v = smooth((t - a) / (b - a)) - 1;
  return 1 + v * v * ((o + 1) * v + o);
}

/** 0 → 1 → 0 across [a, b], zero speed at both ends and at the top (smooth, not a sine). */
export function arch(t: number, a: number, b: number): number {
  const s = smooth((t - a) / (b - a));
  return 4 * s * (1 - s);
}

/**
 * A mime's "click" into a new pose: 0 before `t0`, 1 after, a crisp smoothstep move over `len`
 * seconds and a small (6 %) overshoot that settles just after — soft at the start, so the first
 * frame is not a jolt.
 */
export function click(t: number, t0: number, len = 0.1): number {
  if (t <= t0) return 0;
  return smooth((t - t0) / len) + 0.06 * arch(t, t0 + 0.55 * len, t0 + 1.7 * len);
}

/**
 * `reach` for a hand raised out to its own side (palms on a pane, arms over the head): the same
 * arc IK, but the shoulder angle is taken the short way round. poseKit's `reach` picks the swing
 * "through the front", which for F = −1 turns a raised right arm into a full loop the other way.
 */
export function reachSide(p: Pose, rig: Rig, side: Side, target: Pt, F: number, k: number, hint: Pt, layer = 0): void {
  const limb = side === 'L' ? rig.armL : rig.armR;
  const sol = solve(limb, target, hint, F);
  const angle = Math.atan2(Math.sin(sol.angle), Math.cos(sol.angle));
  const s = side === 'L' ? 'L' : 'R';
  p[`arm${s}`] = mix(p[`arm${s}`], angle, k);
  p[`arm${s}Bend`] = mix(p[`arm${s}Bend`], sol.bend, k);
  p[`arm${s}Scale`] = mix(p[`arm${s}Scale`], sol.scale, k);
  if (k > 0.35) p[`arm${s}Layer`] = layer;
}

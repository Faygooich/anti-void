import { clamp01, mix, smooth } from '../animMath';
import type { Pose } from '../CharacterAnimator';
import { solve, type Pt } from '../poseKit';
import type { Rig } from '../rig';

/*
 * Small timing helpers for the Трагик / Дворецкий / Дива emotes (animation rework, group "tragic").
 * All times are seconds of the emote's own clock.
 */

/** 0 → 1 over [a, b] with one soft overshoot and zero speed at both ends: o = 1 → 4 %, 1.7 → 10 %. */
export const back = (t: number, a: number, b: number, o = 1): number => {
  const v = smooth((t - a) / (b - a)) - 1;
  return 1 + v * v * ((o + 1) * v + o);
};

/** 0 → 1 → 0 over [a, b] with zero speed at both ends (a sin² arch, unlike `bump`). */
export const arch = (t: number, a: number, b: number): number => {
  const s = Math.sin(Math.PI * clamp01((t - a) / (b - a)));
  return s * s;
};

/** One damped swing that starts at `t0` (0 before it): a head or hand settling after a jolt. */
export const settle = (t: number, t0: number, hz = 3, decay = 6): number => {
  const u = t - t0;
  if (u <= 0) return 0;
  return Math.exp(-decay * u) * Math.sin(u * hz * Math.PI * 2);
};

/** Linear blend of two points. */
export const lerpPt = (a: Pt, b: Pt, k: number): Pt => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) });

/**
 * A point in front of one shoulder: `reachK` arm lengths forward, `up` arm lengths above it
 * (poseKit's `ahead` measures from the body's middle, so a hand sent there bends back in).
 */
export const front = (rig: Rig, side: 'L' | 'R', F: number, reachK: number, up: number): Pt => {
  const s = side === 'L' ? rig.armL : rig.armR;
  return { x: s.x + F * reachK * s.length, y: s.y + up * s.length };
};

/** An arm pose: shoulder angle, total curl and length factor (as the IK solver returns them). */
export interface ArmKey {
  angle: number;
  bend: number;
  scale: number;
}

/** A straight arm at `angle`. */
export const straight = (angle: number): ArmKey => ({ angle, bend: 0, scale: 1 });

/** The arm pose that puts the hand on `target` (poseKit's arc IK). */
export const aim = (rig: Rig, side: 'L' | 'R', target: Pt, F: number, hint: Pt): ArmKey =>
  solve(side === 'L' ? rig.armL : rig.armR, target, hint, F);

/**
 * An arm moved through timed poses, blended in joint space (smoothstep between keys, holds on
 * them). Unlike a moving IK target this never flips the arm's curve or snaps near full reach, and
 * the hand travels on arcs. Angles are blended as given (the solver already picks the swing
 * through the front), so a route that comes back to its first pose ends on the same angle.
 */
export function armRoute(t: number, keys: ReadonlyArray<readonly [number, ArmKey]>): ArmKey {
  const first = keys[0]![1];
  let angle = first.angle;
  let bend = first.bend;
  let scale = first.scale;
  for (let i = 1; i < keys.length; i++) {
    const [ta, a] = keys[i - 1]!;
    const [tb, b] = keys[i]!;
    const u = smooth((t - ta) / (tb - ta));
    angle += (b.angle - a.angle) * u;
    bend += (b.bend - a.bend) * u;
    scale += (b.scale - a.scale) * u;
  }
  return { angle, bend, scale };
}

/** Writes an arm pose into the Pose, blended by `k`; the draw layer is set while k > 0.35. */
export function setArm(p: Pose, side: 'L' | 'R', a: ArmKey, k: number, layer?: number): void {
  if (side === 'L') {
    p.armL = mix(p.armL, a.angle, k);
    p.armLBend = mix(p.armLBend, a.bend, k);
    p.armLScale = mix(p.armLScale, a.scale, k);
    if (layer !== undefined && k > 0.35) p.armLLayer = layer;
  } else {
    p.armR = mix(p.armR, a.angle, k);
    p.armRBend = mix(p.armRBend, a.bend, k);
    p.armRScale = mix(p.armRScale, a.scale, k);
    if (layer !== undefined && k > 0.35) p.armRLayer = layer;
  }
}

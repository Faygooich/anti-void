/**
 * Curve helpers for the sleepy temperaments' emotes and gaits (Соня, Выжатый, Лунатик).
 * All times are seconds; every curve starts and ends at zero speed.
 */
import { mix, smooth } from '../animMath';
import type { Pose } from '../CharacterAnimator';
import { type Pt, type Side, step } from '../poseKit';
import type { Rig } from '../rig';

/**
 * 0 → 1 over [a, b] with one soft overshoot: it arrives past the target at 70 % of the span
 * (a brief rest there) and settles back by `b`. `o` = 1 → 4 %, 1.7 → 9 %, 2.5 → 17 %.
 * Zero speed at both ends, unlike an easeOutBack (which leaves at 3–4× the speed of `seg`).
 */
export const back = (t: number, a: number, b: number, o = 1): number => {
  const over = 0.04 * o ** 1.6;
  const m = a + 0.7 * (b - a);
  return (1 + over) * smooth((t - a) / (m - a)) - over * smooth((t - m) / (b - m));
};

/** Up over [a, b], held, down over [c, d] — a move to a pose and back, eased at every end. */
export const span = (t: number, a: number, b: number, c: number, d: number): number =>
  smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c)));

/** One damped swing after `t0` (a settle after a stop): starts at 0 with zero offset. */
export const settle = (t: number, t0: number, hz = 2.5, decay = 6): number => {
  const u = t - t0;
  if (u <= 0) return 0;
  // sin starts at 0; the (1 - e^{-20u}) ramp keeps the start velocity small.
  return Math.exp(-decay * u) * Math.sin(u * hz * Math.PI * 2) * (1 - Math.exp(-20 * u));
};

/** A smooth periodic 0 → 1 → 0 pulse (raised cosine) of length `len` every `period` seconds. */
export const every = (t: number, period: number, len: number, offset = 0): number => {
  const u = (((t + offset) % period) + period) % period;
  return u >= len ? 0 : 0.5 - 0.5 * Math.cos((2 * Math.PI * u) / len);
};


/** Where a hand hangs at rest (torso space): just below and a touch outside its shoulder. */
export const hang = (rig: Rig, side: Side): Pt => {
  const arm = side === 'L' ? rig.armL : rig.armR;
  return { x: arm.x + (side === 'L' ? -0.06 : 0.06) * arm.length, y: arm.y - 0.97 * arm.length };
};

/** A point between `a` and `b` at `u`, bowed sideways by `bow` (torso units) in the middle — an arc. */
export const arc = (a: Pt, b: Pt, u: number, bowX: number, bowY = 0): Pt => {
  const s = Math.sin(Math.PI * u);
  return { x: a.x + (b.x - a.x) * u + bowX * s, y: a.y + (b.y - a.y) * u + bowY * s };
};

export interface ArmSnap {
  angle: number;
  bend: number;
  scale: number;
  layer: number;
}

/** The arm as the gait left it, before an emote moves it. */
export const snapArm = (p: Pose, side: Side): ArmSnap =>
  side === 'L'
    ? { angle: p.armL, bend: p.armLBend, scale: p.armLScale, layer: p.armLLayer }
    : { angle: p.armR, bend: p.armRBend, scale: p.armRScale, layer: p.armRLayer };

/**
 * Lets an arm go back to `snap` from an IK pose the natural way: the shoulder swings down first
 * (`kAngle`) and the curl unwinds after it (`kBend`), so the hand falls along an arc instead of the
 * straightened arm flicking up. The draw layer returns once the swing is mostly done.
 */
export function releaseArm(p: Pose, side: Side, snap: ArmSnap, kAngle: number, kBend: number): void {
  if (side === 'L') {
    p.armL = mix(p.armL, snap.angle, kAngle);
    p.armLBend = mix(p.armLBend, snap.bend, kBend);
    p.armLScale = mix(p.armLScale, snap.scale, kBend);
    if (kAngle > 0.8) p.armLLayer = snap.layer;
  } else {
    p.armR = mix(p.armR, snap.angle, kAngle);
    p.armRBend = mix(p.armRBend, snap.bend, kBend);
    p.armRScale = mix(p.armRScale, snap.scale, kBend);
    if (kAngle > 0.8) p.armRLayer = snap.layer;
  }
}

/**
 * Keeps the feet out of the floor under a bent torso. The hips turn with the torso, so a bow drops
 * one hip: that leg bends its knee (IK) to keep its foot on its rest spot instead of pushing it into
 * the floor. The other hip rises a little; its leg just hangs (the animator's plantLegs keeps it
 * upright). Call after the emote's final `bodyRot` is set.
 */
export function feetUnderBow(p: Pose, rig: Rig, F: number, k: number): void {
  const c = Math.cos(p.bodyRot);
  const s = Math.sin(p.bodyRot);
  for (const side of ['L', 'R'] as const) {
    const L = side === 'L' ? rig.legL : rig.legR;
    const hx = L.x * c - L.y * s;
    const hy = L.x * s + L.y * c;
    const drop = L.y - hy;
    if (drop <= 0) continue;
    // Fades in with the drop, so there's no seam where the other hip starts to dip.
    const w = Math.min(1, drop / 0.01);
    step(p, rig, side, { x: L.x + (L.x - hx), y: L.y - L.length + drop }, F, k * w);
  }
}

// Re-exported so the emotes' sections can take everything they need from one import.
export { clamp01 } from '../animMath';
export { face, handOnHip, step } from '../poseKit';

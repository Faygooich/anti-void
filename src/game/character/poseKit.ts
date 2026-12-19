import { mix, TAU } from './animMath';
import type { Pose } from './CharacterAnimator';
import { arcPoint, type LimbRig, type Rig } from './rig';

/*
 * Arc IK for arms and legs plus named body targets. Everything is in torso space (the torso
 * joint at the hips, y up); the arm and leg joints rotate inside it. A limb angle of 0 hangs
 * straight down, positive turns counter-clockwise; a bend is the limb's total curl from the
 * joint to the tip. The left limbs sit on the -x side, the right ones on +x.
 */

export type Side = 'L' | 'R';
export interface Pt {
  x: number;
  y: number;
}

/** Draw-order overrides for an arm: behind the torso, or over the head (0 = its own layer). */
export const BEHIND = -1;
export const FRONT = 1;

const ARM = { L: 'armL', R: 'armR' } as const;
const ARM_BEND = { L: 'armLBend', R: 'armRBend' } as const;
const ARM_LAYER = { L: 'armLLayer', R: 'armRLayer' } as const;
const ARM_ELBOW = { L: 'armLElbow', R: 'armRElbow' } as const;
const LEG = { L: 'legL', R: 'legR' } as const;
const LEG_BEND = { L: 'legLBend', R: 'legRBend' } as const;
const ARM_SCALE = { L: 'armLScale', R: 'armRScale' } as const;
const LEG_SCALE = { L: 'legLScale', R: 'legRScale' } as const;

export const sideSign = (side: Side): number => (side === 'L' ? -1 : 1);

interface Solved {
  angle: number;
  bend: number;
  /** Length factor: a hand close to the shoulder foreshortens the arm instead of curling it. */
  scale: number;
}

/** The most a limb curls; closer targets foreshorten it instead (no loops). */
const MAX_CURL = 1.4;
/** The most an arm folds at a full elbow: a real elbow folds far tighter than a hose can curl. */
const MAX_FOLD = 2.5;
/** The shortest a limb gets when foreshortened. */
const MIN_SCALE = 0.4;

/** Inverse of sin(x)/x on [0, 0.92π], by bisection. */
function invSinc(y: number): number {
  let lo = 0;
  let hi = Math.PI * 0.92;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (Math.sin(mid) / mid > y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Rotates (x, y) counter-clockwise by `a`. */
const rot = (x: number, y: number, a: number): Pt => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) });

/**
 * Joint angle and total curl that put the tip of an arc-shaped limb on `target`: the farther
 * away the target, the straighter the limb. `hint` is the side the curve should bulge toward;
 * `F` picks the swing that passes in front of the body.
 */
export function solve(limb: LimbRig, target: Pt, hint: Pt, F: number, elbow = 0): Solved {
  const tx = target.x - limb.x;
  const ty = target.y - limb.y;
  const L = limb.length;
  const theta = Math.atan2(tx, -ty);
  const ratio = Math.hypot(tx, ty) / L;
  if (ratio >= 0.999) return { angle: unwrap(theta, F), bend: 0, scale: 1 };
  if (elbow > 1e-4) return solveElbow(L, theta, ratio, hint, F, Math.min(1, elbow));
  // An arc of total turn b has a chord of L·sin(b/2)/(b/2), pointing b/2 off the joint's angle.
  // Past MAX_CURL the arc keeps its shape and gets shorter, like an arm pointing at the viewer.
  const halfMax = MAX_CURL / 2;
  const sincMax = Math.sin(halfMax) / halfMax;
  const half = ratio > sincMax ? invSinc(ratio) : halfMax;
  const scale = ratio > sincMax ? 1 : Math.max(MIN_SCALE, ratio / sincMax);
  let best: Solved = { angle: 0, bend: 0, scale };
  let score = -Infinity;
  for (const sgn of [1, -1]) {
    const bend = sgn * 2 * half;
    const angle = theta - bend / 2;
    // Where the middle of the limb bulges, relative to the middle of the chord.
    const mid = arcPoint(L, bend, L / 2);
    const tip = arcPoint(L, bend, L);
    const bulge = rot(mid.x - tip.x / 2, mid.y - tip.y / 2, angle);
    const sc = bulge.x * hint.x + bulge.y * hint.y;
    if (sc > score) {
      score = sc;
      best = { angle, bend, scale };
    }
  }
  return { angle: unwrap(best.angle, F), bend: best.bend, scale: best.scale };
}

/**
 * solve() for an arm with an elbow: the fold that leaves the hand `ratio` arm lengths from the
 * shoulder (by bisection: the more it folds, the nearer the hand), the shoulder turned so the hand
 * lies on the target, and of the two ways to fold the one whose elbow points along `hint`.
 */
function solveElbow(L: number, theta: number, ratio: number, hint: Pt, F: number, e: number): Solved {
  const fold = MAX_CURL + (MAX_FOLD - MAX_CURL) * e;
  const chord = (b: number) => {
    const t = arcPoint(L, b, L, e);
    return { r: Math.hypot(t.x, t.y) / L, off: Math.atan2(t.x, -t.y), t };
  };
  const most = chord(fold).r;
  let b = fold;
  let scale = 1;
  if (ratio > most) {
    let lo = 0;
    let hi = fold;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (chord(mid).r > ratio) lo = mid;
      else hi = mid;
    }
    b = (lo + hi) / 2;
  } else scale = Math.max(MIN_SCALE, ratio / most);
  let best: Solved = { angle: 0, bend: 0, scale };
  let score = -Infinity;
  for (const sgn of [1, -1]) {
    const bend = sgn * b;
    const c = chord(bend);
    const angle = theta - c.off;
    const mid = arcPoint(L, bend, L / 2, e);
    const bulge = rot(mid.x - c.t.x / 2, mid.y - c.t.y / 2, angle);
    const sc = bulge.x * hint.x + bulge.y * hint.y;
    if (sc > score) {
      score = sc;
      best = { angle, bend, scale };
    }
  }
  return { angle: unwrap(best.angle, F), bend: best.bend, scale: best.scale };
}

/** Of the equivalent angles, the one reached by swinging through the front (sign of F). */
function unwrap(a: number, F: number): number {
  let x = Math.atan2(Math.sin(a), Math.cos(a));
  if (F > 0 && x < -Math.PI / 2) x += TAU;
  if (F < 0 && x > Math.PI / 2) x -= TAU;
  return x;
}

export interface ReachOpts {
  /** The side the arm's curve bulges toward (like an elbow); default: out and down. */
  hint?: Pt;
  layer?: number;
  /** 0..1: gather the bend into a rounded elbow (see ELBOW_SPAN in rig.ts); 0 = the even arc. */
  elbow?: number;
}

/** Moves a hand to `target` (torso space), blending by `k`. */
export function reach(p: Pose, rig: Rig, side: Side, target: Pt, F: number, k: number, opts: ReachOpts = {}): void {
  const limb = side === 'L' ? rig.armL : rig.armR;
  const s = sideSign(side);
  const elbow = opts.elbow ?? 0;
  const sol = solve(limb, target, opts.hint ?? { x: s * 0.7, y: -1 }, F, elbow);
  p[ARM[side]] = mix(p[ARM[side]], sol.angle, k);
  p[ARM_BEND[side]] = mix(p[ARM_BEND[side]], sol.bend, k);
  p[ARM_SCALE[side]] = mix(p[ARM_SCALE[side]], sol.scale, k);
  p[ARM_ELBOW[side]] = mix(p[ARM_ELBOW[side]], elbow, k);
  if (k > 0.35) p[ARM_LAYER[side]] = opts.layer ?? 0;
}

/** Moves a foot to `target`; the leg bulges forward (a knee) by default. */
export function step(p: Pose, rig: Rig, side: Side, target: Pt, F: number, k: number, hint?: Pt): void {
  const limb = side === 'L' ? rig.legL : rig.legR;
  const sol = solve(limb, target, hint ?? { x: F, y: 0.3 }, F);
  p[LEG[side]] = mix(p[LEG[side]], sol.angle, k);
  p[LEG_BEND[side]] = mix(p[LEG_BEND[side]], sol.bend, k);
  p[LEG_SCALE[side]] = mix(p[LEG_SCALE[side]], sol.scale, k);
}

/** Sets an arm directly: shoulder angle and curl. */
export function armTo(p: Pose, side: Side, angle: number, bend: number, k: number): void {
  p[ARM[side]] = mix(p[ARM[side]], angle, k);
  p[ARM_BEND[side]] = mix(p[ARM_BEND[side]], bend, k);
  p[ARM_SCALE[side]] = mix(p[ARM_SCALE[side]], 1, k);
  p[ARM_ELBOW[side]] = mix(p[ARM_ELBOW[side]], 0, k);
  if (k > 0.5) p[ARM_LAYER[side]] = 0;
}

// ─── Named targets ──────────────────────────────────────────────────────────────────────────

/** A point on the face: `dy` from the head centre in head heights (mouth ≈ -0.2, brow ≈ 0.12). */
export const face = (rig: Rig, F: number, dy = -0.15, dx = 0): Pt => ({
  x: rig.head.x + (F * 0.1 + dx) * rig.head.w,
  y: rig.head.y + dy * rig.head.h,
});
/** The side of the head (temple, ear). */
export const temple = (rig: Rig, side: Side, dy = 0.05): Pt => ({ x: rig.head.x + sideSign(side) * 0.42 * rig.head.w, y: rig.head.y + dy * rig.head.h });
export const headTop = (rig: Rig): Pt => ({ x: rig.head.x, y: rig.head.y + 0.5 * rig.head.h });
/** Behind the head, for scratching the back of it. */
export const backOfHead = (rig: Rig, F: number): Pt => ({ x: rig.head.x - F * 0.38 * rig.head.w, y: rig.head.y + 0.1 * rig.head.h });
export const hip = (rig: Rig, side: Side): Pt => ({
  x: side === 'L' ? rig.torso.left * 0.95 : rig.torso.right * 0.95,
  y: rig.torso.bottom + 0.38 * (rig.torso.top - rig.torso.bottom),
});
export const chest = (rig: Rig, F: number): Pt => ({ x: F * 0.08 * (rig.torso.right - rig.torso.left), y: rig.torso.bottom + 0.62 * (rig.torso.top - rig.torso.bottom) });
/** The small of the back — hands clasped behind. */
export const smallOfBack = (rig: Rig, F: number): Pt => ({ x: -F * 0.05 * (rig.torso.right - rig.torso.left), y: rig.torso.bottom + 0.3 * (rig.torso.top - rig.torso.bottom) });
/** A point in front of the body at `reach` arm lengths from the shoulder line, `up` arm lengths above it. */
export const ahead = (rig: Rig, F: number, reachK: number, up: number): Pt => {
  const len = rig.armR.length;
  return { x: F * reachK * len, y: rig.armR.y + up * len };
};

// ─── Common gestures ────────────────────────────────────────────────────────────────────────

/** Hand to the face (drawn over the head), the arm curving down and out. */
export function handToFace(p: Pose, rig: Rig, side: Side, F: number, k: number, dy = -0.15, dx = 0): void {
  reach(p, rig, side, face(rig, F, dy, dx), F, k, { hint: { x: sideSign(side) * 0.5 + F * 0.4, y: -1 }, layer: FRONT });
}

/** Fingertips to the temple (or ear), the arm curving out. */
export function handToTemple(p: Pose, rig: Rig, side: Side, F: number, k: number, dy = 0.05): void {
  reach(p, rig, side, temple(rig, side, dy), F, k, { hint: { x: sideSign(side), y: -0.3 }, layer: FRONT });
}

/** Hand on the hip, the arm curving out to the side. */
export function handOnHip(p: Pose, rig: Rig, side: Side, F: number, k: number): void {
  reach(p, rig, side, hip(rig, side), F, k, { hint: { x: sideSign(side), y: 0.2 } });
}

/** Hands clasped behind the back, hidden behind the torso. */
export function behindBack(p: Pose, rig: Rig, F: number, k: number, which: 'both' | Side = 'both'): void {
  const target = smallOfBack(rig, F);
  for (const side of ['L', 'R'] as const) {
    if (which !== 'both' && which !== side) continue;
    reach(p, rig, side, target, F, k, { hint: { x: sideSign(side), y: -0.4 }, layer: BEHIND });
  }
}

/** Hand flat on the chest. */
export function handOnChest(p: Pose, rig: Rig, side: Side, F: number, k: number): void {
  reach(p, rig, side, chest(rig, F), F, k, { hint: { x: sideSign(side), y: -1 }, layer: FRONT });
}

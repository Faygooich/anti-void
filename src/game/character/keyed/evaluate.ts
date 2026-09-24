import { clamp01, mix, smooth, TAU } from '../animMath';
import type { EmoteDef, MotionStyle, Pose } from '../CharacterAnimator';
import { backOfHead, chest, face, headTop, hip, smallOfBack, solve, temple, type Pt } from '../poseKit';
import type { LimbRig, Rig } from '../rig';
import {
  FACING_CHANNELS,
  STEPPED_CHANNELS,
  type Anchor,
  type ClipTracks,
  type Curve,
  type EmoteClip,
  type LimbChannel,
  type LimbKey,
  type LimbTarget,
  type ScalarChannel,
  type StyleClip,
} from './clip';

// ─── Sampling ─────────────────────────────────────────────────────────────────────────────────

export function ease(c: Curve | undefined, u: number): number {
  switch (c) {
    case 'linear':
      return u;
    case 'step':
      return 0;
    case 'easeIn':
      return u * u;
    case 'easeOut':
      return 1 - (1 - u) * (1 - u);
    default:
      return smooth(u);
  }
}

/**
 * The two keys around `t` and how far between them (eased by the first key's curve). With a
 * `period` the keys wrap around: after the last key comes the first one again.
 */
export function locate<K extends { t: number; c?: Curve }>(keys: readonly K[], t: number, period: number | null): { a: K; b: K; u: number } | null {
  const n = keys.length;
  const first = keys[0];
  const last = keys[n - 1];
  if (!first || !last) return null;
  if (n === 1) return { a: first, b: first, u: 0 };
  if (period) {
    t = ((t % period) + period) % period;
    if (t < first.t || t >= last.t) {
      const span = first.t + period - last.t;
      const d = t >= last.t ? t - last.t : t + period - last.t;
      return { a: last, b: first, u: ease(last.c, span > 0 ? clamp01(d / span) : 0) };
    }
  } else {
    if (t <= first.t) return { a: first, b: first, u: 0 };
    if (t >= last.t) return { a: last, b: last, u: 0 };
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid]!.t <= t) lo = mid;
    else hi = mid;
  }
  const a = keys[lo]!;
  const b = keys[hi]!;
  const span = b.t - a.t;
  return { a, b, u: ease(a.c, span > 0 ? clamp01((t - a.t) / span) : 0) };
}

// ─── Anchors and limbs ────────────────────────────────────────────────────────────────────────

/** Where an anchor is, torso space, and the size its offsets are measured in. */
export function anchorPoint(rig: Rig, anchor: Anchor, F: number): { p: Pt; unit: number } {
  const torsoH = rig.torso.top - rig.torso.bottom;
  switch (anchor) {
    case 'face':
      return { p: face(rig, F), unit: rig.head.h };
    case 'templeL':
      return { p: temple(rig, 'L'), unit: rig.head.h };
    case 'templeR':
      return { p: temple(rig, 'R'), unit: rig.head.h };
    case 'headTop':
      return { p: headTop(rig), unit: rig.head.h };
    case 'backOfHead':
      return { p: backOfHead(rig, F), unit: rig.head.h };
    case 'chest':
      return { p: chest(rig, F), unit: torsoH };
    case 'hipL':
      return { p: hip(rig, 'L'), unit: torsoH };
    case 'hipR':
      return { p: hip(rig, 'R'), unit: torsoH };
    case 'smallOfBack':
      return { p: smallOfBack(rig, F), unit: torsoH };
    case 'floorL':
      return { p: { x: rig.legL.x, y: rig.legL.y - rig.legL.length }, unit: rig.legL.length };
    case 'floorR':
      return { p: { x: rig.legR.x, y: rig.legR.y - rig.legR.length }, unit: rig.legR.length };
  }
}

/** A target's point in torso space. */
export function targetPoint(rig: Rig, target: LimbTarget, F: number): Pt {
  const { p, unit } = anchorPoint(rig, target.anchor, F);
  return { x: p.x + F * target.dx * unit, y: p.y + target.dy * unit };
}

/** Target offsets that put a hand or foot at `point` (torso space) relative to `anchor`. */
export function targetFor(rig: Rig, anchor: Anchor, point: Pt, F: number): { dx: number; dy: number } {
  const { p, unit } = anchorPoint(rig, anchor, F);
  return { dx: (F * (point.x - p.x)) / unit, dy: (point.y - p.y) / unit };
}

export const limbRig = (rig: Rig, limb: LimbChannel): LimbRig => rig[limb];
const isArm = (limb: LimbChannel) => limb === 'armL' || limb === 'armR';
const side = (limb: LimbChannel) => (limb === 'armL' || limb === 'legL' ? -1 : 1);

/** The side a limb bulges toward by default — the same hints as poseKit's reach() and step(). */
export function limbHint(limb: LimbChannel, F: number, flip = false): Pt {
  const h = isArm(limb) ? { x: side(limb) * 0.7, y: -1 } : { x: F, y: 0.3 };
  return flip ? { x: -h.x, y: -h.y } : h;
}

export interface LimbValue {
  angle: number;
  bend: number;
  scale: number;
}

/**
 * A limb key as actual joint values for this rig and facing. `lean` is how far the animator will
 * straighten the legs against the torso's tilt afterwards (bodyRot × plantLegs): a foot aimed at a
 * target is turned by it in advance, so it still lands there.
 */
export function solveLimbKey(key: LimbKey, limb: LimbChannel, rig: Rig, F: number, lean = 0): LimbValue {
  if (key.target) {
    const s = solve(limbRig(rig, limb), targetPoint(rig, key.target, F), limbHint(limb, F, key.target.flip), F);
    return { angle: s.angle + (isArm(limb) ? 0 : lean), bend: s.bend, scale: s.scale };
  }
  return { angle: key.angle * F, bend: key.bend * F, scale: key.scale ?? 1 };
}

export function sampleLimb(keys: readonly LimbKey[], limb: LimbChannel, t: number, period: number | null, rig: Rig, F: number, lean = 0): LimbValue | null {
  const at = locate(keys, t, period);
  if (!at) return null;
  const { a, b, u } = at;
  if (u === 0 || a === b) return solveLimbKey(a, limb, rig, F, lean);
  // Two targets on the same anchor move the hand along a line; anything else blends the angles.
  if (a.target && b.target && a.target.anchor === b.target.anchor && !!a.target.flip === !!b.target.flip) {
    const mid: LimbTarget = { ...a.target, dx: mix(a.target.dx, b.target.dx, u), dy: mix(a.target.dy, b.target.dy, u) };
    return solveLimbKey({ ...a, target: mid }, limb, rig, F, lean);
  }
  const va = solveLimbKey(a, limb, rig, F, lean);
  const vb = solveLimbKey(b, limb, rig, F, lean);
  return { angle: mix(va.angle, vb.angle, u), bend: mix(va.bend, vb.bend, u), scale: mix(va.scale, vb.scale, u) };
}

export function sampleScalar(keys: readonly { t: number; v: number; c?: Curve }[], channel: ScalarChannel, t: number, period: number | null): number | null {
  const at = locate(keys, t, period);
  if (!at) return null;
  if (STEPPED_CHANNELS.includes(channel)) return at.a.v;
  return mix(at.a.v, at.b.v, at.u);
}

const LIMB_POSE = {
  armL: { angle: 'armL', bend: 'armLBend', scale: 'armLScale' },
  armR: { angle: 'armR', bend: 'armRBend', scale: 'armRScale' },
  legL: { angle: 'legL', bend: 'legLBend', scale: 'legLScale' },
  legR: { angle: 'legR', bend: 'legRBend', scale: 'legRScale' },
} as const satisfies Record<LimbChannel, Record<'angle' | 'bend' | 'scale', keyof Pose>>;

/**
 * Applies a clip's tracks at time `t` with weight `k`: `set` tracks blend their channel toward
 * the keyed value, `add` tracks add to it.
 */
export function applyTracks(p: Pose, tracks: ClipTracks, t: number, period: number | null, k: number, F: number, rig: Rig): void {
  if (k <= 0) return;
  const q = p as unknown as Record<keyof Pose, number>;
  for (const [channel, track] of Object.entries(tracks.scalars) as [ScalarChannel, NonNullable<ClipTracks['scalars'][ScalarChannel]>][]) {
    let v = sampleScalar(track.keys, channel, t, period);
    if (v === null) continue;
    if (FACING_CHANNELS.includes(channel)) v *= F;
    if (STEPPED_CHANNELS.includes(channel)) {
      if (track.mode === 'set' ? k > 0.35 : true) q[channel] = track.mode === 'set' ? v : q[channel] + v;
    } else q[channel] = track.mode === 'set' ? mix(q[channel], v, k) : q[channel] + v * k;
  }
  for (const [limb, track] of Object.entries(tracks.limbs) as [LimbChannel, NonNullable<ClipTracks['limbs'][LimbChannel]>][]) {
    if (track.mode === 'add') {
      const at = locate(track.keys, t, period);
      if (!at) continue;
      const f = LIMB_POSE[limb];
      q[f.angle] += F * mix(at.a.angle, at.b.angle, at.u) * k;
      q[f.bend] += F * mix(at.a.bend, at.b.bend, at.u) * k;
      continue;
    }
    // Scalars went first, so the torso's tilt for this frame is known here.
    const v = sampleLimb(track.keys, limb, t, period, rig, F, p.bodyRot * p.plantLegs);
    if (!v) continue;
    const f = LIMB_POSE[limb];
    q[f.angle] = mix(q[f.angle], v.angle, k);
    q[f.bend] = mix(q[f.bend], v.bend, k);
    q[f.scale] = mix(q[f.scale], v.scale, k);
  }
}

// ─── Clips as the animator's emotes and motion styles ─────────────────────────────────────────

export function keyedEmote(clip: EmoteClip): EmoteDef {
  const S = clip.seconds;
  return {
    seconds: S,
    loop: clip.loop,
    still: clip.still,
    sine: clip.sine,
    ease: clip.ease,
    apply(p, e) {
      const t = clip.loop ? e.t % S : Math.min(e.t, S);
      applyTracks(p, clip.tracks, t, clip.loop ? S : null, e.k, e.F, e.rig);
      for (const ev of clip.events) {
        // A loop fires its events every time round.
        const n = clip.loop ? Math.floor((e.t - ev.t) / S) : 0;
        if (n >= 0 && e.at(n * S + ev.t)) e.fx(ev.fx);
      }
    },
  };
}

const still = (wb: number) => 1 - clamp01(wb);
const walking = (wb: number, run: number) => clamp01(wb) * (1 - run);
const running = (wb: number, run: number) => clamp01(wb) * run;

/** Where in its two-step cycle a gait is, 0..1. */
export const gaitPhase = (phase: number): number => (((phase / TAU) % 1) + 1) % 1;

export function keyedStyle(clip: StyleClip, base: MotionStyle | null): MotionStyle {
  return {
    walkStep: clip.walkStep ?? base?.walkStep,
    runStep: clip.runStep ?? base?.runStep,
    apply(p, m) {
      base?.apply(p, m);
      applyTracks(p, clip.idle.tracks, m.t, clip.idle.seconds, still(m.wb), m.F, m.rig);
      const u = gaitPhase(m.phase);
      applyTracks(p, clip.walk.tracks, u, 1, walking(m.wb, m.run), m.F, m.rig);
      applyTracks(p, clip.run.tracks, u, 1, running(m.wb, m.run), m.F, m.rig);
    },
  };
}

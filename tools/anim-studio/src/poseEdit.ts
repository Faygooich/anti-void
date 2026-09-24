import type { Pose } from '../../../src/game/character/CharacterAnimator';
import { FACING_CHANNELS, type ClipTracks, type LimbChannel, type LimbKey, type LimbTarget, type ScalarChannel } from '../../../src/game/character/keyed/clip';
import { sampleScalar, type LimbValue } from '../../../src/game/character/keyed/evaluate';
import { locate } from '../../../src/game/character/keyed/evaluate';
import { mix } from '../../../src/game/character/animMath';
import type { Pt } from '../../../src/game/character/poseKit';
import { arcPoint, type Rig } from '../../../src/game/character/rig';
import { keyAt, upsertLimb, upsertScalar } from './clipEdit';

/*
 * From what you see to what a key stores. The stage shows the pose with the clip applied at full
 * strength, so moving a channel by some amount on screen moves its key by the same amount (in the
 * "facing +x" space of clip.ts). A channel without a track gets a `set` track.
 */

const LIMB_FIELDS = {
  armL: ['armL', 'armLBend', 'armLScale'],
  armR: ['armR', 'armRBend', 'armRScale'],
  legL: ['legL', 'legLBend', 'legLScale'],
  legR: ['legR', 'legRBend', 'legRScale'],
} as const satisfies Record<LimbChannel, readonly [keyof Pose, keyof Pose, keyof Pose]>;

const isLeg = (l: LimbChannel) => l === 'legL' || l === 'legR';

/**
 * A limb as the animator left it before the legs are straightened against the torso's tilt
 * (the renderer shows `leg - bodyRot * plantLegs`; clips key the value before that).
 */
export function limbValue(pose: Pose, limb: LimbChannel): LimbValue {
  const [a, b, s] = LIMB_FIELDS[limb];
  const lean = isLeg(limb) ? pose.bodyRot * pose.plantLegs : 0;
  return { angle: (pose[a] as number) + lean, bend: pose[b] as number, scale: pose[s] as number };
}

/** The same limb as the renderer draws it (legs straightened against the torso's tilt). */
export function shownLimb(pose: Pose, limb: LimbChannel): LimbValue {
  const [a, b, s] = LIMB_FIELDS[limb];
  return { angle: pose[a] as number, bend: pose[b] as number, scale: pose[s] as number };
}

/** Where a limb's hand or foot is, torso space, for joint values as drawn. */
export function limbTip(rig: Rig, limb: LimbChannel, v: LimbValue): Pt {
  const r = rig[limb];
  const tip = arcPoint(r.length, v.bend, r.length);
  const c = Math.cos(v.angle);
  const s = Math.sin(v.angle);
  const x = tip.x * v.scale;
  const y = tip.y * v.scale;
  return { x: r.x + x * c - y * s, y: r.y + x * s + y * c };
}

/** Keys a scalar channel so it shows `next` instead of `shown`. */
export function keyScalar(tracks: ClipTracks, ch: ScalarChannel, t: number, period: number | null, shown: number, next: number, F: number): ClipTracks {
  const f = FACING_CHANNELS.includes(ch) ? F : 1;
  const track = tracks.scalars[ch];
  if (!track) return upsertScalar(tracks, ch, t, round(next * f));
  const cur = sampleScalar(track.keys, ch, t, period) ?? 0;
  return upsertScalar(tracks, ch, t, round(cur + (next - shown) * f));
}

/**
 * Keys a limb so it takes joint values `next` (before the legs' straightening) instead of
 * `shown`. A `set` track may also aim at a target on the body.
 */
export function keyLimb(
  tracks: ClipTracks,
  limb: LimbChannel,
  t: number,
  period: number | null,
  shown: LimbValue,
  next: LimbValue,
  F: number,
  target?: LimbTarget | null,
): ClipTracks {
  const track = tracks.limbs[limb];
  const old = keyAt(tracks, limb, t) as LimbKey | undefined;
  if (track?.mode === 'add') {
    const at = locate(track.keys, t, period);
    const cur = at ? { angle: mix(at.a.angle, at.b.angle, at.u), bend: mix(at.a.bend, at.b.bend, at.u) } : { angle: 0, bend: 0 };
    return upsertLimb(tracks, limb, {
      t,
      c: old?.c,
      angle: round(cur.angle + (next.angle - shown.angle) * F),
      bend: round(cur.bend + (next.bend - shown.bend) * F),
    });
  }
  const key: LimbKey = { t, c: old?.c, angle: round(next.angle * F), bend: round(next.bend * F) };
  if (Math.abs(next.scale - 1) > 1e-3) key.scale = round(next.scale);
  if (target) key.target = { ...target, dx: round(target.dx), dy: round(target.dy) };
  return upsertLimb(tracks, limb, key);
}

const round = (v: number) => Number(v.toFixed(4));

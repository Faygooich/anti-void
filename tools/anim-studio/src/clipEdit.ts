import {
  emptyTracks,
  LIMB_CHANNELS,
  SCALAR_CHANNELS,
  type Anchor,
  type ClipTracks,
  type Curve,
  type EmoteClip,
  type LimbChannel,
  type LimbKey,
  type ScalarChannel,
  type ScalarKey,
  type StyleClip,
  type Track,
} from '../../../src/game/character/keyed/clip';
import { locate, sampleScalar, solveLimbKey } from '../../../src/game/character/keyed/evaluate';
import { mix } from '../../../src/game/character/animMath';
import type { Rig } from '../../../src/game/character/rig';
import type { Doc } from './doc';

/*
 * Pure edits of clips and their tracks. Values are in the stored space of clip.ts: rotations
 * "facing +x" (the stage multiplies by F).
 */

export type Channel = ScalarChannel | LimbChannel;
export type GaitPartId = 'idle' | 'walk' | 'run';
export type EditTarget = { kind: 'emote'; id: string } | { kind: 'style'; id: string; part: GaitPartId };

export const isLimb = (c: string): c is LimbChannel => (LIMB_CHANNELS as readonly string[]).includes(c);
export const ALL_CHANNELS: readonly Channel[] = [...LIMB_CHANNELS, ...SCALAR_CHANNELS];

export interface StoredLimb {
  angle: number;
  bend: number;
  scale?: number;
  target?: LimbKey['target'];
}

/** A whole pose, as keys would store it (copy/paste, mirror, the pose library). */
export interface StoredPose {
  scalars: Partial<Record<ScalarChannel, number>>;
  limbs: Partial<Record<LimbChannel, StoredLimb>>;
}

// ─── Clips in the document ────────────────────────────────────────────────────────────────────

export function findEmote(doc: Doc, id: string): EmoteClip | undefined {
  return doc.emotes.find((c) => c.id === id);
}

export function findStyle(doc: Doc, id: string): StyleClip | undefined {
  return doc.styles.find((c) => c.id === id);
}

export function targetTracks(doc: Doc, target: EditTarget): ClipTracks | null {
  if (target.kind === 'emote') return findEmote(doc, target.id)?.tracks ?? null;
  return findStyle(doc, target.id)?.[target.part].tracks ?? null;
}

export function updateTracks(doc: Doc, target: EditTarget, fn: (t: ClipTracks) => ClipTracks): Doc {
  if (target.kind === 'emote') return { ...doc, emotes: doc.emotes.map((c) => (c.id === target.id ? { ...c, tracks: fn(c.tracks) } : c)) };
  return {
    ...doc,
    styles: doc.styles.map((c) => (c.id === target.id ? { ...c, [target.part]: { ...c[target.part], tracks: fn(c[target.part].tracks) } } : c)),
  };
}

/** Length of the timeline: seconds, or 1 for a gait's two-step cycle. */
export function clipDuration(doc: Doc, target: EditTarget): number {
  if (target.kind === 'emote') return findEmote(doc, target.id)?.seconds ?? 1;
  if (target.part === 'idle') return findStyle(doc, target.id)?.idle.seconds ?? 1;
  return 1;
}

/** Loops wrap their keys around (the last key eases into the first one). */
export function clipPeriod(doc: Doc, target: EditTarget): number | null {
  if (target.kind === 'emote') return findEmote(doc, target.id)?.loop ? clipDuration(doc, target) : null;
  return clipDuration(doc, target);
}

/** Keys snap to 1/30 s, or to 1/32 of a gait cycle. */
export const snapStep = (target: EditTarget): number => (target.kind === 'style' && target.part !== 'idle' ? 1 / 32 : 1 / 30);
export const snapTime = (t: number, step: number): number => Number((Math.round(t / step) * step).toFixed(4));

// ─── Keys ────────────────────────────────────────────────────────────────────────────────────

type AnyKey = ScalarKey | LimbKey;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

function trackOf(tracks: ClipTracks, ch: Channel): Track<AnyKey> | undefined {
  return (isLimb(ch) ? tracks.limbs[ch] : tracks.scalars[ch]) as Track<AnyKey> | undefined;
}

function withTrack(tracks: ClipTracks, ch: Channel, track: Track<AnyKey> | undefined): ClipTracks {
  if (isLimb(ch)) {
    const limbs = { ...tracks.limbs };
    if (track) limbs[ch] = track as Track<LimbKey>;
    else delete limbs[ch];
    return { ...tracks, limbs };
  }
  const scalars = { ...tracks.scalars };
  if (track) scalars[ch] = track as Track<ScalarKey>;
  else delete scalars[ch];
  return { ...tracks, scalars };
}

export function getTrack(tracks: ClipTracks, ch: Channel): Track<AnyKey> | undefined {
  return trackOf(tracks, ch);
}

export function channelsWithTracks(tracks: ClipTracks): Channel[] {
  return ALL_CHANNELS.filter((c) => trackOf(tracks, c));
}

/** Puts a key at its time (replacing one already there, whose curve it keeps). */
function upsert<K extends AnyKey>(keys: readonly K[], key: K): K[] {
  const i = keys.findIndex((k) => near(k.t, key.t));
  if (i >= 0) return keys.map((k, j) => (j === i ? { ...key, c: key.c ?? k.c } : k));
  return [...keys, key].sort((a, b) => a.t - b.t);
}

export function upsertScalar(tracks: ClipTracks, ch: ScalarChannel, t: number, v: number): ClipTracks {
  const track = tracks.scalars[ch] ?? { mode: 'set' as const, keys: [] };
  return withTrack(tracks, ch, { ...track, keys: upsert(track.keys, { t, v }) });
}

export function upsertLimb(tracks: ClipTracks, ch: LimbChannel, key: LimbKey): ClipTracks {
  const track = tracks.limbs[ch] ?? { mode: 'set' as const, keys: [] };
  return withTrack(tracks, ch, { ...track, keys: upsert(track.keys, key) });
}

export function keyAt(tracks: ClipTracks, ch: Channel, t: number): AnyKey | undefined {
  return trackOf(tracks, ch)?.keys.find((k) => near(k.t, t));
}

export interface KeyRef {
  ch: Channel;
  t: number;
}

export const sameRef = (a: KeyRef, b: KeyRef): boolean => a.ch === b.ch && near(a.t, b.t);

export function removeKeys(tracks: ClipTracks, refs: readonly KeyRef[]): ClipTracks {
  let out = tracks;
  for (const ch of new Set(refs.map((r) => r.ch))) {
    const track = trackOf(out, ch);
    if (!track) continue;
    const keys = track.keys.filter((k) => !refs.some((r) => r.ch === ch && near(r.t, k.t)));
    out = withTrack(out, ch, keys.length ? { ...track, keys } : undefined);
  }
  return out;
}

/** Moves keys by `dt` (kept inside the clip); a key landing on another one replaces it. */
export function moveKeys(tracks: ClipTracks, refs: readonly KeyRef[], dt: number, duration: number): { tracks: ClipTracks; refs: KeyRef[] } {
  const lo = Math.min(...refs.map((r) => r.t));
  const hi = Math.max(...refs.map((r) => r.t));
  const d = Math.max(-lo, Math.min(duration - hi, dt));
  let out = tracks;
  const moved: KeyRef[] = [];
  for (const ch of new Set(refs.map((r) => r.ch))) {
    const track = trackOf(out, ch);
    if (!track) continue;
    const picked = track.keys.filter((k) => refs.some((r) => r.ch === ch && near(r.t, k.t)));
    let keys = track.keys.filter((k) => !picked.includes(k));
    for (const k of picked) {
      const t = Number((k.t + d).toFixed(4));
      keys = upsert(keys, { ...k, t });
      moved.push({ ch, t });
    }
    out = withTrack(out, ch, { ...track, keys });
  }
  return { tracks: out, refs: moved };
}

export function setCurve(tracks: ClipTracks, refs: readonly KeyRef[], c: Curve): ClipTracks {
  let out = tracks;
  for (const ch of new Set(refs.map((r) => r.ch))) {
    const track = trackOf(out, ch);
    if (!track) continue;
    const keys = track.keys.map((k) => (refs.some((r) => r.ch === ch && near(r.t, k.t)) ? { ...k, c: c === 'smooth' ? undefined : c } : k));
    out = withTrack(out, ch, { ...track, keys });
  }
  return out;
}

export function setMode(tracks: ClipTracks, ch: Channel, mode: 'set' | 'add'): ClipTracks {
  const track = trackOf(tracks, ch);
  if (!track) return tracks;
  // An added limb can't aim at a target: its keys keep only their angles.
  const keys = mode === 'add' && isLimb(ch) ? (track.keys as LimbKey[]).map(({ target: _t, ...k }) => k) : track.keys;
  return withTrack(tracks, ch, { mode, keys });
}

export function removeTrack(tracks: ClipTracks, ch: Channel): ClipTracks {
  return withTrack(tracks, ch, undefined);
}

/** Every time at least one channel has a key: the "pose keys" row of the timeline. */
export function keyTimes(tracks: ClipTracks): number[] {
  const times: number[] = [];
  for (const ch of ALL_CHANNELS) for (const k of trackOf(tracks, ch)?.keys ?? []) if (!times.some((t) => near(t, k.t))) times.push(k.t);
  return times.sort((a, b) => a - b);
}

export function refsAt(tracks: ClipTracks, t: number): KeyRef[] {
  return ALL_CHANNELS.filter((ch) => trackOf(tracks, ch)?.keys.some((k) => near(k.t, t))).map((ch) => ({ ch, t }));
}

// ─── Poses ───────────────────────────────────────────────────────────────────────────────────

/** A track's value at `t`, stored space (a limb between keys becomes plain angles). */
export function sampleStored(tracks: ClipTracks, ch: Channel, t: number, period: number | null, rig: Rig, F: number): number | StoredLimb | null {
  if (!isLimb(ch)) {
    const track = tracks.scalars[ch];
    return track ? sampleScalar(track.keys, ch, t, period) : null;
  }
  const track = tracks.limbs[ch];
  if (!track) return null;
  const at = locate(track.keys, t, period);
  if (!at) return null;
  const { a, b, u } = at;
  const strip = ({ t: _t, c: _c, ...k }: LimbKey): StoredLimb => k;
  if (u === 0 || a === b) return strip(a);
  if (track.mode === 'add') return { angle: mix(a.angle, b.angle, u), bend: mix(a.bend, b.bend, u) };
  const va = solveLimbKey(a, ch, rig, F);
  const vb = solveLimbKey(b, ch, rig, F);
  return { angle: mix(va.angle, vb.angle, u) * F, bend: mix(va.bend, vb.bend, u) * F, scale: mix(va.scale, vb.scale, u) };
}

export function capturePose(tracks: ClipTracks, t: number, period: number | null, rig: Rig, F: number): StoredPose {
  const pose: StoredPose = { scalars: {}, limbs: {} };
  for (const ch of channelsWithTracks(tracks)) {
    const v = sampleStored(tracks, ch, t, period, rig, F);
    if (v === null) continue;
    if (isLimb(ch)) pose.limbs[ch] = v as StoredLimb;
    else pose.scalars[ch] = v as number;
  }
  return pose;
}

/** Keys a whole pose at `t`. */
export function pastePose(tracks: ClipTracks, pose: StoredPose, t: number): ClipTracks {
  let out = tracks;
  for (const [ch, v] of Object.entries(pose.scalars) as [ScalarChannel, number][]) out = upsertScalar(out, ch, t, v);
  for (const [ch, v] of Object.entries(pose.limbs) as [LimbChannel, StoredLimb][]) out = upsertLimb(out, ch, { t, ...v });
  return out;
}

const SWAP_ANCHOR: Partial<Record<Anchor, Anchor>> = { templeL: 'templeR', templeR: 'templeL', hipL: 'hipR', hipR: 'hipL', floorL: 'floorR', floorR: 'floorL' };

/** The same pose done with the other arm and leg. */
export function mirrorPose(pose: StoredPose): StoredPose {
  const limb = (v: StoredLimb | undefined): StoredLimb | undefined =>
    v && (v.target ? { ...v, target: { ...v.target, anchor: SWAP_ANCHOR[v.target.anchor] ?? v.target.anchor } } : v);
  const s = pose.scalars;
  const out: StoredPose = { scalars: { ...s }, limbs: {} };
  const swap = (a: ScalarChannel, b: ScalarChannel, negate: boolean) => {
    const va = s[a];
    const vb = s[b];
    delete out.scalars[a];
    delete out.scalars[b];
    if (vb !== undefined) out.scalars[a] = negate ? -vb : vb;
    if (va !== undefined) out.scalars[b] = negate ? -va : va;
  };
  swap('armLLayer', 'armRLayer', false);
  swap('legLTurn', 'legRTurn', true);
  swap('legLX', 'legRX', true);
  const pairs: [LimbChannel, LimbChannel][] = [
    ['armL', 'armR'],
    ['legL', 'legR'],
  ];
  for (const [a, b] of pairs) {
    const va = limb(pose.limbs[b]);
    const vb = limb(pose.limbs[a]);
    if (va) out.limbs[a] = va;
    if (vb) out.limbs[b] = vb;
  }
  return out;
}

// ─── New clips ───────────────────────────────────────────────────────────────────────────────

export function newEmote(id: string, name: string): EmoteClip {
  return { id, name: { ru: name, en: name }, seconds: 2, ease: 0.3, tracks: emptyTracks(), events: [] };
}

export function newStyle(id: string, name: string, base: string | null): StyleClip {
  return {
    id,
    name: { ru: name, en: name },
    base,
    idle: { seconds: 3, tracks: emptyTracks() },
    walk: { tracks: emptyTracks() },
    run: { tracks: emptyTracks() },
  };
}

/** A free id like `base2` among `taken`. */
export function freeId(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base}${i}`)) return `${base}${i}`;
}

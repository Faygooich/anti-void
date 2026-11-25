import { CharacterAnimator, type CharacterFxEvent, type Pose } from '../../../src/game/character/CharacterAnimator';
import { EMOTES } from '../../../src/game/character/emotes';
import {
  emptyTracks,
  LIMB_CHANNELS,
  SCALAR_CHANNELS,
  STEPPED_CHANNELS,
  type ClipEvent,
  type EmoteClip,
  type LimbChannel,
  type ScalarChannel,
} from '../../../src/game/character/keyed/clip';
import { DEFAULT_RIG } from '../../../src/game/character/rig';
import { BUILTIN_PROFILES } from '../../../src/model/profiles';
import type { CodeEmoteId } from '../../../src/types/character';

/*
 * "Baking" turns a code emote into keys: it plays the emote frame by frame at full strength and
 * keeps just enough moments to redraw every channel within a small tolerance — the same moments
 * for all channels, so the result reads as a row of whole poses on the timeline. Each channel is tried
 * on two different starting poses: if the emote ends up at the same value either way it *sets*
 * that channel, if it moves by the same amount either way it *adds* to it (and the bake stores
 * the difference). Channels the code only partly blends take whichever of the two misses less.
 */

const FPS = 60;
/** Largest allowed miss between the code and the baked keys, radians or metres. */
const TOLERANCE = 0.01;
const LIMB_FIELDS: Record<LimbChannel, [keyof Pose, keyof Pose, keyof Pose]> = {
  armL: ['armL', 'armLBend', 'armLScale'],
  armR: ['armR', 'armRBend', 'armRScale'],
  legL: ['legL', 'legLBend', 'legLScale'],
  legR: ['legR', 'legRBend', 'legRScale'],
};

/** Ramer–Douglas–Peucker over several series at once: the sample indices worth keeping. */
function simplify(ts: readonly number[], series: readonly (readonly number[])[], tol: number): number[] {
  const keep = new Set([0, ts.length - 1]);
  const walk = (a: number, b: number) => {
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const u = (ts[i]! - ts[a]!) / (ts[b]! - ts[a]!);
      for (const s of series) {
        const miss = Math.abs(s[i]! - (s[a]! + (s[b]! - s[a]!) * u));
        if (miss > worst) {
          worst = miss;
          at = i;
        }
      }
    }
    if (worst > tol) {
      keep.add(at);
      walk(a, at);
      walk(at, b);
    }
  };
  if (ts.length > 2) walk(0, ts.length - 1);
  return [...keep].sort((x, y) => x - y);
}

export function bakeEmote(id: CodeEmoteId, name: { ru: string; en: string }): EmoteClip {
  const def = EMOTES[id];
  // A calm stance at a fixed idle moment, so a bake always comes out the same.
  const animator = new CharacterAnimator({ ...BUILTIN_PROFILES[0]!, idleEmoteChance: 0 });
  animator.setPin({ idleT: 0 });
  const standing = animator.step(1 / 30, {
    speed: 0,
    walkSpeed: 3,
    motion: 'idle',
    grounded: true,
    facing: 1,
  });
  const q = (p: Pose) => p as unknown as Record<keyof Pose, number>;
  const A = { ...standing };
  // A second start, every channel pushed away, to tell "sets" from "adds".
  const B = { ...standing };
  for (const k of Object.keys(B) as (keyof Pose)[]) if (typeof B[k] === 'number' && !k.endsWith('Layer')) q(B)[k] = q(A)[k] + 0.37;

  const S = def.seconds;
  const n = Math.max(2, Math.round(S * FPS));
  const ts = Array.from({ length: def.loop ? n : n + 1 }, (_, i) => Number(((i * S) / n).toFixed(4)));
  const events: ClipEvent[] = [];
  const ra: Record<keyof Pose, number>[] = [];
  const rb: Record<keyof Pose, number>[] = [];
  ts.forEach((t, i) => {
    const prev = i === 0 ? -1 : ts[i - 1]!;
    const pa = { ...A };
    const pb = { ...B };
    // A popper's shot is the code emote's own (PopperProp), not something a clip can carry.
    const fire = (fx: CharacterFxEvent) => {
      if (fx.kind !== 'popper') events.push({ t, fx });
    };
    const ctx = (fx: (ev: CharacterFxEvent) => void) => ({ t, k: 1, A: 1, F: 1, rig: DEFAULT_RIG, at: (time: number) => prev < time && t >= time, fx });
    def.apply(pa, ctx(fire));
    def.apply(pb, ctx(() => {}));
    ra.push(q(pa));
    rb.push(q(pb));
  });

  // First decide each channel's mode and values, then pick the moments for all of them at once.
  const scalarSeries: { ch: ScalarChannel; set: boolean; values: number[] }[] = [];
  const limbSeries: { limb: LimbChannel; set: boolean; angle: number[]; bend: number[]; scale: number[] }[] = [];
  const tracks = emptyTracks();
  for (const ch of SCALAR_CHANNELS) {
    const base = q(A)[ch];
    const a = ra.map((r) => r[ch]);
    if (!a.some((v) => Math.abs(v - base) > 1e-5)) continue;
    if (STEPPED_CHANNELS.includes(ch)) {
      const keys = a.flatMap((v, i) => (i === 0 || v !== a[i - 1] ? [{ t: ts[i]!, v }] : []));
      tracks.scalars[ch] = { mode: 'set', keys };
      continue;
    }
    const absolute = prefersSet(
      a.map((v, i) => [v, rb[i]![ch]]),
      base,
      q(B)[ch],
    );
    scalarSeries.push({ ch, set: absolute, values: absolute ? a : a.map((v) => v - base) });
  }
  for (const limb of LIMB_CHANNELS) {
    const [fa, fb, fs] = LIMB_FIELDS[limb];
    const touched = ra.some((r) => [fa, fb, fs].some((f) => Math.abs(r[f] - q(A)[f]) > 1e-5));
    if (!touched) continue;
    const absolute = [fa, fb].every((f) =>
      prefersSet(
        ra.map((r, i) => [r[f], rb[i]![f]]),
        q(A)[f],
        q(B)[f],
      ),
    );
    limbSeries.push({
      limb,
      set: absolute,
      angle: ra.map((r) => (absolute ? r[fa] : r[fa] - q(A)[fa])),
      bend: ra.map((r) => (absolute ? r[fb] : r[fb] - q(A)[fb])),
      scale: ra.map((r) => r[fs]),
    });
  }
  const idx = simplify(ts, [...scalarSeries.map((s) => s.values), ...limbSeries.flatMap((s) => (s.set ? [s.angle, s.bend, s.scale] : [s.angle, s.bend]))], TOLERANCE);
  for (const s of scalarSeries) tracks.scalars[s.ch] = { mode: s.set ? 'set' : 'add', keys: idx.map((i) => ({ t: ts[i]!, v: round(s.values[i]!), c: 'linear' as const })) };
  for (const s of limbSeries) {
    tracks.limbs[s.limb] = {
      mode: s.set ? 'set' : 'add',
      keys: idx.map((i) => ({
        t: ts[i]!,
        c: 'linear' as const,
        angle: round(s.angle[i]!),
        bend: round(s.bend[i]!),
        ...(s.set && Math.abs(s.scale[i]! - 1) > 1e-4 ? { scale: round(s.scale[i]!) } : {}),
      })),
    };
  }
  return {
    id,
    name,
    seconds: S,
    ...(def.loop ? { loop: true } : {}),
    ...(def.still ? { still: true } : {}),
    ...(def.sine ? { sine: true } : {}),
    ...(def.ease !== undefined ? { ease: def.ease } : {}),
    tracks,
    events,
  };
}

const round = (v: number) => Number(v.toFixed(4));

/**
 * Whether a channel is better keyed as a set value than as an addition: from pairs of results on
 * start A and start B, which guess of the B result (A's value itself, or A's change added to B)
 * misses less.
 */
function prefersSet(pairs: readonly (readonly [number, number])[], a: number, b: number): boolean {
  let missSet = 0;
  let missAdd = 0;
  for (const [ra, rb] of pairs) {
    missSet = Math.max(missSet, Math.abs(ra - rb));
    missAdd = Math.max(missAdd, Math.abs(ra - a + b - rb));
  }
  return missSet <= missAdd;
}

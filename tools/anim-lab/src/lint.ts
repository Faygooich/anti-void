import { ANCHOR_NAMES, overlap, type Figure, type FigureKit, type Tip } from './figure';
import type { Pose } from './types';
import type { Sim } from './sim';

/*
 * Numbers about the motion that a model can read without looking at a picture: pops and
 * one-frame snaps, arm layer switches that show, curled or squashed limbs, feet sliding or
 * sinking while planted, where the motion rests (key poses and holds), what the hands touch
 * there, and taste hints (mirrored arms, a head in lockstep with the body, straight paths,
 * constant speed). Thresholds were tuned on the game's own emotes and gaits.
 */

export type Level = 'WARN' | 'HINT' | 'INFO';
export interface Note {
  level: Level;
  /** What and where, e.g. 'snap:handL' — the same kind at the same time in a run without the emote means the gait did it. */
  kind: string;
  /** Also there when the emote is left out: the gait/style did it, not the emote. */
  base?: boolean;
  t: number;
  /** Where on the timeline it happens (for markers on the curves). */
  t2?: number;
  text: string;
}

export interface KeyPose {
  t: number;
  /** A hold: the motion almost stops for this long, seconds. */
  hold: number;
  contacts: string[];
}

export interface Lint {
  notes: Note[];
  keys: KeyPose[];
  peaks: { tip: Tip; speed: number; t: number }[];
  /** Per frame speed (m/s) of each tip. */
  speed: Record<Tip, number[]>;
  energy: number[];
}

const MOVING_TIPS: readonly Tip[] = ['handL', 'handR', 'footL', 'footR', 'headTop'];
/** A tip moving slower than this counts as still (m/s). */
const STILL = 0.12;
/** A one-frame jump at least this long (m) and this many times its neighbours is a snap. */
const SNAP_MIN = 0.014;
const SNAP_RATIO = 3.2;
/** Share of an arm's outline inside the torso/head for a layer switch to show. */
const LAYER_POP = 0.2;
/** Most a limb should curl (poseKit caps IK at 1.4); least it should shrink. */
const MAX_BEND = 1.45;
/** An arm with a full rounded elbow (armLElbow 1) may fold this far before it reads as a loop. */
const MAX_FOLD = 2.6;
const MIN_SCALE = 0.38;
const SKATE = 0.04;

const fmt = (t: number) => t.toFixed(2);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

const POSE_KEYS: readonly (keyof Pose)[] = [
  'bodyY', 'bodyRot', 'squash', 'headRot', 'headY', 'armL', 'armR', 'legL', 'legR', 'armLBend', 'armRBend', 'legLBend', 'legRBend',
  'armLScale', 'armRScale', 'legLScale', 'legRScale', 'legLTurn', 'legRTurn', 'legLX', 'legRX', 'tail', 'spin', 'figureRot', 'figureY',
  'figureScale', 'hatX', 'hatY', 'hatRot', 'hatScale',
];

/** Merges per-frame flags into [from, to] runs. */
function runs(flags: boolean[], fps: number): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  flags.forEach((f, i) => {
    if (f && start < 0) start = i;
    if (!f && start >= 0) {
      out.push([start / fps, (i - 1) / fps]);
      start = -1;
    }
  });
  if (start >= 0) out.push([start / fps, (flags.length - 1) / fps]);
  return out;
}

function corr(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i]!;
    mb += b[i]!;
  }
  ma /= n;
  mb /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i]! - ma;
    const y = b[i]! - mb;
    sab += x * y;
    saa += x * x;
    sbb += y * y;
  }
  return saa > 1e-12 && sbb > 1e-12 ? sab / Math.sqrt(saa * sbb) : 0;
}

export function lint(sim: Sim, figs: Figure[], kit: FigureKit): Lint {
  const { fps, frames } = sim;
  const n = frames.length;
  const notes: Note[] = [];
  const speed = {} as Record<Tip, number[]>;
  // Headwear is watched like a hand, but only when the Матия wears some.
  const MOVING: readonly Tip[] = kit.layout.parts.hat?.visible ? [...MOVING_TIPS, 'hat'] : MOVING_TIPS;
  // Speeds are measured on the body, without the jump's lift: the jump itself is game physics.
  const body = (i: number, tip: Tip) => ({ x: figs[i]!.tips[tip].x, y: figs[i]!.tips[tip].y - frames[i]!.lift });
  for (const tip of Object.keys(figs[0]?.tips ?? {}) as Tip[]) {
    speed[tip] = figs.map((_, i) => (i ? dist(body(i, tip), body(i - 1, tip)) * fps : 0));
    if (n > 1) speed[tip]![0] = speed[tip]![1]!;
  }

  // ── Snaps: a tip jumps much farther in one frame than in the frames around it. ──
  const snapAt = new Map<number, string[]>();
  for (const tip of MOVING) {
    const d = speed[tip]!.map((v) => v / fps);
    for (let i = 2; i < n - 2; i++) {
      const around = Math.max(d[i - 2]!, d[i + 2]!, 0.002);
      if (d[i]! > SNAP_MIN && d[i]! > SNAP_RATIO * around && d[i]! > 1.8 * Math.max(d[i - 1]!, d[i + 1]!)) {
        const list = snapAt.get(i) ?? [];
        list.push(`${tip} ${(d[i]! * 100).toFixed(1)}cm`);
        snapAt.set(i, list);
      }
    }
  }
  for (const [i, tips] of snapAt) {
    // The channel that jumped the most against its own neighbours.
    const a = frames[i - 1]!.pose as unknown as Record<string, number>;
    const b = frames[i]!.pose as unknown as Record<string, number>;
    const c = frames[i + 1]!.pose as unknown as Record<string, number>;
    const culprits = POSE_KEYS.map((k) => ({ k, j: Math.abs(b[k]! - a[k]!) - Math.abs(c[k]! - b[k]!) }))
      .filter((x) => x.j > 1e-3)
      .sort((x, y) => y.j - x.j)
      .slice(0, 2)
      .map((x) => `${x.k} ${x.j >= 0.05 ? x.j.toFixed(2) : x.j.toFixed(3)}`);
    const where = frames[i]!.emote
      ? `in ${frames[i]!.emote}`
      : frames[i]!.activity
        ? `in activity ${frames[i]!.activity} (lap time ${frames[i]!.activityT.toFixed(2)})`
        : (sim.steps.find((s) => frames[i]!.t >= s.from && frames[i]!.t < s.to)?.label ?? '');
    notes.push({ level: 'WARN', kind: `snap:${tips.map((x) => x.split(' ')[0]).join('+')}`, t: frames[i]!.t, text: `snap ${where}: ${tips.join(', ')} in one frame${culprits.length ? ` (jump in ${culprits.join(', ')})` : ''}` });
  }

  // ── Hard starts and stops: from rest to fast (or back) in a couple of frames, no ease. ──
  // A real rest on the other side (not a swing turning round), and no feet while walking: a foot
  // meeting the floor is supposed to stop dead.
  const J = Math.max(1, Math.round(fps * 0.034));
  const REST = Math.round(fps * 0.1);
  for (const tip of MOVING) {
    const v = speed[tip]!;
    const resting = (from: number, to: number) => {
      for (let k = Math.max(0, from); k <= Math.min(n - 1, to); k++) if (v[k]! > 0.25) return false;
      return true;
    };
    let last = -Infinity;
    for (let i = J; i < n - J; i++) {
      if (i - last < fps * 0.1) continue;
      if ((tip === 'footL' || tip === 'footR') && frames[i]!.speed > 0.05) continue;
      // Take-off and landing (the landing squash is a deliberate kick).
      if (frames.slice(Math.max(0, i - 3 * J), i + 3 * J + 1).some((f, k, a) => k > 0 && f.grounded !== a[k - 1]!.grounded)) continue;
      // A step in velocity, not a quick ease: full speed on the very first moving frame (a spring
      // or a smooth curve builds its speed over several).
      const start = v[i - 1]! < 0.15 && v[i]! > 0.8 && v[i - 1]! < 0.25 * v[i]! && v[i + 1]! > 0.6 * v[i]! && resting(i - 1 - REST, i - 1);
      const stop = v[i + 1]! < 0.15 && v[i]! > 0.8 && v[i + 1]! < 0.25 * v[i]! && v[i - 1]! > 0.6 * v[i]! && resting(i + 1, i + 1 + REST);
      if (!start && !stop) continue;
      if (snapAt.has(i) || snapAt.has(i + 1) || snapAt.has(i - 1)) continue;
      last = i;
      const how = start ? `starts from rest at ${v[i]!.toFixed(1)} m/s` : `stops dead from ${v[i]!.toFixed(1)} m/s`;
      notes.push({
        level: v[i]! > 1.5 ? 'WARN' : 'HINT',
        kind: `${start ? 'hardstart' : 'hardstop'}:${tip}`,
        t: frames[i]!.t,
        text: `${tip} ${how} in one frame: a jolt; ease ${start ? 'in' : 'out'} (a sine envelope or a bare step does this)`,
      });
    }
  }

  // ── Arm layer switches over the torso or head show as a pop. ──
  for (const side of ['L', 'R'] as const) {
    const id = side === 'L' ? 'leftArm' : 'rightArm';
    for (let i = 1; i < n; i++) {
      const was = figs[i - 1]!.armLayer[side];
      const now = figs[i]!.armLayer[side];
      if (was === now) continue;
      const f = figs[i]!;
      const arm = f.shapes.find((s) => s.part === id);
      const P = kit.layout.parts;
      const crosses = [P.torso.layer, P.head.layer].filter((L) => (was - L) * (now - L) < 0);
      let worst = 0;
      let over = '';
      for (const s of f.shapes) {
        const L = s.part === 'torso' ? P.torso.layer : s.part === 'head' ? P.head.layer : null;
        if (L === null || !crosses.includes(L) || !arm) continue;
        const o = overlap(arm.pts, s.pts);
        if (o > worst) {
          worst = o;
          over = s.part;
        }
      }
      const name = (L: number) => (L < P.torso.layer ? 'behind' : L > P.head.layer ? 'front' : 'own');
      const text = `arm${side} layer ${name(was)}→${name(now)}`;
      if (worst > LAYER_POP) notes.push({ level: 'WARN', kind: `layer:arm${side}`, t: frames[i]!.t, text: `${text} while ${Math.round(worst * 100)}% of it overlaps the ${over}: a visible pop (switch when the arm is clear of it)` });
      else notes.push({ level: 'INFO', kind: `layer:arm${side}`, t: frames[i]!.t, text: `${text} (clear of torso/head, invisible)` });
    }
  }

  // ── The arms swapping which is on top while they overlap each other also shows as a pop. ──
  for (let i = 1; i < n; i++) {
    const was = figs[i - 1]!.armTop;
    const now = figs[i]!.armTop;
    if (!was || !now || was === now) continue;
    const f = figs[i]!;
    const a = f.shapes.find((s) => s.part === 'leftArm');
    const b = f.shapes.find((s) => s.part === 'rightArm');
    const o = a && b ? Math.max(overlap(a.pts, b.pts), overlap(b.pts, a.pts)) : 0;
    const text = `arms swap draw order (arm${was} → arm${now} on top)`;
    if (o > LAYER_POP) notes.push({ level: 'WARN', kind: 'layer:arms', t: frames[i]!.t, text: `${text} while they overlap ${Math.round(o * 100)}%: a visible pop` });
    else if (o > 0.02) notes.push({ level: 'INFO', kind: 'layer:arms', t: frames[i]!.t, text: `${text} (${Math.round(o * 100)}% overlap)` });
  }

  // ── Curl and foreshortening limits. ──
  const ELBOW = { armL: 'armLElbow', armR: 'armRElbow' } as const;
  for (const [bend, scale, name] of [['armLBend', 'armLScale', 'armL'], ['armRBend', 'armRScale', 'armR'], ['legLBend', 'legLScale', 'legL'], ['legRBend', 'legRScale', 'legR']] as const) {
    const limit = (f: { pose: Pose }) => MAX_BEND + (MAX_FOLD - MAX_BEND) * Math.min(1, name in ELBOW ? ((f.pose[ELBOW[name as 'armL']] as number | undefined) ?? 0) : 0);
    for (const [a, b] of runs(frames.map((f) => Math.abs(f.pose[bend]) > limit(f)), fps)) {
      const peak = Math.max(...frames.filter((f) => f.t >= a - 1e-9 && f.t <= b + 1e-9).map((f) => Math.abs(f.pose[bend])));
      notes.push({ level: 'WARN', kind: `curl:${name}`, t: a, t2: b, text: `${name} curls ${peak.toFixed(2)} rad (> ${MAX_BEND}, or ${MAX_FOLD} with an elbow) ${fmt(a)}–${fmt(b)}s: reads as a loop; reach closer or foreshorten instead` });
    }
    for (const [a, b] of runs(frames.map((f) => f.pose[scale] < MIN_SCALE), fps))
      notes.push({ level: 'WARN', kind: `shrink:${name}`, t: a, t2: b, text: `${name} shrinks below ${MIN_SCALE} ${fmt(a)}–${fmt(b)}s` });
  }

  // ── Feet while standing: sinking into the floor, sliding while planted. ──
  const standing = frames.map((f) => f.grounded && f.speed < 0.05 && Math.abs(f.pose.figureRot) < 0.05 && f.pose.figureY > -0.001);
  for (const foot of ['footL', 'footR'] as const) {
    const sink = frames.map((_, i) => standing[i]! && figs[i]!.tips[foot].y < -0.03);
    for (const [a, b] of runs(sink, fps)) {
      const low = Math.min(...figs.filter((_, i) => sink[i]).map((f) => f.tips[foot].y));
      notes.push({ level: 'WARN', kind: `sink:${foot}`, t: a, t2: b, text: `${foot} sinks ${Math.round(-low * 100)}cm into the floor ${fmt(a)}–${fmt(b)}s` });
    }
    // Slide: horizontal travel of a planted foot within one planted stretch.
    let start = -1;
    let travel = 0;
    const flush = (i: number) => {
      if (start >= 0 && travel > SKATE) notes.push({ level: 'WARN', kind: `skate:${foot}`, t: frames[start]!.t, t2: frames[i]!.t, text: `${foot} slides ${Math.round(travel * 100)}cm while planted ${fmt(frames[start]!.t)}–${fmt(frames[i]!.t)}s (feet skating)` });
      start = -1;
      travel = 0;
    };
    for (let i = 0; i < n; i++) {
      const planted = standing[i]! && figs[i]!.tips[foot].y < 0.025;
      if (planted && start < 0) start = i;
      else if (planted && i > 0) travel += Math.abs(figs[i]!.tips[foot].x - figs[i - 1]!.tips[foot].x);
      if (!planted && start >= 0) flush(i - 1);
    }
    flush(n - 1);
  }

  // ── Key poses: where the motion rests (local minima of the tips' total speed). ──
  const raw = frames.map((_, i) => MOVING.reduce((s, tip) => s + speed[tip]![i]!, 0));
  const W = Math.max(1, Math.round(fps * 0.05));
  const energy = raw.map((_, i) => {
    let s = 0;
    let c = 0;
    for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) {
      s += raw[j]!;
      c++;
    }
    return s / c;
  });
  const keys: KeyPose[] = [];
  const R = Math.round(fps * 0.18);
  const top = Math.max(...energy, 0.001);
  for (let i = 1; i < n - 1; i++) {
    let isMin = true;
    for (let j = Math.max(0, i - R); j <= Math.min(n - 1, i + R); j++) if (energy[j]! < energy[i]! || (energy[j] === energy[i] && j < i)) isMin = false;
    if (!isMin) continue;
    // Only real rests: clearly slower than the moves around them.
    const around = Math.max(...energy.slice(Math.max(0, i - 3 * R), i + 3 * R + 1));
    if (around < 0.35 && keys.length) continue;
    if (energy[i]! > 0.45 * around && energy[i]! > 0.15 * top) continue;
    let a = i;
    let b = i;
    while (a > 0 && energy[a - 1]! < STILL * 2) a--;
    while (b < n - 1 && energy[b + 1]! < STILL * 2) b++;
    const hold = energy[i]! < STILL * 2 ? (b - a) / fps : 0;
    if (keys.length && frames[i]!.t - keys[keys.length - 1]!.t < 0.12) continue;
    keys.push({ t: frames[i]!.t, hold, contacts: contacts(figs[i]!, kit) });
  }

  // ── Peaks. ──
  const peaks = MOVING.map((tip) => {
    let best = 0;
    let at = 0;
    speed[tip]!.forEach((v, i) => {
      if (v > best) {
        best = v;
        at = frames[i]!.t;
      }
    });
    return { tip, speed: best, t: at };
  }).sort((a, b) => b.speed - a.speed);

  // ── Taste hints, inside each emote (the gait has its own rules). ──
  for (const span of sim.steps.filter((s) => s.emote || s.activity)) {
    const i0 = Math.round(span.from * fps);
    const i1 = Math.min(n - 1, Math.round(span.to * fps));
    if (i1 - i0 < 6) continue;
    const idx = Array.from({ length: i1 - i0 }, (_, k) => i0 + k);
    const vel = (tip: Tip, axis: 'x' | 'y') => idx.map((i) => (i ? figs[i]!.tips[tip][axis] - figs[i - 1]!.tips[tip][axis] : 0));
    const hl = Math.max(...idx.map((i) => speed.handL![i]!));
    const hr = Math.max(...idx.map((i) => speed.handR![i]!));
    if (hl > 0.6 && hr > 0.6) {
      const c = (corr(vel('handL', 'x'), vel('handR', 'x').map((v) => -v)) + corr(vel('handL', 'y'), vel('handR', 'y'))) / 2;
      if (c > 0.97) notes.push({ level: 'HINT', kind: 'mirror', t: span.from, t2: span.to, text: `${span.label}: the hands mirror each other exactly (corr ${c.toFixed(2)}); offset one by 2–4 frames or give it a different amplitude` });
    }
    const body = idx.map((i) => frames[i]!.pose.bodyRot);
    const head = idx.map((i) => frames[i]!.pose.headRot);
    const range = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    if (range(body) > 0.08 && range(head) > 0.08) {
      const dv = (xs: number[]) => xs.map((v, k) => (k ? v - xs[k - 1]! : 0));
      const db = dv(body);
      const dh = dv(head);
      let best = -2;
      let lag = 0;
      for (let L = 0; L <= Math.round(fps * 0.2); L++) {
        const c = corr(db.slice(0, db.length - L), dh.slice(L));
        if (c > best) {
          best = c;
          lag = L;
        }
      }
      if (best > 0.9 && lag <= 1) notes.push({ level: 'HINT', kind: 'lockstep', t: span.from, t2: span.to, text: `${span.label}: head turns in lockstep with the body; let it follow ${Math.round(fps * 0.06)}–${Math.round(fps * 0.1)} frames later (overlapping action)` });
    }
    // Moves between rests: straight paths and constant speed.
    const inSpan = keys.filter((k) => k.t >= span.from && k.t <= span.to).map((k) => Math.round(k.t * fps));
    const cuts = [i0, ...inSpan.filter((i) => i > i0 && i < i1), i1];
    for (const tip of ['handL', 'handR'] as const) {
      for (let c = 0; c + 1 < cuts.length; c++) {
        const a = cuts[c]!;
        const b = cuts[c + 1]!;
        if (b - a < Math.round(fps * 0.2)) continue;
        let path = 0;
        for (let i = a + 1; i <= b; i++) path += dist(figs[i]!.tips[tip], figs[i - 1]!.tips[tip]);
        const chord = dist(figs[a]!.tips[tip], figs[b]!.tips[tip]);
        if (path < 0.15) continue;
        if (chord / path > 0.985) notes.push({ level: 'HINT', kind: `straight:${tip}`, t: frames[a]!.t, t2: frames[b]!.t, text: `${tip} moves in a straight line ${fmt(frames[a]!.t)}–${fmt(frames[b]!.t)}s (${Math.round(path * 100)}cm); curve the path into an arc` });
        const sp = speed[tip]!.slice(a + 1, b + 1);
        const mean = sp.reduce((s, v) => s + v, 0) / sp.length;
        const peak = Math.max(...sp);
        // Constant speed from end to end: no ease in/out.
        const edge = (sp[0]! + sp[sp.length - 1]!) / 2;
        if (peak < 1.25 * mean && edge > 0.6 * mean) notes.push({ level: 'HINT', kind: `even:${tip}`, t: frames[a]!.t, t2: frames[b]!.t, text: `${tip} moves at an even speed ${fmt(frames[a]!.t)}–${fmt(frames[b]!.t)}s; ease in and out (slow in, slow out)` });
      }
    }
    // Motion that never rests reads as noise.
    if (span.to - span.from > 1.5 && !keys.some((k) => k.t > span.from + 0.2 && k.t < span.to - 0.2 && k.hold >= 0.08))
      notes.push({ level: 'HINT', kind: 'nohold', t: span.from, t2: span.to, text: `${span.label}: no hold anywhere; a beat of stillness on the key pose (0.1–0.3s) makes it read` });
  }

  notes.sort((a, b) => a.t - b.t);
  return { notes, keys, peaks, speed, energy };
}

/** What each hand is at: the nearest named body point within a fifth of a head. */
export function contacts(f: Figure, kit: FigureKit): string[] {
  const reach = kit.rig.head.h * kit.character.proportions.height * 0.2;
  const out: string[] = [];
  for (const hand of ['handL', 'handR'] as const) {
    let best = Infinity;
    let name = '';
    for (const a of ANCHOR_NAMES) {
      const d = dist(f.tips[hand], f.anchors[a]);
      if (d < best) {
        best = d;
        name = a;
      }
    }
    if (best < reach) out.push(`${hand}@${name} ${Math.round(best * 100)}cm`);
  }
  return out;
}

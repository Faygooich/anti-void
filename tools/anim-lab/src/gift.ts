import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { GIFEncoder, quantize } from 'gifenc';
import { GiftActor, GIFT_BEATS, type GiftState } from '../../../src/game/gift/giftActor';
import { BOX_H, BOX_W, GiftRig, type GiftPose, type LegGeo } from '../../../src/game/gift/giftRig';
import { rng } from '../../../src/ui/season/pencil';
import { Canvas, type Pt, type RGB } from './canvas';

/*
 * The second subject of the lab: the New Year's spider-legged gift (src/game/gift). It has its own
 * rig, so it gets its own scenarios and checks, with the same habits as a Матия's: a report first,
 * then a frame sheet and a GIF.
 *
 *   npm run anim -- gift <state>          walk | run | tired | curious | idle | spawn | notice | skid | jump |
 *                                         dive | vanish | open | finale (one-shots from a standstill)
 *   npm run anim -- gift seq "<steps>"    stand|walk|run|tired|curious [s], turn, <one-shot>
 *   npm run anim -- gift all              lint every state
 *
 * Checks: a standing foot that slides (> 0.5 px a frame), a leg too short to reach its foot
 * (the drawn segments would stretch), snaps of pose channels, one-shots that never rest.
 */

const ONE_SHOTS = Object.keys(GIFT_BEATS) as GiftState[];
const WALK = 75;
const RUN = 170;

export const GIFT_HELP = `  npm run anim -- gift <state>          the gift (New Year): walk | run | tired | curious | ${ONE_SHOTS.join(' | ')}
  npm run anim -- gift seq "<steps>"    stand|walk|run|tired|curious [s], turn, <one-shot>   (--speed <px/s>)
  npm run anim -- gift all              lint every state of the gift`;

type Step = { kind: 'move'; mode: 'move' | 'tired' | 'curious'; speed: number; s: number; label: string; live?: boolean } | { kind: 'turn' } | { kind: 'shot'; state: GiftState; label: string };

function parse(src: string, speed?: number): Step[] {
  return src
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((part): Step => {
      const [w, n] = part.split(/\s+/);
      const s = n ? Number(n) : 1;
      if (w === 'turn') return { kind: 'turn' };
      if (w === 'stand' || w === 'wait') return { kind: 'move', mode: 'move', speed: 0, s, label: part };
      if (w === 'idle') return { kind: 'move', mode: 'move', speed: 0, s, label: part, live: true };
      if (w === 'walk') return { kind: 'move', mode: 'move', speed: speed ?? WALK, s, label: part };
      if (w === 'run') return { kind: 'move', mode: 'move', speed: speed ?? RUN, s, label: part };
      if (w === 'tired') return { kind: 'move', mode: 'tired', speed: 0, s, label: part };
      if (w === 'curious') return { kind: 'move', mode: 'curious', speed: 25, s, label: part };
      if (ONE_SHOTS.includes(w as GiftState)) return { kind: 'shot', state: w as GiftState, label: w! };
      throw new Error(`gift: unknown step "${part}". Steps: stand walk run tired curious [s], turn, ${ONE_SHOTS.join(' ')}`);
    });
}

export function giftSteps(state: string): string {
  if (state === 'walk') return 'stand 0.5, walk 2.5, stand 1';
  // standing: shifts its feet, peeks from under the lid, then walks off
  if (state === 'idle') return 'idle 7, walk 2';
  if (state === 'run') return 'stand 0.3, run 1.5, turn, run 1.5, stand 1';
  if (state === 'tired') return 'run 1, tired 2.4, run 1';
  if (state === 'curious') return 'stand 0.5, curious 2, stand 0.5';
  if (state === 'jump') return 'stand 0.5, jump, stand 0.8';
  // the gift's first appearance: nothing was on screen before it
  if (state === 'spawn') return 'spawn, stand 1';
  if (state === 'skid') return 'run 1, skid, stand 0.8';
  if (ONE_SHOTS.includes(state as GiftState)) return `stand 0.5, ${state}, stand 0.8`;
  throw new Error(`gift <state>: walk run tired curious ${ONE_SHOTS.join(' ')}`);
}

interface GFrame {
  t: number;
  label: string;
  state: GiftState;
  pose: GiftPose;
  legs: LegGeo[];
  base: { x: number; y: number };
  planted: boolean[];
  rock: number;
}

export interface GiftSim {
  fps: number;
  frames: GFrame[];
  spans: { label: string; from: number; to: number }[];
}

export function simulateGift(src: string, o: { fps: number; seed: number; mirror: boolean; speed?: number }): GiftSim {
  const steps = parse(src, o.speed);
  const rig = new GiftRig(rng(o.seed));
  const actor = new GiftActor(rig, rng(o.seed + 1));
  actor.reduced = true; // no random gags: repeatable runs
  const dt = 1 / o.fps;
  const frames: GFrame[] = [];
  const spans: GiftSim['spans'] = [];
  let t = 0;
  let dir = o.mirror ? -1 : 1;
  // running left: start facing left (not a turn on the spot first)
  if (o.mirror) {
    rig.pose.facing = -1;
    rig.pose.turn = -1;
    rig.update(0);
    rig.plantAll();
  }
  let vx = 0;
  const snap = (label: string) => {
    const legs = rig.legs();
    frames.push({ t, label, state: actor.state, pose: { ...rig.pose }, legs, base: rig.boxBase(), planted: legs.map((g) => g.planted), rock: rig.rock });
  };
  for (const s of steps) {
    if (s.kind === 'turn') {
      dir = -dir;
      continue;
    }
    const from = t;
    if (s.kind === 'shot') {
      const to = s.state === 'jump' ? { x: rig.pose.x + dir * 120, y: rig.pose.y } : undefined;
      actor.play(s.state, { to });
      let guard = 0;
      while (actor.busy && guard++ < o.fps * 10) {
        actor.update(dt, { vx: 0, vy: 0 });
        t += dt;
        snap(s.label);
      }
      vx = 0;
    } else {
      actor.reduced = !s.live;
      if (s.mode !== 'move') actor.state = s.mode;
      else if (actor.state !== 'move' && actor.state !== 'gone') actor.state = 'move';
      const n = Math.round(s.s * o.fps);
      for (let i = 0; i < n; i++) {
        // speed eases like a player's (≈ 0.25 s to full)
        vx += (dir * s.speed - vx) * Math.min(1, dt * 9);
        actor.update(dt, { vx, vy: 0, lookAt: s.mode === 'curious' ? rig.pose.x + dir * 200 : null });
        t += dt;
        snap(s.label);
      }
    }
    spans.push({ label: s.label, from, to: t });
  }
  return { fps: o.fps, frames, spans };
}

interface GNote {
  level: 'WARN' | 'HINT';
  t: number;
  t2?: number;
  text: string;
}

/** Per-frame jumps that read as a snap, per channel. */
const SNAP: Partial<Record<keyof GiftPose, number>> = {
  lid: 0.15,
  squash: 0.04,
  lean: 0.05,
  hop: 4,
  lift: 3,
  turn: 0.25,
  bowUp: 0.2,
  bowLag: 0.15,
  legSpread: 0.15,
  alpha: 0.2,
  flat: 0.2,
  badge: 0.2,
  wave: 0.2,
};

/** Fastest a knee or a swinging foot may move in one frame before it reads as a twitch, px. */
const LEG_WHIP = 7;

export function lintGift(sim: GiftSim): { notes: GNote[]; info: string[] } {
  const notes: GNote[] = [];
  const info: string[] = [];
  const F = sim.frames;
  // 1. A standing foot that slides. Runs of frames per foot become one note.
  for (let leg = 0; leg < 6; leg++) {
    let run: { t: number; t2: number; max: number } | null = null;
    const flush = () => {
      if (run) notes.push({ level: 'WARN', t: run.t, t2: run.t2, text: `foot ${leg} (${leg < 3 ? 'back' : 'front'} row) slides while standing, up to ${run.max.toFixed(1)} px a frame` });
      run = null;
    };
    for (let i = 1; i < F.length; i++) {
      const a = F[i - 1]!;
      const b = F[i]!;
      const d = a.planted[leg] && b.planted[leg] ? Math.hypot(b.legs[leg]!.tip.x - a.legs[leg]!.tip.x, b.legs[leg]!.tip.y - a.legs[leg]!.tip.y) : 0;
      if (d > 0.5) {
        if (!run) run = { t: b.t, t2: b.t, max: d };
        run.t2 = b.t;
        run.max = Math.max(run.max, d);
      } else flush();
    }
    flush();
  }
  // 1b. Knees and swinging feet that whip: the author found the first gait twitchy.
  for (let leg = 0; leg < 6; leg++) {
    let worstK = 0;
    let atK = 0;
    for (let i = 1; i < F.length; i++) {
      const a = F[i - 1]!.legs[leg]!;
      const b = F[i]!.legs[leg]!;
      if (F[i]!.pose.alpha < 0.05) continue;
      // against the box: a foot keeping up with a running body is not a twitch
      const bx = F[i]!.base.x - F[i - 1]!.base.x;
      const by = F[i]!.base.y - F[i - 1]!.base.y;
      const v = Math.max(Math.hypot(b.knee.x - a.knee.x - bx, b.knee.y - a.knee.y - by), Math.hypot(b.tip.x - a.tip.x - bx, b.tip.y - a.tip.y - by)) * (60 / sim.fps);
      if (v > worstK) {
        worstK = v;
        atK = F[i]!.t;
      }
    }
    if (worstK > LEG_WHIP) notes.push({ level: 'WARN', t: atK, text: `leg ${leg} whips: its knee or foot moves ${worstK.toFixed(1)} px in a frame` });
  }
  // 2. How far the drawn thigh and shin stretch or shrink to fit (they are thin lines: within
  // 0.55..1.25 of their drawn length nobody sees it).
  let lo = Infinity;
  let hi = 0;
  let atLo = 0;
  let atHi = 0;
  for (const f of F) {
    if (f.pose.alpha < 0.05 || f.pose.legSpread < 0.9) continue;
    for (const g of f.legs) {
      if (g.stretch < lo) {
        lo = g.stretch;
        atLo = f.t;
      }
      if (g.stretch > hi) {
        hi = g.stretch;
        atHi = f.t;
      }
    }
  }
  if (hi > 1.25) notes.push({ level: 'WARN', t: atHi, text: `a leg is drawn ×${hi.toFixed(2)} its length (stretched)` });
  if (lo < 0.55) notes.push({ level: 'WARN', t: atLo, text: `a leg is drawn ×${lo.toFixed(2)} its length (squashed)` });
  if (Number.isFinite(lo)) info.push(`legs drawn ×${lo.toFixed(2)}..×${hi.toFixed(2)} their length`);
  // 3. Snaps.
  for (const [ch, lim] of Object.entries(SNAP) as [keyof GiftPose, number][]) {
    let last = -1;
    for (let i = 1; i < F.length; i++) {
      const d = Math.abs((F[i]!.pose[ch] as number) - (F[i - 1]!.pose[ch] as number));
      // The jump's arc is ballistic: it leaves and meets the floor fast on purpose.
      if (ch === 'hop' && F[i]!.state === 'jump') continue;
      // a badge that has flown off (invisible) is put away at once
      if (ch === 'badge' && F[i - 1]!.pose.badgeFly > 0.9) continue;
      if (d > lim && F[i]!.t - last > 0.1) {
        notes.push({ level: 'WARN', t: F[i]!.t, text: `${ch} snaps by ${d.toFixed(2)} in one frame (${F[i - 1]!.state} → ${F[i]!.state})` });
        last = F[i]!.t;
      }
    }
  }
  // 4. One-shots that never rest (the box's top point never slows down for 0.1 s).
  // (without the tremble: shaking in place is a hold)
  const top = (f: GFrame) => ({ x: f.pose.x, y: f.base.y - BOX_H * f.pose.squash - f.pose.lid * 12 });
  for (const sp of sim.spans) {
    if (!ONE_SHOTS.includes(sp.label as GiftState)) continue;
    const fr = F.filter((f) => f.t > sp.from && f.t <= sp.to);
    let still = 0;
    let best = 0;
    for (let i = 1; i < fr.length; i++) {
      const v = Math.hypot(top(fr[i]!).x - top(fr[i - 1]!).x, top(fr[i]!).y - top(fr[i - 1]!).y) * sim.fps;
      still = v < 20 ? still + 1 / sim.fps : 0;
      best = Math.max(best, still);
    }
    if (best < 0.1) notes.push({ level: 'HINT', t: sp.from, t2: sp.to, text: `${sp.label}: no hold (the box never rests 0.1 s)` });
  }
  // Info: steps per second and the stride at the speeds played.
  for (const sp of sim.spans) {
    const fr = F.filter((f) => f.t > sp.from && f.t <= sp.to);
    if (fr.length < 10) continue;
    let lifts = 0;
    for (let i = 1; i < fr.length; i++) for (let leg = 0; leg < 6; leg++) if (fr[i - 1]!.planted[leg] && !fr[i]!.planted[leg] && fr[i]!.pose.hop < 0.5) lifts++;
    const dur = sp.to - sp.from;
    const speed = Math.abs(fr[fr.length - 1]!.pose.x - fr[0]!.pose.x) / dur;
    if (lifts) info.push(`${sp.label}: ${(lifts / dur).toFixed(1)} steps/s at ${Math.round(speed)} px/s`);
  }
  return { notes, info };
}

// ── pictures

const PAPER: RGB = [246, 245, 241];
const INK: RGB = [43, 43, 51];
const BOX: RGB = [196, 71, 61];
const LID: RGB = [171, 60, 51];
const BACK: RGB = [150, 150, 160];
const FRONT: RGB = [43, 43, 51];
const FOOT: RGB = [18, 140, 128];
const SWING: RGB = [226, 110, 20];
const MUTED: RGB = [120, 120, 130];
const WARN: RGB = [214, 40, 40];

/** The box's outline as drawn (giftDraw's transform). */
function boxPoly(f: GFrame, y0: number, y1: number, w = BOX_W): Pt[] {
  const p = f.pose;
  const sx = (0.45 + 0.55 * Math.abs(p.turn)) * Math.sign(p.turn || 1) * (2 - p.squash);
  const sy = p.squash;
  const c = Math.cos(p.lean + f.rock);
  const s = Math.sin(p.lean + f.rock);
  return [
    [-w / 2, y0],
    [w / 2, y0],
    [w / 2, y1],
    [-w / 2, y1],
  ].map(([x, y]) => {
    const X = x! * sx;
    const Y = y! * sy;
    return { x: f.base.x + X * c - Y * s, y: f.base.y + X * s + Y * c };
  });
}

function drawFrame(c: Canvas, f: GFrame, ox: number, oy: number, k: number, alpha = 1): void {
  const P = (p: { x: number; y: number }): Pt => ({ x: ox + (p.x - f.pose.x) * k, y: oy + (p.y - f.pose.y) * k });
  const leg = (g: LegGeo, col: RGB, w: number) => {
    c.polyline([P(g.hip), P(g.knee), P(g.tip)], col, w, alpha);
    c.dot(P(g.knee), 1.6, col, alpha);
    if (g.planted) c.dot(P(g.tip), 2.2, FOOT, alpha);
    else c.ring(P(g.tip), 2.4, SWING, 1, alpha);
  };
  const a = f.pose.alpha * alpha;
  if (a < 0.02) return;
  for (const g of f.legs) if (g.def.row === 'back') leg(g, BACK, 1.4);
  const H = BOX_H * (1 - f.pose.flat * 0.85);
  c.poly(boxPoly(f, 0, -H).map(P), BOX, a);
  const open = f.pose.lid * 12;
  if (open > 0.5) c.poly(boxPoly(f, -H, -H - open, BOX_W - 4).map(P), INK, a);
  const lidY = -H - open - f.pose.lidFly;
  c.poly(boxPoly(f, lidY, lidY - 12, BOX_W + 8).map((p) => P({ x: p.x + f.pose.lidFly * 0.25, y: p.y })), LID, a);
  for (const g of f.legs) if (g.def.row === 'front') leg(g, FRONT, 1.8);
}

function pictures(dir: string, sim: GiftSim, notes: GNote[], title: string, frames: number, gifToo: boolean): void {
  const F = sim.frames;
  const k = 1.6;
  const cellW = 200;
  const cellH = 170;
  const cols = 5;
  const idx = Array.from({ length: Math.min(frames, F.length) }, (_, i) => Math.round(((F.length - 1) * i) / Math.max(1, frames - 1)));
  const rows = Math.ceil(idx.length / cols);
  const c = new Canvas(cellW * cols, cellH * rows + 24, PAPER, 2);
  c.text(title, 6, 6, INK, 1);
  idx.forEach((fi, n) => {
    const x = (n % cols) * cellW;
    const y = 24 + Math.floor(n / cols) * cellH;
    const f = F[fi]!;
    const ox = x + cellW / 2;
    const oy = y + cellH - 30;
    c.line({ x: x + 6, y: oy }, { x: x + cellW - 6, y: oy }, MUTED, 1, 0.5);
    // the floor scrolls under it: ticks every 40 px of the world
    for (let wx = Math.ceil((f.pose.x - 60) / 40) * 40; wx < f.pose.x + 60; wx += 40) c.line({ x: ox + (wx - f.pose.x) * k, y: oy }, { x: ox + (wx - f.pose.x) * k - 4, y: oy + 5 }, MUTED, 1, 0.5);
    if (n > 0) drawFrame(c, F[idx[n - 1]!]!, ox + (F[idx[n - 1]!]!.pose.x - f.pose.x) * k, oy, k, 0.18);
    drawFrame(c, f, ox, oy, k);
    const bad = notes.some((m) => m.level === 'WARN' && f.t >= m.t - 0.02 && f.t <= (m.t2 ?? m.t) + 0.02);
    c.text(`${f.t.toFixed(2)} ${f.state}`, x + 6, y + 4, bad ? WARN : MUTED, 1);
  });
  c.savePng(join(dir, 'sheet.png'));
  if (!gifToo) return;
  const W = 360;
  const H = 240;
  const g = new Canvas(W, H, PAPER, 2);
  const enc = GIFEncoder();
  let palette: ReturnType<typeof quantize> | null = null;
  const step = Math.max(1, Math.round(sim.fps / 20));
  for (let i = 0; i < F.length; i += step) {
    const f = F[i]!;
    g.clear(PAPER);
    const oy = H - 40;
    g.line({ x: 0, y: oy }, { x: W, y: oy }, MUTED, 1, 0.5);
    for (let wx = Math.ceil((f.pose.x - 120) / 40) * 40; wx < f.pose.x + 120; wx += 40) g.line({ x: W / 2 + (wx - f.pose.x) * 2, y: oy }, { x: W / 2 + (wx - f.pose.x) * 2 - 5, y: oy + 6 }, MUTED, 1, 0.5);
    drawFrame(g, f, W / 2, oy, 2);
    g.text(`${f.t.toFixed(2)}s ${f.state} ${f.label}`, 6, 6, INK, 1);
    const rgba = g.pixels();
    palette ??= quantize(rgba, 64);
    enc.writeFrame(gifIndex(rgba, palette), W, H, { palette, delay: Math.round((1000 * step) / sim.fps) });
  }
  enc.finish();
  writeFileSync(join(dir, 'anim.gif'), enc.bytes());
}

function gifIndex(rgba: Uint8Array, palette: number[][]): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  const memo = new Map<number, number>();
  for (let i = 0; i < out.length; i++) {
    const r = rgba[i * 4]!;
    const gg = rgba[i * 4 + 1]!;
    const b = rgba[i * 4 + 2]!;
    const key = (r << 16) | (gg << 8) | b;
    let k = memo.get(key);
    if (k === undefined) {
      let best = Infinity;
      k = 0;
      for (let j = 0; j < palette.length; j++) {
        const p = palette[j]!;
        const d = (p[0]! - r) ** 2 + (p[1]! - gg) ** 2 + (p[2]! - b) ** 2;
        if (d < best) {
          best = d;
          k = j;
        }
      }
      memo.set(key, k);
    }
    out[i] = k;
  }
  return out;
}

export interface GiftOpts {
  fps: number;
  seed: number;
  mirror: boolean;
  lintOnly: boolean;
  gif: boolean;
  frames: number;
  speed?: number;
  out?: string;
}

export function giftRun(root: string, name: string, steps: string, o: GiftOpts): number {
  const sim = simulateGift(steps, o);
  const { notes, info } = lintGift(sim);
  const f2 = (x: number) => x.toFixed(2);
  const lines = [`anim-lab · gift ${name}${o.mirror ? ' (running left)' : ''} · ${sim.fps} fps · ${f2(sim.frames.length / sim.fps)}s · ${steps}`];
  let peak = 0;
  let peakT = 0;
  for (let i = 1; i < sim.frames.length; i++) {
    const a = sim.frames[i - 1]!.base;
    const b = sim.frames[i]!.base;
    const v = Math.hypot(b.x - a.x, b.y - a.y) * sim.fps;
    if (v > peak) {
      peak = v;
      peakT = sim.frames[i]!.t;
    }
  }
  lines.push(`peak box speed ${Math.round(peak)} px/s @${f2(peakT)}`);
  lines.push(...info);
  for (const n of notes.sort((a, b) => a.t - b.t)) lines.push(`${n.level} ${f2(n.t)}${n.t2 !== undefined && n.t2 - n.t > 0.02 ? `–${f2(n.t2)}` : ''} ${n.text}`);
  const warns = notes.filter((n) => n.level === 'WARN').length;
  lines.push(`→ ${warns} warnings, ${notes.length - warns} hints`);
  if (!o.lintOnly) {
    const dir = o.out ?? join(root, 'e2e/out/anim-lab', `gift-${name.replace(/[^a-zA-Z0-9]+/g, '-')}`.slice(0, 60));
    mkdirSync(dir, { recursive: true });
    pictures(dir, sim, notes, `gift ${name}`, o.frames, o.gif);
    lines.splice(1, 0, `pictures → ${relative(root, dir).replace(/\\/g, '/')}/sheet.png${o.gif ? ' + anim.gif' : ''}`);
    writeFileSync(join(dir, 'report.txt'), lines.join('\n') + '\n');
  }
  console.log(lines.join('\n'));
  return warns;
}

export function giftAll(o: GiftOpts): void {
  let total = 0;
  for (const s of ['walk', 'run', 'tired', 'curious', 'idle', ...ONE_SHOTS]) {
    for (const mirror of [false, true]) {
      const sim = simulateGift(giftSteps(s), { ...o, mirror });
      const { notes } = lintGift(sim);
      const w = notes.filter((n) => n.level === 'WARN');
      total += w.length;
      if (notes.length) console.log(`gift ${s}${mirror ? ' (left)' : ''}: ${w.length} warn, ${notes.length - w.length} hint${w.length ? ` — ${w.slice(0, 2).map((n) => `${n.t.toFixed(2)} ${n.text}`).join(' | ')}` : ''}`);
    }
  }
  console.log(`→ gift: ${5 + ONE_SHOTS.length} states both ways; ${total} warnings in total`);
}

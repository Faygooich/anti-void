import { writeFileSync } from 'node:fs';
import { GIFEncoder, quantize } from 'gifenc';
import type { BodyPartId } from '../../../src/types/character';
import { Canvas, type Pt, type RGB } from './canvas';
import type { Figure, Tip } from './figure';
import type { Lint } from './lint';
import type { Sim } from './sim';

/*
 * Pictures of a run. Colours are fixed so they mean the same thing in every file:
 * the left arm/leg orange, the right ones teal, the head light, the torso grey-blue;
 * tips: hands like their arms, feet darker, the head top violet.
 */

export const PART_COLOR: Record<BodyPartId, RGB> = {
  torso: [150, 160, 182],
  head: [206, 211, 224],
  leftArm: [236, 136, 58],
  rightArm: [38, 160, 146],
  leftLeg: [196, 106, 43],
  rightLeg: [28, 118, 108],
  tail: [160, 139, 208],
  hat: [120, 104, 96],
  kolpak: [214, 40, 72],
};
export const TIP_COLOR: Record<Tip, RGB> = {
  handL: [226, 110, 20],
  handR: [18, 140, 128],
  footL: [150, 80, 30],
  footR: [20, 90, 84],
  headTop: [124, 84, 200],
  neck: [90, 90, 90],
  hips: [90, 90, 90],
  hat: [120, 104, 96],
};
const INK: RGB = [43, 43, 51];
const MUTED: RGB = [120, 120, 130];
const FLOOR: RGB = [196, 192, 184];
const WARN: RGB = [214, 40, 40];
const HINT: RGB = [214, 150, 20];
const REF: RGB = [196, 70, 170];

/** World (metres, y up) → pixels. */
interface View {
  s: number;
  ox: number;
  oy: number;
}
const px = (v: View, p: Pt): Pt => ({ x: v.ox + p.x * v.s, y: v.oy - p.y * v.s });

export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export function bounds(figs: readonly Figure[]): Bounds {
  const b = { x0: -0.3, x1: 0.3, y0: 0, y1: 0.5 };
  for (const f of figs)
    for (const s of f.shapes)
      for (const p of s.pts) {
        b.x0 = Math.min(b.x0, p.x);
        b.x1 = Math.max(b.x1, p.x);
        b.y0 = Math.min(b.y0, p.y);
        b.y1 = Math.max(b.y1, p.y);
      }
  return b;
}

function fit(b: Bounds, x: number, y: number, w: number, h: number, pad = 8): View {
  const s = Math.min((w - 2 * pad) / (b.x1 - b.x0), (h - 2 * pad) / (b.y1 - b.y0));
  return { s, ox: x + w / 2 - ((b.x0 + b.x1) / 2) * s, oy: y + h - pad - (-b.y0) * s };
}

export interface FigStyle {
  alpha?: number;
  /** One colour for every part (ghosts, the reference run). */
  tint?: RGB;
  outline?: boolean;
  tips?: boolean;
}

export function drawFigure(c: Canvas, v: View, f: Figure, st: FigStyle = {}): void {
  const a = st.alpha ?? 1;
  for (const s of f.shapes) {
    const pts = s.pts.map((p) => px(v, p));
    c.poly(pts, st.tint ?? PART_COLOR[s.part], a);
    if (st.outline !== false) c.outline(pts, st.tint ? st.tint : INK, a < 1 ? 1 : 1.2, a < 1 ? a : 0.85);
  }
  if (st.tips) {
    for (const tip of ['handL', 'handR', 'footL', 'footR'] as const) c.dot(px(v, f.tips[tip]), 2.2, INK, a);
  }
}

/** Room above the head for effects (glyphs rise 0.5 m from 0.15 m over it). */
function fxRoom(b: Bounds, sim: Sim, figs: readonly Figure[]): void {
  if (!sim.frames.some((f) => f.fx.length)) return;
  const top = Math.max(...figs.map((f) => f.tips.headTop.y));
  b.y1 = Math.max(b.y1, top + 0.72);
}

function drawFx(c: Canvas, v: View, sim: Sim, figs: readonly Figure[], i: number, clip: { x0: number; x1: number; y0: number; y1: number }): void {
  // Effects live a while after they spawn: glyphs rise over 1.2 s, rings grow over 1.1 s (CharacterFx).
  const t = sim.frames[i]!.t;
  for (let j = Math.max(0, i - Math.round(sim.fps * 1.2)); j <= i; j++) {
    for (const ev of sim.frames[j]!.fx) {
      const age = t - sim.frames[j]!.t;
      const head = figs[j]!.tips.headTop;
      if (ev.kind === 'glyph') {
        const p = px(v, { x: head.x, y: head.y + 0.15 + 0.5 * (age / 1.2) });
        const w = Canvas.textWidth(ev.text, 2);
        if (p.x - w / 2 < clip.x0 || p.x + w / 2 > clip.x1 || p.y - 7 < clip.y0 || p.y + 7 > clip.y1) continue;
        c.text(ev.text, p.x - w / 2, p.y - 7, [60, 50, 110], 2, 1 - age / 1.2);
      } else if (age < 1.1) {
        const p = px(v, { x: 0, y: 0.02 });
        c.ring(p, (0.25 + (1.4 - 0.25) * (age / 1.1)) * v.s * 0.5, [80, 120, 200], 1.5, 1 - age / 1.1);
      }
    }
  }
}

function floor(c: Canvas, v: View, x: number, w: number): void {
  c.line({ x, y: v.oy }, { x: x + w, y: v.oy }, FLOOR, 1);
}

export interface SheetOpts {
  frames: number[];
  ref?: { sim: Sim; figs: Figure[] } | null;
  title: string;
}

/** A grid of frames at the chosen times, each with a ghost of the frame before it. */
export function sheet(path: string, sim: Sim, figs: Figure[], lint: Lint, o: SheetOpts): void {
  const idx = o.frames;
  const pair = !!o.ref;
  const all = idx.map((i) => figs[i]!);
  if (o.ref) all.push(...idx.map((i) => o.ref!.figs[Math.min(i, o.ref!.figs.length - 1)]!));
  const b = bounds(all);
  fxRoom(b, sim, figs);
  const aspect = (b.x1 - b.x0) / (b.y1 - b.y0);
  const cellH = idx.length > 16 ? 170 : 210;
  const figW = Math.max(70, Math.min(260, cellH * aspect));
  const cellW = Math.round(figW * (pair ? 2 : 1) + 16);
  const cols = Math.max(1, Math.min(idx.length, Math.floor(1500 / cellW)));
  const rows = Math.ceil(idx.length / cols);
  const head = 26;
  const c = new Canvas(cols * cellW, head + rows * (cellH + 22));
  c.text(o.title, 8, 8, INK, 2);
  const warnT = lint.notes.filter((n) => n.level === 'WARN').map((n) => [n.t, n.t2 ?? n.t] as const);
  idx.forEach((fi, k) => {
    const x = (k % cols) * cellW;
    const y = head + Math.floor(k / cols) * (cellH + 22);
    const f = sim.frames[fi]!;
    if (k % 2) c.rect(x, y, cellW, cellH + 22, [240, 239, 234]);
    const drawOne = (s: Sim, fg: Figure[], j: number, fx: number, tint?: RGB) => {
      const v = fit(b, fx, y + 14, figW + 8, cellH);
      floor(c, v, fx + 4, figW);
      const prev = k > 0 ? Math.min(idx[k - 1]!, fg.length - 1) : -1;
      if (prev >= 0 && prev !== j) drawFigure(c, v, fg[prev]!, { alpha: 0.2, tint: tint ?? MUTED, outline: false });
      drawFigure(c, v, fg[j]!, tint ? { tint, alpha: 0.85, tips: true } : { tips: true });
      drawFx(c, v, s, fg, j, { x0: fx, x1: fx + figW + 8, y0: y + 12, y1: y + cellH + 14 });
    };
    if (pair) {
      const ri = Math.min(fi, o.ref!.figs.length - 1);
      drawOne(o.ref!.sim, o.ref!.figs, ri, x + 4, REF);
      drawOne(sim, figs, fi, x + 8 + figW);
      c.text('REF', x + 6, y + cellH + 6, REF, 1);
    } else drawOne(sim, figs, fi, x + 4);
    const bad = warnT.some(([a, b2]) => f.t >= a - 0.5 / sim.fps && f.t <= b2 + 0.5 / sim.fps);
    c.text(`${f.t.toFixed(2)}s`, x + 6, y + 4, bad ? WARN : INK, 1);
    const label = f.emote ?? sim.steps[f.step]?.label ?? '';
    c.text(label.slice(0, Math.floor((cellW - 60) / 6)), x + cellW - 6 - Canvas.textWidth(label.slice(0, Math.floor((cellW - 60) / 6))), y + 4, MUTED, 1);
    // Envelope bar.
    if (f.k > 0) c.rect(x + 6, y + cellH + 16, (cellW - 12) * f.k, 3, [124, 84, 200], 0.8);
  });
  c.savePng(path);
}

/** One big frame with the paths of the hands, feet and head, and the key poses as ghosts. */
export function motion(path: string, sim: Sim, figs: Figure[], lint: Lint, win: [number, number], title: string, ref?: { sim: Sim; figs: Figure[] } | null): void {
  const [i0, i1] = win;
  const range = figs.slice(i0, i1 + 1);
  const b = bounds(ref ? [...range, ...ref.figs.slice(i0, Math.min(i1, ref.figs.length - 1) + 1)] : range);
  // Room for the trails above the head and beside the body.
  for (const f of range)
    for (const tip of ['handL', 'handR', 'footL', 'footR', 'headTop'] as const) {
      b.x0 = Math.min(b.x0, f.tips[tip].x - 0.05);
      b.x1 = Math.max(b.x1, f.tips[tip].x + 0.05);
      b.y1 = Math.max(b.y1, f.tips[tip].y + 0.05);
    }
  const H = 760;
  const W = Math.round(Math.max(520, Math.min(1400, (H - 70) * ((b.x1 - b.x0) / (b.y1 - b.y0)) + 40)));
  const c = new Canvas(W, H);
  c.text(title, 8, 8, INK, 2);
  c.text('PATHS: DOT EVERY 1/30 S (WIDE GAPS = FAST)   O START  # END   GHOSTS = KEY POSES', 8, 30, MUTED, 1);
  const v = fit(b, 0, 56, W, H - 56, 20);
  floor(c, v, 10, W - 20);
  const keys = lint.keys.filter((k) => k.t >= sim.frames[i0]!.t && k.t <= sim.frames[i1]!.t);
  for (const k of keys) drawFigure(c, v, figs[Math.round(k.t * sim.fps)]!, { alpha: 0.13, tint: [110, 110, 130], outline: true });
  const mid = keys.length ? Math.round(keys[Math.floor(keys.length / 2)]!.t * sim.fps) : Math.round((i0 + i1) / 2);
  drawFigure(c, v, figs[mid]!, { alpha: 0.35 });
  const step = Math.max(1, Math.round(sim.fps / 30));
  const trail = (fg: Figure[], s: Sim, tip: Tip, col: RGB, thin: boolean) => {
    const pts: Pt[] = [];
    for (let i = i0; i <= Math.min(i1, fg.length - 1); i++) pts.push(px(v, fg[i]!.tips[tip]));
    c.polyline(pts, col, thin ? 1 : 1.5, thin ? 0.45 : 0.7);
    if (thin) return;
    for (let i = 0; i < pts.length; i += step) c.dot(pts[i]!, 2.1, col);
    c.ring(pts[0]!, 5, col, 1.5);
    const e = pts[pts.length - 1]!;
    c.rect(e.x - 4, e.y - 4, 8, 8, col, 0.9);
    // Time marks every half second on the hands.
    if (tip === 'handL' || tip === 'handR') {
      for (let i = i0; i <= i1; i++) {
        const t = s.frames[i]!.t;
        if (Math.abs(t * 2 - Math.round(t * 2)) < 0.5 / s.fps && i > i0) {
          const p = pts[i - i0]!;
          c.text(t.toFixed(1), p.x + 5, p.y - 9, col, 1);
        }
      }
    }
  };
  for (const tip of ['footL', 'footR', 'headTop', 'handL', 'handR', ...(figs[0]?.hatVisible ? (['hat'] as const) : [])] as const) {
    if (ref) trail(ref.figs, ref.sim, tip, REF, true);
    trail(figs, sim, tip, TIP_COLOR[tip], false);
  }
  const list = keys.slice(0, 8).map((k) => `${k.t.toFixed(2)}${k.hold >= 0.05 ? ` hold ${k.hold.toFixed(2)}` : ''}${k.contacts.length ? ` ${k.contacts.join(' ')}` : ''}`);
  if (list.length) c.text(`KEYS: ${list.join(' | ')}`.slice(0, Math.floor((W - 16) / 6)), 8, 42, MUTED, 1);
  c.savePng(path);
}

interface Row {
  name: string;
  unit: string;
  cur: number[];
  ref?: number[] | undefined;
  color: RGB;
}

const DEG = new Set(['bodyRot', 'headRot', 'armL', 'armR', 'legL', 'legR', 'armLBend', 'armRBend', 'legLBend', 'legRBend', 'legLTurn', 'legRTurn', 'tail', 'figureRot', 'hatRot']);
const CHANNELS = [
  'bodyY', 'bodyRot', 'squash', 'headRot', 'headY', 'armL', 'armLBend', 'armLScale', 'armLElbow', 'armLLayer', 'armR', 'armRBend', 'armRScale', 'armRElbow', 'armRLayer',
  'legL', 'legLBend', 'legLScale', 'legLTurn', 'legLX', 'legR', 'legRBend', 'legRScale', 'legRTurn', 'legRX', 'tail', 'spin', 'figureRot', 'figureY', 'figurePivot', 'plantLegs', 'figureScale', 'hatX', 'hatY', 'hatRot', 'hatScale', 'hatLayer',
] as const;

/** Every channel that moves, over time, with the step spans and the warnings marked. */
export function curves(path: string, sim: Sim, lint: Lint, win: [number, number], title: string, ref?: { sim: Sim; lint: Lint } | null): void {
  const [i0, i1] = win;
  const cut = (xs: number[]) => xs.slice(i0, i1 + 1);
  const rows: Row[] = [];
  rows.push({ name: 'envelope k', unit: '', cur: cut(sim.frames.map((f) => f.k)), ref: ref ? cut(ref.sim.frames.map((f) => f.k)) : undefined, color: [124, 84, 200] });
  for (const tip of ['handL', 'handR', 'footL', 'footR', 'headTop', 'hat'] as const) {
    if (!lint.speed[tip]) continue;
    const cur = cut(lint.speed[tip]!);
    const rf = ref ? cut(ref.lint.speed[tip]!) : undefined;
    if (Math.max(...cur, ...(rf ?? [0])) < 0.15) continue;
    rows.push({ name: `${tip} speed`, unit: 'm/s', cur, ref: rf, color: TIP_COLOR[tip] });
  }
  for (const ch of CHANNELS) {
    const conv = DEG.has(ch) ? 180 / Math.PI : 1;
    const cur = cut(sim.frames.map((f) => (f.pose[ch] as number) * conv));
    const rf = ref ? cut(ref.sim.frames.map((f) => (f.pose[ch] as number) * conv)) : undefined;
    const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    // Breathing-sized wiggles are left out (they'd be blown up to full height).
    const min = DEG.has(ch) ? 1.5 : ch.endsWith('Layer') ? 0.5 : 0.01;
    if (span(cur) < min && (!rf || span(rf) < min)) continue;
    rows.push({ name: ch, unit: DEG.has(ch) ? 'deg' : '', cur, ref: rf, color: ch.includes('L') && ch !== 'plantLegs' ? PART_COLOR.leftArm : ch.includes('R') ? PART_COLOR.rightArm : INK });
  }
  const rowH = 44;
  const labelW = 190;
  const plotW = 1000;
  const top = 44;
  const c = new Canvas(labelW + plotW + 20, top + rows.length * rowH + 30);
  c.text(title, 8, 8, INK, 2);
  if (ref) c.text('THICK = NOW   THIN MAGENTA = REF', 8, 28, REF, 1);
  const t0 = sim.frames[i0]!.t;
  const t1 = sim.frames[i1]!.t;
  const X = (t: number) => labelW + ((t - t0) / Math.max(1e-6, t1 - t0)) * plotW;
  // Step spans.
  sim.steps.forEach((s, k) => {
    if (s.to < t0 || s.from > t1) return;
    const a = X(Math.max(t0, s.from));
    const b2 = X(Math.min(t1, s.to));
    if (k % 2) c.rect(a, top, b2 - a, rows.length * rowH, [238, 236, 230]);
    c.text(s.label.slice(0, Math.max(1, Math.floor((b2 - a - 4) / 6))), a + 3, top - 11, MUTED, 1);
  });
  for (const n of lint.notes) {
    if (n.level === 'INFO') continue;
    const col = n.level === 'WARN' ? WARN : HINT;
    const a = X(n.t);
    const b2 = X(n.t2 ?? n.t);
    if (b2 - a > 2) c.rect(a, top + rows.length * rowH, b2 - a, 4, col, 0.8);
    else c.line({ x: a, y: top }, { x: a, y: top + rows.length * rowH }, col, 1, 0.6);
  }
  rows.forEach((r, k) => {
    const y = top + k * rowH;
    const vals = r.ref ? [...r.cur, ...r.ref] : r.cur;
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    // A floor on the scale, so a small motion looks small: 20°, 1 m/s, 0.1 otherwise.
    const minSpan = r.unit === 'deg' ? 20 : r.unit === 'm/s' ? 1 : r.name.endsWith('Layer') ? 2 : 0.1;
    if (hi - lo < minSpan) {
      const m = (hi + lo) / 2;
      lo = m - minSpan / 2;
      hi = m + minSpan / 2;
      if (r.unit === 'm/s' && lo < 0) {
        hi -= lo;
        lo = 0;
      }
    }
    const Y = (v: number) => y + rowH - 6 - ((v - lo) / (hi - lo)) * (rowH - 12);
    c.line({ x: labelW, y: y + rowH }, { x: labelW + plotW, y: y + rowH }, [225, 222, 215], 1);
    c.text(r.name, 6, y + 8, r.color, 1);
    const f = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(1) : v.toFixed(2));
    c.text(`${f(lo)}..${f(hi)} ${r.unit}`, 6, y + 20, MUTED, 1);
    if (lo < 0 && hi > 0) c.line({ x: labelW, y: Y(0) }, { x: labelW + plotW, y: Y(0) }, [215, 212, 205], 1);
    const line = (xs: number[], col: RGB, w: number, a: number) => {
      const pts = xs.map((v, i) => ({ x: X(t0 + i / sim.fps), y: Y(v) }));
      c.polyline(pts, col, w, a);
    };
    if (r.ref) line(r.ref, REF, 1, 0.7);
    line(r.cur, r.color, 1.6, 1);
  });
  for (let t = Math.ceil(t0 * 2) / 2; t <= t1 + 1e-9; t += 0.5) {
    const x = X(t);
    c.line({ x, y: top + rows.length * rowH }, { x, y: top + rows.length * rowH + 6 }, MUTED, 1);
    c.text(t.toFixed(1), x - 8, top + rows.length * rowH + 10, MUTED, 1);
  }
  c.savePng(path);
}

/** An animated GIF for a human (the model reads the sheet instead), 20 fps. */
export function gif(path: string, sim: Sim, figs: Figure[], win: [number, number], ref?: { figs: Figure[] } | null): void {
  const [i0, i1] = win;
  const step = Math.max(1, Math.round(sim.fps / 20));
  const b = bounds(figs.slice(i0, i1 + 1));
  const H = 300;
  const figW = Math.round(Math.max(160, Math.min(420, (H - 30) * ((b.x1 - b.x0) / (b.y1 - b.y0)))));
  const W = ref ? figW * 2 : figW;
  const enc = GIFEncoder();
  let palette: ReturnType<typeof quantize> | null = null;
  const cache = new Int16Array(1 << 15).fill(-1);
  const c = new Canvas(W, H, undefined, 2);
  for (let i = i0; i <= i1; i += step) {
    c.clear();
    if (ref) {
      const v0 = fit(b, 0, 20, figW, H - 20);
      floor(c, v0, 4, figW - 8);
      drawFigure(c, v0, ref.figs[Math.min(i, ref.figs.length - 1)]!, { tint: REF, alpha: 0.85 });
      c.text('REF', 6, 6, REF, 1);
    }
    const v = fit(b, ref ? figW : 0, 20, figW, H - 20);
    floor(c, v, (ref ? figW : 0) + 4, figW - 8);
    drawFigure(c, v, figs[i]!);
    c.text(`${sim.frames[i]!.t.toFixed(2)}s ${sim.frames[i]!.emote ?? sim.steps[sim.frames[i]!.step]?.label ?? ''}`, (ref ? figW : 0) + 6, 6, INK, 1);
    const rgba = c.pixels();
    // The colours never change, so the first frame's palette serves them all.
    palette ??= quantize(rgba, 128);
    enc.writeFrame(indexed(rgba, palette, cache), W, H, { palette, delay: Math.round((1000 * step) / sim.fps) });
  }
  enc.finish();
  writeFileSync(path, enc.bytes());
}

/** Nearest palette colour per pixel, remembered per colour (the frames share a few hundred). */
function indexed(rgba: Uint8Array, palette: number[][], cache: Int16Array): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    const r = rgba[i * 4]!;
    const g = rgba[i * 4 + 1]!;
    const b = rgba[i * 4 + 2]!;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let k = cache[key]!;
    if (k < 0) {
      let best = Infinity;
      k = 0;
      palette.forEach((p, j) => {
        const d = (p[0]! - r) ** 2 + (p[1]! - g) ** 2 + (p[2]! - b) ** 2;
        if (d < best) {
          best = d;
          k = j;
        }
      });
      cache[key] = k;
    }
    out[i] = k;
  }
  return out;
}

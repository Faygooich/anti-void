/**
 * Hand-drawn outlines, the way the author's template draws every pill and card: a rounded rectangle
 * whose edges wander a little like a pen line, whose corners are not all alike, and whose line does
 * not quite meet where it started. The shape is a pure function of its size and seed — the same on
 * every render, never the same for two elements (each one gets its own seed).
 */

const TAU = Math.PI * 2;

/** 32-bit string hash (FNV-1a with a final mix, so near-identical ids still seed unlike shapes). */
export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** mulberry32: a small seeded random generator, 0 ≤ x < 1. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A free pen stroke through `points` (a sketch's line, not a box): a point every few pixels, each a
 * little off the line the way a hand wanders, joined smoothly. The same points and seed draw the same line.
 */
export function penStroke(points: readonly (readonly [number, number])[], seed: string | number): string {
  const rnd = rng(typeof seed === 'number' ? seed : hashSeed(seed));
  const ph = rnd() * TAU;
  const ph2 = rnd() * TAU;
  const pts: [number, number][] = [];
  let k = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[i + 1]!;
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 6));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      k += 1;
      pts.push([ax + (bx - ax) * t + Math.sin(k * 0.9 + ph) * 0.55, ay + (by - ay) * t + Math.cos(k * 0.7 + ph2) * 0.55]);
    }
  }
  pts.push([...points[points.length - 1]!] as [number, number]);
  const f = (v: number) => String(Math.round(v * 100) / 100);
  let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i]!;
    const [nx, ny] = pts[i + 1]!;
    d += `Q${f(x)} ${f(y)} ${f((x + nx) / 2)} ${f((y + ny) / 2)}`;
  }
  const last = pts[pts.length - 1]!;
  return `${d}L${f(last[0])} ${f(last[1])}`;
}

export interface OutlineOptions {
  w: number;
  h: number;
  /** Corner radius, like border-radius; clamped so a big value makes a pill. */
  radius: number;
  seed: string | number;
  /** How far the line may wander, 1 as usual: the canvas's edge wanders less, so less of the picture hides under it. */
  wander?: number;
}

/** A point on the perimeter and the way out from the shape there. */
interface Spot {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/**
 * The SVG path of the outline in a `w × h` box. The shape stays within a pixel or two of the box (the
 * line's wander and half a pixel of stroke included); it is empty for a box too small to draw.
 */
export function outlinePath(o: OutlineOptions): string {
  const rnd = rng(typeof o.seed === 'number' ? o.seed : hashSeed(o.seed));
  // How far an edge may wander: a thin pill about a pixel, a tall card more, and every shape its own.
  const amp = (0.7 + Math.min(o.h, 200) * 0.005) * (0.7 + 0.8 * rnd()) * (o.wander ?? 1);
  const inset = amp + 0.5;
  const x0 = inset;
  const y0 = inset;
  const x1 = o.w - inset;
  const y1 = o.h - inset;
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 8 || bh < 8) return '';
  // Each corner is rounded a little differently: a pill's ends are never twins.
  const cap = Math.min(bw, bh) / 2;
  const round = Math.min(o.radius, cap);
  const corner = () => Math.min(cap, round * (0.78 + 0.44 * rnd()));
  const rTR = corner();
  const rBR = corner();
  const rBL = corner();
  const rTL = corner();
  const cy = y0 + bh / 2;

  // The walk starts at the middle of the right edge and goes down, clockwise.
  type Seg = { len: number; at(t: number): Spot };
  const line = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number): Seg => ({
    len: Math.hypot(bx - ax, by - ay),
    at: (t) => ({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, nx, ny }),
  });
  const arc = (cx: number, cyy: number, r: number, from: number): Seg => ({
    len: (r * Math.PI) / 2,
    at: (t) => {
      const a = from + (Math.PI / 2) * t;
      return { x: cx + r * Math.cos(a), y: cyy + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) };
    },
  });
  const segs: Seg[] = [
    line(x1, cy, x1, y1 - rBR, 1, 0),
    arc(x1 - rBR, y1 - rBR, rBR, 0),
    line(x1 - rBR, y1, x0 + rBL, y1, 0, 1),
    arc(x0 + rBL, y1 - rBL, rBL, Math.PI / 2),
    line(x0, y1 - rBL, x0, y0 + rTL, -1, 0),
    arc(x0 + rTL, y0 + rTL, rTL, Math.PI),
    line(x0 + rTL, y0, x1 - rTR, y0, 0, -1),
    arc(x1 - rTR, y0 + rTR, rTR, (3 * Math.PI) / 2),
    line(x1, y0 + rTR, x1, cy, 1, 0),
  ];
  const total = segs.reduce((sum, s) => sum + s.len, 0);
  const at = (s: number): Spot => {
    let rest = ((s % total) + total) % total;
    for (const seg of segs) {
      if (rest <= seg.len || seg === segs[segs.length - 1]) return seg.at(seg.len > 0 ? Math.min(1, rest / seg.len) : 0);
      rest -= seg.len;
    }
    return segs[0]!.at(0);
  };

  // A slow wave and two quicker ones, whole numbers of them around the loop so the line is continuous.
  const waves = [
    { len: 150 + rnd() * 110, amp: 1, phase: rnd() * TAU },
    { len: 340 + rnd() * 160, amp: 0.8, phase: rnd() * TAU },
    { len: 55 + rnd() * 40, amp: 0.4, phase: rnd() * TAU },
  ].map((w) => ({ ...w, n: Math.max(1, Math.round(total / w.len)) }));
  const weight = waves.reduce((sum, w) => sum + w.amp, 0);
  const wander = (s: number) => (waves.reduce((sum, w) => sum + w.amp * Math.sin((TAU * w.n * s) / total + w.phase), 0) / weight) * amp;

  // The pen starts anywhere on the outline — and that is where the line will miss its own start.
  const start = rnd() * total;
  // The corners need a point every few pixels to stay round; long straight edges do not.
  const step = Math.min(12, Math.max(5, total / 150));
  const n = Math.max(12, Math.round(total / step));
  const base: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = start + (i * total) / n;
    const p = at(s);
    const d = wander(s);
    base.push({ x: p.x + p.nx * d, y: p.y + p.ny * d });
  }

  // Where the pen came back to its start it missed by a hair, as a hand does: a small step, a little
  // across and a little along the line — or, now and then, not at all.
  const first = at(start);
  const slipped = rnd() < 0.8;
  const across = slipped ? (0.6 + rnd()) * (rnd() < 0.5 ? -1 : 1) : 0;
  const along = slipped ? (rnd() - 0.5) * 2.4 : 0;
  const end = { x: base[0]!.x + first.nx * across - first.ny * along, y: base[0]!.y + first.ny * across + first.nx * along };

  // Catmull-Rom through the points, as cubic Béziers.
  const at2 = (i: number) => base[((i % n) + n) % n]!;
  const f = (v: number) => String(Math.round(v * 100) / 100);
  let d = `M${f(base[0]!.x)} ${f(base[0]!.y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = at2(i - 1);
    const p1 = at2(i);
    const p2 = i === n - 1 ? end : at2(i + 1);
    const p3 = at2(i + 2);
    d += `C${f(p1.x + (p2.x - p0.x) / 6)} ${f(p1.y + (p2.y - p0.y) / 6)} ${f(p2.x - (p3.x - p1.x) / 6)} ${f(p2.y - (p3.y - p1.y) / 6)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return `${d}Z`;
}

/** What tracePath draws on: a canvas's 2D context, or anything with the same path calls. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  closePath(): void;
}

/**
 * Draws an SVG path of these files (outlinePath, penStroke: absolute M, L, Q, C, Z) onto a canvas's
 * current path, scaled by `k` and moved by (x, y): a plate on a canvas then wears the same outline.
 */
export function tracePath(sink: PathSink, d: string, k = 1, x = 0, y = 0): void {
  const tokens = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  let i = 0;
  const n = () => Number(tokens[i++]);
  const px = () => x + n() * k;
  const py = () => y + n() * k;
  while (i < tokens.length) {
    const cmd = tokens[i++]!.toUpperCase();
    if (cmd === 'M') sink.moveTo(px(), py());
    else if (cmd === 'L') sink.lineTo(px(), py());
    else if (cmd === 'Q') sink.quadraticCurveTo(px(), py(), px(), py());
    else if (cmd === 'C') sink.bezierCurveTo(px(), py(), px(), py(), px(), py());
    else if (cmd === 'Z') sink.closePath();
  }
}

/** A box whose corners go two pixel steps of `s` in, like a circle set cell by cell: its corners, clockwise. */
export function stairPoints(x0: number, y0: number, x1: number, y1: number, s: number): [number, number][] {
  const [a, b] = [s, s * 2];
  return [
    [x0 + b, y0], [x1 - b, y0], [x1 - b, y0 + a], [x1 - a, y0 + a], [x1 - a, y0 + b], [x1, y0 + b],
    [x1, y1 - b], [x1 - a, y1 - b], [x1 - a, y1 - a], [x1 - b, y1 - a], [x1 - b, y1],
    [x0 + b, y1], [x0 + b, y1 - a], [x0 + a, y1 - a], [x0 + a, y1 - b], [x0, y1 - b],
    [x0, y0 + b], [x0 + a, y0 + b], [x0 + a, y0 + a], [x0 + b, y0 + a],
  ];
}

/** The same box as an SVG path. */
export function stairPath(x0: number, y0: number, x1: number, y1: number, s: number): string {
  return `M${stairPoints(x0, y0, x1, y1, s).map(([x, y]) => `${x} ${y}`).join('L')}Z`;
}

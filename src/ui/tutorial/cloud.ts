import { hashSeed } from '../sketch/handDrawn';

/*
 * The «облако сна» Церетэл speaks in: a cloud's edge of round bumps around the text, drawn by hand
 * (no two bumps alike, the line wandering a little), with a tail of small rings that drift down
 * toward his head - a dream's bubble.
 */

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

/** How far the biggest bumps stand out past the box they are drawn round, px. */
export const CLOUD_BUMP = 10;

const f = (v: number) => String(Math.round(v * 100) / 100);

/** Catmull-Rom through points as cubic Béziers (closed: back to the first). */
function smooth(pts: readonly (readonly [number, number])[], closed: boolean): string {
  const n = pts.length;
  const at = (i: number) => (closed ? pts[((i % n) + n) % n]! : pts[Math.min(n - 1, Math.max(0, i))]!);
  let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/**
 * The cloud round a `w × h` box, in the box's own coordinates: a few bumps of different sizes (not a
 * neat row of equal scallops), each pushed out by hand, the pen line wandering a little and not quite
 * meeting itself where it closes - like the template's plates. `fill` is the closed shape, `line` the
 * pen's stroke (with that slip).
 */
export function cloudPath(w: number, h: number, seed: string): { fill: string; line: string } {
  const rnd = rng(hashSeed(seed));
  const r = Math.min(h / 2, 22);
  const straightW = Math.max(0, w - 2 * r);
  const straightH = Math.max(0, h - 2 * r);
  const arc = (Math.PI * r) / 2;
  const perimeter = 2 * (straightW + straightH) + 4 * arc;
  // A point at length s along the rounded box, walked clockwise from the left middle, and its outward normal.
  const corner = (cx: number, cy: number, from: number) => (u: number): [number, number, number, number] => {
    const a = from + (u * Math.PI) / 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a), Math.cos(a), Math.sin(a)];
  };
  const segs: [number, (u: number) => [number, number, number, number]][] = [
    [straightH / 2, (u) => [0, h / 2 - u * (straightH / 2), -1, 0]],
    [arc, corner(r, r, Math.PI)],
    [straightW, (u) => [r + u * straightW, 0, 0, -1]],
    [arc, corner(w - r, r, -Math.PI / 2)],
    [straightH, (u) => [w, r + u * straightH, 1, 0]],
    [arc, corner(w - r, h - r, 0)],
    [straightW, (u) => [w - r - u * straightW, h, 0, 1]],
    [arc, corner(r, h - r, Math.PI / 2)],
    [straightH / 2, (u) => [0, h - r - u * (straightH / 2), -1, 0]],
  ];
  const at = (s: number): [number, number, number, number] => {
    let rest = ((s % perimeter) + perimeter) % perimeter;
    for (const [len, fn] of segs) {
      if (rest <= len) return fn(len > 0 ? rest / len : 0);
      rest -= len;
    }
    return segs[0]![1](0);
  };
  // A few bumps, their lengths far from equal.
  const n = Math.min(9, Math.max(5, Math.round(perimeter / 80)));
  const weights = Array.from({ length: n }, () => 0.8 + rnd() * 0.45);
  const sum = weights.reduce((a, b) => a + b, 0);
  const pts: [number, number][] = [];
  let s0 = rnd() * perimeter;
  for (const wgt of weights) {
    const len = (wgt / sum) * perimeter;
    const height = Math.min(CLOUD_BUMP, 0.16 * len) * (0.85 + rnd() * 0.2);
    const steps = Math.max(4, Math.round(len / 9));
    for (let i = 0; i < steps; i++) {
      const u = i / steps;
      const [x, y, nx, ny] = at(s0 + u * len);
      // Out along the normal in a round hump; a little tuck at the joint; the hand's own wobble.
      const out = height * Math.pow(Math.sin(Math.PI * u), 0.8) - (i === 0 ? 1.5 : 0) + (rnd() - 0.5) * 0.7;
      pts.push([x + nx * out, y + ny * out]);
    }
    s0 += len;
  }
  // The pen comes back a hair off where it started: a little across, a little past.
  const first = pts[0]!;
  const second = pts[1]!;
  const dx = second[0] - first[0];
  const dy = second[1] - first[1];
  const dl = Math.hypot(dx, dy) || 1;
  const slip: [number, number] = [first[0] + (dx / dl) * 2.2 - (dy / dl) * 1.3, first[1] + (dy / dl) * 2.2 + (dx / dl) * 1.3];
  return { fill: smooth(pts, true), line: smooth([...pts, slip], false) };
}

/** A small ring of the tail drawn by hand round (cx, cy), radius about r: its pen line runs a little past its start. */
export function ringPath(cx: number, cy: number, r: number, seed: string): { fill: string; line: string } {
  const rnd = rng(hashSeed(seed));
  const n = 9;
  const ph = rnd() * Math.PI * 2;
  const p = Array.from({ length: n }, (_, i): [number, number] => {
    const a = ph + (i / n) * Math.PI * 2;
    const rr = r * (0.88 + rnd() * 0.24);
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a) * (0.86 + rnd() * 0.1)];
  });
  const a = ph + 0.45;
  const past: [number, number] = [cx + r * 1.08 * Math.cos(a), cy + r * 1.08 * Math.sin(a)];
  return { fill: smooth(p, true), line: smooth([...p, p[0]!, past], false) };
}

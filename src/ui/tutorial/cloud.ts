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

/** How far the bumps stand out past the box they are drawn round, px. */
export const CLOUD_BUMP = 9;

const f = (v: number) => String(Math.round(v * 100) / 100);

/**
 * The cloud's outline round a `w × h` box (the bumps go outside it by about CLOUD_BUMP), as one
 * closed SVG path in the box's own coordinates.
 */
export function cloudPath(w: number, h: number, seed: string): string {
  const rnd = rng(hashSeed(seed));
  // The base line: an ellipse-ish rounded box, walked clockwise from the left middle.
  const r = Math.min(h / 2, 26);
  const pts: [number, number][] = [];
  const perimeter = 2 * (w + h) - (8 - 2 * Math.PI) * r;
  const n = Math.max(7, Math.round(perimeter / (30 + rnd() * 8)));
  const at = (s: number): [number, number, number, number] => {
    // A point at length s along the rounded box, with its outward normal.
    const straightW = w - 2 * r;
    const straightH = h - 2 * r;
    const arc = (Math.PI * r) / 2;
    const segs: [number, (u: number) => [number, number, number, number]][] = [
      [straightH, (u) => [0, h - r - u * straightH, -1, 0]],
      [arc, (u) => { const a = Math.PI + (u * Math.PI) / 2; return [r + r * Math.cos(a), r + r * Math.sin(a), Math.cos(a), Math.sin(a)]; }],
      [straightW, (u) => [r + u * straightW, 0, 0, -1]],
      [arc, (u) => { const a = -Math.PI / 2 + (u * Math.PI) / 2; return [w - r + r * Math.cos(a), r + r * Math.sin(a), Math.cos(a), Math.sin(a)]; }],
      [straightH, (u) => [w, r + u * straightH, 1, 0]],
      [arc, (u) => { const a = (u * Math.PI) / 2; return [w - r + r * Math.cos(a), h - r + r * Math.sin(a), Math.cos(a), Math.sin(a)]; }],
      [straightW, (u) => [w - r - u * straightW, h, 0, 1]],
      [arc, (u) => { const a = Math.PI / 2 + (u * Math.PI) / 2; return [r + r * Math.cos(a), h - r + r * Math.sin(a), Math.cos(a), Math.sin(a)]; }],
    ];
    let rest = ((s % perimeter) + perimeter) % perimeter;
    for (const [len, fn] of segs) {
      if (rest <= len) return fn(len > 0 ? rest / len : 0);
      rest -= len;
    }
    return segs[0]![1](0);
  };
  const start = rnd() * perimeter;
  // Bump joints: evenly round, each nudged a little along the line so no two bumps are twins.
  const joints: number[] = [];
  for (let i = 0; i < n; i++) joints.push(start + ((i + (rnd() - 0.5) * 0.35) * perimeter) / n);
  for (const s of joints) {
    const [x, y, nx, ny] = at(s);
    pts.push([x + nx * 1.5, y + ny * 1.5]);
  }
  let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const mid = (joints[i]! + (joints[(i + 1) % n]! + (i === n - 1 ? perimeter : 0))) / 2;
    const [, , nx, ny] = at(mid);
    const bump = CLOUD_BUMP * (0.8 + rnd() * 0.45);
    // Two controls pushed out along the normal: a round bump rather than a pointed one.
    const c1x = a[0] + (b[0] - a[0]) * 0.1 + nx * bump * 1.3;
    const c1y = a[1] + (b[1] - a[1]) * 0.1 + ny * bump * 1.3;
    const c2x = a[0] + (b[0] - a[0]) * 0.9 + nx * bump * 1.3;
    const c2y = a[1] + (b[1] - a[1]) * 0.9 + ny * bump * 1.3;
    d += `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(b[0])} ${f(b[1])}`;
  }
  return `${d}Z`;
}

/** A small hand-drawn ring of the tail, radius r round (cx, cy). */
export function ringPath(cx: number, cy: number, r: number, seed: string): string {
  const rnd = rng(hashSeed(seed));
  const n = 10;
  const ph = rnd() * Math.PI * 2;
  const p = Array.from({ length: n }, (_, i) => {
    const a = ph + (i / n) * Math.PI * 2;
    const rr = r * (0.92 + rnd() * 0.16);
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)] as const;
  });
  // Catmull-Rom through the points, closed.
  let d = `M${f(p[0]![0])} ${f(p[0]![1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n]!;
    const p1 = p[i]!;
    const p2 = p[(i + 1) % n]!;
    const p3 = p[(i + 2) % n]!;
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}

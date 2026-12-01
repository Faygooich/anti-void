import { hashSeed, penStroke } from '../sketch/handDrawn';

/** mulberry32, as in handDrawn.ts: the same seed draws the same receipt. */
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

type Pt = [number, number];

/** How deep the torn teeth at the bottom go: the box must leave this much below the text. */
export const RECEIPT_TEETH = 11;
/** One tooth's width: a real receipt's tear-off edge, small sharp even triangles. */
const TOOTH = 14;

/**
 * The outline of a paper receipt `w × h`: rounded top corners, sides that wander like a pen line,
 * and a bottom torn off in teeth of unlike width and depth. One closed path, filled with paper.
 */
export function receiptPath(w: number, h: number, seed: string): string {
  if (w < 40 || h < 40) return '';
  const rnd = rng(hashSeed(seed));
  const r = 14;
  const m = 1.5;
  const x0 = m;
  const x1 = w - m;
  const y0 = m;
  const yTeeth = h - RECEIPT_TEETH - m;
  // A slow wander along a long edge, so the sides are not ruled straight.
  const wave = (len: number) => {
    const ph = rnd() * Math.PI * 2;
    const k = (Math.PI * 2 * (1 + Math.round(rnd()))) / len;
    return (s: number) => Math.sin(s * k + ph) * 1.3;
  };
  const pts: Pt[] = [];
  const top = wave(w);
  for (let x = x0 + r; x < x1 - r; x += 24) pts.push([x, y0 + top(x)]);
  // Top right corner.
  for (let i = 0; i <= 4; i++) {
    const a = -Math.PI / 2 + (i / 4) * (Math.PI / 2);
    pts.push([x1 - r + r * Math.cos(a), y0 + r + r * Math.sin(a)]);
  }
  const right = wave(h);
  for (let y = y0 + r + 24; y < yTeeth; y += 28) pts.push([x1 + right(y), y]);
  pts.push([x1, yTeeth]);
  // The pen goes round the soft part (right side, top, left side), from bottom right to bottom left...
  const left = wave(h);
  const back: Pt[] = [];
  for (let y = yTeeth - 28; y > y0 + r; y -= 28) back.push([x0 + left(y), y]);
  const corner: Pt[] = [];
  for (let i = 0; i <= 4; i++) {
    const a = Math.PI + (i / 4) * (Math.PI / 2);
    corner.push([x0 + r + r * Math.cos(a), y0 + r + r * Math.sin(a)]);
  }
  const soft: Pt[] = [[x0, yTeeth], ...back, ...corner, ...pts];
  // ...and the tear is straight cuts: sharp even teeth, each a hair off, as paper tears along a serrated edge.
  const n = Math.max(2, Math.round((x1 - x0) / TOOTH));
  const step = (x1 - x0) / n;
  let tear = '';
  const f = (v: number) => String(Math.round(v * 100) / 100);
  for (let i = n - 1; i >= 0; i--) {
    const tip = x0 + (i + 0.5) * step + (rnd() - 0.5) * 1.2;
    tear += `L${f(tip)} ${f(yTeeth + RECEIPT_TEETH - 1.5 + (rnd() - 0.5) * 1.6)}L${f(x0 + i * step)} ${f(yTeeth + (rnd() - 0.5) * 0.8)}`;
  }
  return `${penStroke(soft, seed)}${tear}Z`;
}

/** A row of ink dots across `w`: the leader between an item and its price, put down by hand. */
export function dotLeader(w: number, seed: string): { cx: number; cy: number; r: number }[] {
  const rnd = rng(hashSeed(seed));
  const dots: { cx: number; cy: number; r: number }[] = [];
  for (let x = 2; x <= w - 2; x += 5 + (rnd() - 0.5) * 1.2) dots.push({ cx: x, cy: 3 + (rnd() - 0.5) * 1.1, r: 0.75 + rnd() * 0.35 });
  return dots;
}

/** A pen line across `w`, a little uneven: the receipt's dashed rules. */
export function ruleLine(w: number, seed: string): string {
  const rnd = rng(hashSeed(seed));
  const pts: Pt[] = [];
  for (let x = 0; x <= w; x += 30) pts.push([Math.min(x, w), 2 + (rnd() - 0.5) * 1.4]);
  if (pts[pts.length - 1]![0] < w) pts.push([w, 2]);
  return penStroke(pts, seed);
}

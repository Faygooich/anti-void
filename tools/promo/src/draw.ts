import { outlinePath, penStroke } from '../../../src/ui/sketch/handDrawn';
import buccaneerUrl from '../../../src/ui/fonts/buccaneer-cyr.ttf?url';

/**
 * The film's 2D graphics in the author's template style (paper, ink, hand-drawn outlines,
 * Buccaneer headings), drawn with the game's own outline functions so they look like the
 * interface. All functions are pure in the frame number: the same frame always looks the same.
 */

export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const PAPER = '#f4f3f0';
export const INK = '#2c2a27';
export const INK_SOFT = '#55524d';
export const HEADING = '"Buccaneer Cyr", "Trebuchet MS", sans-serif';
export const BODY = '"Inter Variable", "Inter", sans-serif';

export type Ctx = CanvasRenderingContext2D;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;
export const easeInOut = (t: number) => {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};
/** A spring-ish pop: 0 → overshoot → 1. */
export const pop = (t: number) => {
  t = clamp(t);
  return 1 - Math.exp(-6 * t) * Math.cos(9 * t);
};
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** The outline "boils" like the interface: a new take every 4 frames, three takes in turn. */
const take = (f: number) => Math.floor(f / 4) % 3;

export async function loadFonts(): Promise<void> {
  const font = new FontFace('Buccaneer Cyr', `url(${buccaneerUrl})`);
  document.fonts.add(await font.load());
  await document.fonts.load(`40px ${BODY}`);
}

const images = new Map<string, ImageBitmap>();
/** A picture from .local/assets by its id. */
export async function asset(id: string): Promise<ImageBitmap> {
  const url = `/local/assets/${id}`;
  const hit = images.get(url);
  if (hit) return hit;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`asset ${id}: ${res.status} (run promo.mjs fetch)`);
  const bmp = await createImageBitmap(await res.blob());
  images.set(url, bmp);
  return bmp;
}

/** The interface's hand-drawn rounded box, optionally drawn on by a pen (progress 0..1). */
export function outline(c: Ctx, x: number, y: number, w: number, h: number, r: number, seed: string, f: number, o: { fill?: string; stroke?: string; width?: number; draw?: number } = {}): void {
  const d = outlinePath({ w, h, radius: r, seed: `${seed}:${take(f)}` });
  if (!d || (o.draw !== undefined && o.draw <= 0)) return;
  const p = new Path2D(d);
  c.save();
  c.translate(x, y);
  if (o.fill && (o.draw ?? 1) >= 1) {
    c.fillStyle = o.fill;
    c.fill(p);
  }
  c.strokeStyle = o.stroke ?? INK;
  c.lineWidth = o.width ?? 3;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  if (o.draw !== undefined && o.draw < 1) {
    const perimeter = 2 * (w + h);
    c.setLineDash([perimeter * o.draw, perimeter * 2]);
  }
  c.stroke(p);
  c.restore();
}

/** A pen line through points, drawn on up to `draw` (0..1). */
export function stroke(c: Ctx, pts: [number, number][], seed: string, draw = 1, width = 4, color = INK): void {
  if (draw <= 0) return;
  const p = new Path2D(penStroke(pts, seed));
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  c.save();
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  if (draw < 1) c.setLineDash([length * 1.05 * draw, length * 3]);
  c.stroke(p);
  c.restore();
}

/** Text written on by the pen: revealed left to right. */
export function written(c: Ctx, text: string, x: number, y: number, size: number, progress: number, o: { font?: string; color?: string; align?: CanvasTextAlign } = {}): void {
  if (progress <= 0) return;
  c.save();
  c.font = `${size}px ${o.font ?? HEADING}`;
  c.textAlign = o.align ?? 'center';
  c.textBaseline = 'alphabetic';
  const w = c.measureText(text).width;
  const left = c.textAlign === 'center' ? x - w / 2 : c.textAlign === 'right' ? x - w : x;
  const edge = left + (w + size * 0.2) * clamp(progress);
  c.beginPath();
  c.rect(left - size, y - size * 1.4, edge - left + size, size * 2);
  c.clip();
  c.fillStyle = o.color ?? INK;
  c.fillText(text, x, y);
  c.restore();
}

/** An ink pill like the template's main button (filled) or a paper one with an outline. */
export function pill(c: Ctx, text: string, cx: number, cy: number, size: number, f: number, o: { ink?: boolean; scale?: number; seed?: string; font?: string } = {}): void {
  const s = o.scale ?? 1;
  if (s <= 0.01) return;
  c.save();
  c.font = `${size}px ${o.font ?? BODY}`;
  const tw = c.measureText(text).width;
  const w = tw + size * 2.2;
  const h = size * 2.3;
  c.translate(cx, cy);
  c.scale(s, s);
  outline(c, -w / 2, -h / 2, w, h, h, o.seed ?? text, f, { fill: o.ink ? INK : '#ffffff', stroke: INK, width: 3 });
  c.fillStyle = o.ink ? PAPER : INK;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 0, size * 0.05);
  c.restore();
}

/** A blot of ink with a wobbly edge, radius r around (x, y). */
export function blot(c: Ctx, x: number, y: number, r: number, seed: number, color = INK): void {
  if (r <= 0) return;
  c.fillStyle = color;
  c.beginPath();
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + 0.07 * Math.sin(a * 3 + seed) + 0.05 * Math.sin(a * 7 + seed * 2.3) + 0.03 * Math.sin(a * 13 + seed * 0.7);
    const px = x + Math.cos(a) * r * k;
    const py = y + Math.sin(a) * r * k;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
  c.fill();
}

/** Short pen dashes bursting out from a point, as when a part lands (t 0..1). */
export function burst(c: Ctx, x: number, y: number, t: number, seed: string, r0 = 150, r1 = 260): void {
  if (t <= 0 || t >= 1) return;
  const k = easeOut(t);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const a0 = lerp(r0, r1, k);
    const a1 = a0 + 36 * (1 - k);
    stroke(c, [[x + Math.cos(a) * a0, y + Math.sin(a) * a0], [x + Math.cos(a) * a1, y + Math.sin(a) * a1]], `${seed}${i}`, 1, 5 * (1 - k) + 1);
  }
}

const cutCache = new Map<ImageBitmap, HTMLCanvasElement>();

/** A sticker as the game's «cut» style shows it: the drawing with a white die-cut edge around it. */
export function cut(img: ImageBitmap): HTMLCanvasElement {
  const hit = cutCache.get(img);
  if (hit) return hit;
  const k = Math.min(1, 360 / Math.max(img.width, img.height));
  const w = Math.round(img.width * k);
  const h = Math.round(img.height * k);
  const pad = 14;
  const edge = document.createElement('canvas');
  edge.width = w + pad * 2;
  edge.height = h + pad * 2;
  const e = edge.getContext('2d')!;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    e.drawImage(img, pad + Math.cos(a) * 9, pad + Math.sin(a) * 9, w, h);
  }
  e.globalCompositeOperation = 'source-in';
  e.fillStyle = '#ffffff';
  e.fillRect(0, 0, edge.width, edge.height);
  e.globalCompositeOperation = 'source-over';
  e.drawImage(img, pad, pad, w, h);
  cutCache.set(img, edge);
  return edge;
}

/**
 * The game's own Blinkie transition between rooms (src/game/fx/portalTransition.ts) at `level`
 * 0..1 over the whole frame: blocks of 1 + (max - 1) · level^1.5 centred on the screen, melting
 * into the paper for the last part (from 0.72).
 */
const MAX_BLOCK = 66;
let small: HTMLCanvasElement | null = null;
export function pixelate(c: Ctx, level: number): void {
  if (level <= 0) return;
  const canvas = c.canvas;
  const k = canvas.width / W;
  const block = Math.max(1, (1 + (MAX_BLOCK - 1) * level ** 1.5) * k);
  const cols = Math.ceil(canvas.width / block / 2) * 2 + 2;
  const rows = Math.ceil(canvas.height / block / 2) * 2 + 2;
  const ox = canvas.width / 2 - (cols / 2) * block;
  const oy = canvas.height / 2 - (rows / 2) * block;
  small ??= document.createElement('canvas');
  small.width = cols;
  small.height = rows;
  const s = small.getContext('2d')!;
  s.imageSmoothingEnabled = false;
  s.clearRect(0, 0, cols, rows);
  s.drawImage(canvas, ox, oy, cols * block, rows * block, 0, 0, cols, rows);
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingEnabled = false;
  c.drawImage(small, 0, 0, cols, rows, ox, oy, cols * block, rows * block);
  c.globalAlpha = smoothstep(0.72, 1, level);
  c.fillStyle = PAPER;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.restore();
}

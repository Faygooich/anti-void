import { sheetOf } from '../drawing/exportFrames';

/** One frame of an animation being set up: its picture, and where it stood in the old sheet (null: added now). */
export interface AnimFrame {
  id: string;
  canvas: HTMLCanvasElement;
  from: number | null;
}

let serial = 0;
export const newFrameId = (): string => `f${++serial}`;

/** Any picture as a canvas of its own size. */
export function toCanvas(src: CanvasImageSource & { width: number; height: number }): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width));
  c.height = Math.max(1, Math.round(src.height));
  c.getContext('2d')!.drawImage(src, 0, 0);
  return c;
}

/** `src` set into a `w` × `h` frame whole and centred (a frame of another shape is fitted, never cropped or stretched). */
export function fitted(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  if (src.width === w && src.height === h) return src;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const k = Math.min(w / src.width, h / src.height);
  const dw = Math.max(1, Math.round(src.width * k));
  const dh = Math.max(1, Math.round(src.height * k));
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = k < 1;
  g.drawImage(src, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);
  return c;
}

/** The frames' shared size: the first frame's. */
export function frameSize(frames: readonly AnimFrame[]): { w: number; h: number } | null {
  const f = frames[0];
  return f ? { w: f.canvas.width, h: f.canvas.height } : null;
}

/** The long side of a sheet of these frames, px. */
export function sheetLongSide(frames: readonly AnimFrame[], vertical: boolean): number {
  const s = frameSize(frames);
  if (!s) return 0;
  const sh = sheetOf(frames.length, s.w, s.h, vertical);
  return Math.max(sh.w, sh.h);
}

/** The ids to act on: the picked ones, in the strip's order, or all of them when nothing is picked. */
export function actedOn<T extends { id: string }>(list: readonly T[], picked: readonly string[]): string[] {
  const set = new Set(picked);
  return (set.size ? list.filter((f) => set.has(f.id)) : list).map((f) => f.id);
}

/** The picked frames put in the reverse order among their own places; the rest stay where they are. */
export function reversedIn<T extends { id: string }>(list: readonly T[], ids: readonly string[]): T[] {
  const set = new Set(ids);
  const picked = list.filter((f) => set.has(f.id)).reverse();
  let k = 0;
  return list.map((f) => (set.has(f.id) ? picked[k++]! : f));
}

/**
 * «Туда-обратно»: after the last picked frame come copies of the picked ones back again, without
 * repeating the two ends (1 2 3 4 -> 1 2 3 4 3 2), so the loop runs there and back smoothly.
 */
export function pingPonged<T extends { id: string }>(list: readonly T[], ids: readonly string[], clone: (f: T) => T, max: number): T[] {
  const set = new Set(ids);
  const picked = list.filter((f) => set.has(f.id));
  if (picked.length < 3) return [...list];
  const back = picked.slice(1, -1).reverse().slice(0, Math.max(0, max - list.length)).map(clone);
  const last = list.findIndex((f) => f.id === picked[picked.length - 1]!.id);
  return [...list.slice(0, last + 1), ...back, ...list.slice(last + 1)];
}

/** How big the cards are for this many frames: big for a few, small for a hundred. */
export function densityFor(n: number): 'big' | 'mid' | 'small' {
  return n <= 8 ? 'big' : n <= 32 ? 'mid' : 'small';
}

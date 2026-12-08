import { floodMask } from './fill';

/**
 * The selection: a mask the size of the canvas, 1 where a pixel is selected. The tools make a
 * fresh mask (a rectangle, a lasso, the wand) and it joins the old one as the mode says. Pure, so
 * it runs in tests; drawing a lasso into a mask needs a canvas and lives in DrawingDoc.
 */

/** A new selection takes the old one's place, is added to it, or is taken out of it. */
export const SELECT_MODES = ['new', 'add', 'sub'] as const;
export type SelectMode = (typeof SELECT_MODES)[number];

/** The ways to select: a rectangle, a lasso by hand, the magic wand by colour. */
export const SELECT_KINDS = ['rect', 'lasso', 'wand'] as const;
export type SelectKind = (typeof SELECT_KINDS)[number];

/** The wand's tolerance, 0…255 per channel. */
export const WAND_TOLERANCE = 32;
export const WAND_MAX = 255;

/** `made` joined to `old` by `mode`; null when nothing is left selected. */
export function combine(old: Uint8Array | null, made: Uint8Array, mode: SelectMode): Uint8Array | null {
  let out: Uint8Array;
  if (mode === 'new' || !old) out = mode === 'sub' ? new Uint8Array(made.length) : made;
  else if (mode === 'add') {
    out = old.slice();
    for (let i = 0; i < made.length; i++) if (made[i]) out[i] = 1;
  } else {
    out = old.slice();
    for (let i = 0; i < made.length; i++) if (made[i]) out[i] = 0;
  }
  return out.some((v) => v) ? out : null;
}

/** Everything not selected (null when that is nothing). */
export function invert(mask: Uint8Array | null, size: number): Uint8Array | null {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = mask?.[i] ? 0 : 1;
  return out.some((v) => v) ? out : null;
}

/** The smallest rectangle round the selected pixels, or null. */
export function maskBounds(mask: Uint8Array, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (!mask[row + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Every pixel that looks like the clicked one, wherever it is (the wand with «Смежные» off). */
export function similarMask(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, tol: number): Uint8Array {
  const mask = new Uint8Array(w * h);
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return mask;
  const s = (y * w + x) * 4;
  const [r, g, b, a] = [data[s]!, data[s + 1]!, data[s + 2]!, data[s + 3]!];
  for (let i = 0, k = 0; k < w * h; i += 4, k++) {
    const da = data[i + 3]!;
    if (da === 0 && a === 0) mask[k] = 1;
    else if (Math.abs(data[i]! - r) <= tol && Math.abs(data[i + 1]! - g) <= tol && Math.abs(data[i + 2]! - b) <= tol && Math.abs(da - a) <= tol) mask[k] = 1;
  }
  return mask;
}

/** The magic wand: the area round (x, y) that looks like it (or all such pixels), by `tol`. */
export function wandMask(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, tol: number, contiguous: boolean): Uint8Array {
  return contiguous ? floodMask(data, w, h, x, y, tol) : similarMask(data, w, h, x, y, tol);
}

/** How many edge pieces an outline may have before it is shown as just its box (a noisy wand pick). */
export const OUTLINE_MAX = 40000;

/**
 * The selection's outline as an SVG path in canvas px: the edges between selected and unselected
 * pixels, each run along a row or a column as one piece (for the marching ants). Past `max` pieces
 * it is the selection's box.
 */
export function outlinePath(mask: Uint8Array, w: number, h: number, max = OUTLINE_MAX): string {
  const parts: string[] = [];
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x]! : 0);
  // Edges along the rows: between row y-1 and row y.
  for (let y = 0; y <= h; y++) {
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const edge = x < w && at(x, y - 1) !== at(x, y);
      if (edge && start < 0) start = x;
      else if (!edge && start >= 0) {
        parts.push(`M${start} ${y}H${x}`);
        start = -1;
        if (parts.length > max) return boxPath(mask, w, h);
      }
    }
  }
  // Edges along the columns: between column x-1 and column x.
  for (let x = 0; x <= w; x++) {
    let start = -1;
    for (let y = 0; y <= h; y++) {
      const edge = y < h && at(x - 1, y) !== at(x, y);
      if (edge && start < 0) start = y;
      else if (!edge && start >= 0) {
        parts.push(`M${x} ${start}V${y}`);
        start = -1;
        if (parts.length > max) return boxPath(mask, w, h);
      }
    }
  }
  return parts.join('');
}

function boxPath(mask: Uint8Array, w: number, h: number): string {
  const b = maskBounds(mask, w, h);
  return b ? `M${b.x} ${b.y}H${b.x + b.w}V${b.y + b.h}H${b.x}Z` : '';
}

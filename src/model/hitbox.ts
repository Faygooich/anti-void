import type { HitRect } from '../types/subspace';

/** Cells on the long side of the analysis grid: fine enough for shapes, cheap enough to run live. */
export const HITBOX_GRID = 48;
/** AUTO keeps at most this many rectangles — few boxes are fast for collisions and clicks. */
export const AUTO_MAX_RECTS = 8;
/**
 * The exact cover is merged pair by pair (cubic in the number of rectangles). Speckled alpha —
 * dithered GIF transparency — can give thousands of tiny ones, so above this count the grid is
 * coarsened first: the result stays within a cell of the shape, and it is instant.
 */
const MAX_EXACT_RECTS = 64;
/** A pixel counts as solid above this alpha (0..255): soft shadows and glows don't block. */
export const ALPHA_SOLID = 40;

/**
 * Downsamples the alpha of one or more same-sized RGBA frames into a solid/empty grid (row 0 is
 * the top). A cell is solid when any frame has an opaque pixel in it, so the hitbox covers the
 * whole animation.
 */
export function alphaGrid(frames: readonly { data: ArrayLike<number>; width: number; height: number; x0?: number; y0?: number; stride?: number }[], w: number, h: number): { grid: Uint8Array; gw: number; gh: number } {
  const gw = Math.max(1, Math.round(w >= h ? HITBOX_GRID : (HITBOX_GRID * w) / h));
  const gh = Math.max(1, Math.round(h >= w ? HITBOX_GRID : (HITBOX_GRID * h) / w));
  const grid = new Uint8Array(gw * gh);
  // Sample at most ~4 pixels per cell edge: big artwork is still analysed in milliseconds.
  const step = Math.max(1, Math.floor(Math.min(w / gw, h / gh) / 4));
  for (const f of frames) {
    const x0 = f.x0 ?? 0;
    const y0 = f.y0 ?? 0;
    const stride = f.stride ?? f.width;
    for (let y = 0; y < h; y += step) {
      const gy = Math.min(gh - 1, Math.floor((y * gh) / h));
      for (let x = 0; x < w; x += step) {
        const gx = Math.min(gw - 1, Math.floor((x * gw) / w));
        if (grid[gy * gw + gx]) continue;
        if (f.data[((y0 + y) * stride + x0 + x) * 4 + 3]! > ALPHA_SOLID) grid[gy * gw + gx] = 1;
      }
    }
  }
  return { grid, gw, gh };
}

interface CellRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const area = (r: CellRect) => r.w * r.h;

function union(a: CellRect, b: CellRect): CellRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function overlap(a: CellRect, b: CellRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Covers the solid cells with as few rectangles as it can: first an exact cover by greedy
 * maximal rectangles, then the pair whose merge adds the least empty area is merged until at
 * most `maxRects` remain. Output is normalised to the frame, y measured from the bottom.
 */
export function fitRects(grid: Uint8Array, gw: number, gh: number, maxRects = AUTO_MAX_RECTS): HitRect[] {
  const covered = new Uint8Array(gw * gh);
  const rects: CellRect[] = [];
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      if (!grid[i] || covered[i]) continue;
      let w = 1;
      while (x + w < gw && grid[i + w] && !covered[i + w]) w++;
      let h = 1;
      outer: while (y + h < gh) {
        for (let k = 0; k < w; k++) if (!grid[(y + h) * gw + x + k]) break outer;
        h++;
      }
      for (let yy = y; yy < y + h; yy++) covered.fill(1, yy * gw + x, yy * gw + x + w);
      rects.push({ x, y, w, h });
    }
  }
  if (!rects.length) return [];
  if (rects.length > MAX_EXACT_RECTS && gw > 2 && gh > 2) {
    const cw = Math.ceil(gw / 2);
    const ch = Math.ceil(gh / 2);
    const coarse = new Uint8Array(cw * ch);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (grid[y * gw + x]) coarse[(y >> 1) * cw + (x >> 1)] = 1;
    // Odd sizes: the last coarse cell reaches past the edge — clamp back into the frame.
    return fitRects(coarse, cw, ch, maxRects).map((r) => clampRect({ x: (r.x * cw * 2) / gw, y: 1 - ((1 - r.y) * ch * 2) / gh, w: (r.w * cw * 2) / gw, h: (r.h * ch * 2) / gh }));
  }

  while (rects.length > 1) {
    let best = -1;
    let bestJ = -1;
    let bestCost = Infinity;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const cost = area(union(a, b)) - area(a) - area(b) + overlap(a, b);
        if (cost < bestCost) {
          bestCost = cost;
          best = i;
          bestJ = j;
        }
      }
    }
    // Free merges (neighbours that form a rectangle) always happen; the rest only to meet the cap.
    if (bestCost > 0 && rects.length <= maxRects) break;
    rects[best] = union(rects[best]!, rects[bestJ]!);
    rects.splice(bestJ, 1);
  }

  return rects.map((r) => ({ x: r.x / gw, y: (gh - r.y - r.h) / gh, w: r.w / gw, h: r.h / gh }));
}

function clampRect(r: HitRect): HitRect {
  const x = Math.min(1, Math.max(0, r.x));
  const y = Math.min(1, Math.max(0, r.y));
  return { x, y, w: Math.max(0.001, Math.min(1 - x, r.w)), h: Math.max(0.001, Math.min(1 - y, r.h)) };
}

/** Is the frame point (u, v) — 0..1, v up — inside any rectangle? */
export function hitRectsContain(rects: readonly HitRect[], u: number, v: number): boolean {
  return rects.some((r) => u >= r.x && u <= r.x + r.w && v >= r.y && v <= r.y + r.h);
}

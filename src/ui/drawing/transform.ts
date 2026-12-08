/**
 * Where a picture being transformed lies on the canvas: its middle, its size (canvas px), how far
 * it is turned (radians, clockwise) and whether it is mirrored. The picture itself keeps its own
 * pixels; it is drawn through this each time, so stretching it back and forth loses nothing.
 */
export interface Placement {
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
  flipX: boolean;
  flipY: boolean;
}

/** The smallest side a transformed picture may have, canvas px. */
export const PLACE_MIN = 1;
/** Shift turns by whole steps of this, radians (15°). */
export const ANGLE_STEP = Math.PI / 12;

export interface Point {
  x: number;
  y: number;
}

/** `p` turned by `a` radians about the origin. */
export function turn(p: Point, a: number): Point {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** `src` drawn where `pl` says onto `g` (smooth, or by whole pixels for pixel art). */
export function drawPlaced(g: CanvasRenderingContext2D, src: CanvasImageSource & { width: number; height: number }, pl: Placement, smooth: boolean): void {
  g.save();
  g.imageSmoothingEnabled = smooth;
  g.imageSmoothingQuality = 'high';
  // Only moved (upright, its own whole size): it lands on whole pixels, not blurred by half of one.
  let { cx, cy } = pl;
  if (pl.angle === 0 && Number.isInteger(pl.w) && Number.isInteger(pl.h)) {
    cx = Math.round(cx - pl.w / 2) + pl.w / 2;
    cy = Math.round(cy - pl.h / 2) + pl.h / 2;
  }
  g.translate(cx, cy);
  g.rotate(pl.angle);
  g.scale(pl.flipX ? -1 : 1, pl.flipY ? -1 : 1);
  g.drawImage(src, -pl.w / 2, -pl.h / 2, pl.w, pl.h);
  g.restore();
}

/**
 * A picture `w` × `h` in the middle of a canvas `cw` × `ch`: `fit` whole inside it, `cover` all of
 * it, `natural` at its own size unless it is bigger than the canvas (then fitted).
 */
export function placeIn(w: number, h: number, cw: number, ch: number, how: 'fit' | 'cover' | 'natural'): Placement {
  const fit = Math.min(cw / w, ch / h);
  const k = how === 'cover' ? Math.max(cw / w, ch / h) : how === 'fit' ? fit : Math.min(1, fit);
  return { cx: cw / 2, cy: ch / 2, w: w * k, h: h * k, angle: 0, flipX: false, flipY: false };
}

/** The four corners of a placement on the canvas: top-left, top-right, bottom-right, bottom-left. */
export function cornersOf(pl: Placement): Point[] {
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => {
    const p = turn({ x: (sx! * pl.w) / 2, y: (sy! * pl.h) / 2 }, pl.angle);
    return { x: pl.cx + p.x, y: pl.cy + p.y };
  });
}

/**
 * A handle dragged to `at`: `sx`, `sy` say which (−1, 0 or 1 across and down; 0 = the middle of a
 * side, so only the other axis changes). The opposite handle stays put. `keep` keeps the shape.
 */
export function dragHandle(from: Placement, sx: number, sy: number, at: Point, keep: boolean): Placement {
  // The opposite handle, which stays where it is.
  const anchor = turn({ x: (-sx * from.w) / 2, y: (-sy * from.h) / 2 }, from.angle);
  const ax = from.cx + anchor.x;
  const ay = from.cy + anchor.y;
  // The pointer as seen from it, along the picture's own sides.
  const d = turn({ x: at.x - ax, y: at.y - ay }, -from.angle);
  let w = from.w;
  let h = from.h;
  if (sx && sy && keep) {
    const k = Math.max((sx * d.x) / from.w, (sy * d.y) / from.h, PLACE_MIN / Math.min(from.w, from.h));
    w = from.w * k;
    h = from.h * k;
  } else {
    if (sx) w = Math.max(PLACE_MIN, sx * d.x);
    if (sy) h = Math.max(PLACE_MIN, sy * d.y);
    // A side pulled with the shape kept: the other side grows with it, about the middle.
    if (keep && !(sx && sy)) {
      if (sx) h = (from.h * w) / from.w;
      else w = (from.w * h) / from.h;
    }
  }
  const mid = turn({ x: (sx * w) / 2, y: (sy * h) / 2 }, from.angle);
  return { ...from, w, h, cx: ax + mid.x, cy: ay + mid.y };
}

/** Turned about its middle from `start` (where the turn handle was grabbed) to `at`; `snap` = whole 15° steps. */
export function dragTurn(from: Placement, start: Point, at: Point, snap: boolean): Placement {
  const a0 = Math.atan2(start.y - from.cy, start.x - from.cx);
  const a1 = Math.atan2(at.y - from.cy, at.x - from.cx);
  let angle = from.angle + a1 - a0;
  if (snap) angle = Math.round(angle / ANGLE_STEP) * ANGLE_STEP;
  return { ...from, angle: normAngle(angle) };
}

/** An angle within −π…π. */
export function normAngle(a: number): number {
  const t = Math.PI * 2;
  return ((((a + Math.PI) % t) + t) % t) - Math.PI;
}

/** The rectangle of `data` (w × h RGBA) where anything is painted, or null when nothing is. */
export function paintBounds(data: Uint8ClampedArray, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

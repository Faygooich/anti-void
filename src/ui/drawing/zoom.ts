/** The whole-screen editor's zoom (1 = fitted) and shift from the middle, screen px. */
export interface View {
  zoom: number;
  x: number;
  y: number;
}

export const ZOOM_MAX = 8;
/** How big a picture's pixel may get on the screen, px: a big canvas zooms in past ZOOM_MAX up to that. */
export const PIXEL_MAX = 32;
/** The closest zoom for a canvas fitted `fitted` px wide that is `pixels` pixels wide. */
export function zoomMax(fitted: number, pixels: number): number {
  return fitted > 0 && pixels > 0 ? Math.max(ZOOM_MAX, (PIXEL_MAX * pixels) / fitted) : ZOOM_MAX;
}

/** One notch of the mouse wheel (DrawingEditor's wheel zoom: 100 px or 3 lines). */
export const WHEEL_NOTCH = Math.exp(0.15);

/** The pixel grid shows at the closest zoom and the one a wheel notch short of it, no farther out. */
export function gridShown(zoom: number, max: number): boolean {
  return zoom >= max / WHEEL_NOTCH - 1e-6;
}

/**
 * The see-through background's checks, in canvas pixels, so they lie on the pixels: 16 for a canvas
 * 64 px or more (its shorter side), 8 from 32, 4 below.
 */
export function checkSize(w: number, h: number): number {
  const side = Math.min(w, h);
  return side >= 64 ? 16 : side >= 32 ? 8 : 4;
}

export function zoomAt(v: View, factor: number, px: number, py: number, max = ZOOM_MAX): View {
  const zoom = Math.min(max, Math.max(1, v.zoom * factor));
  const k = zoom / v.zoom;
  return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
}

/** Keeps the canvas (`w` × `h` px when fitted) from sliding off: its middle stays over it. Back to the middle at zoom 1. */
export function clampView(v: View, w: number, h: number): View {
  if (v.zoom <= 1) return { zoom: 1, x: 0, y: 0 };
  const mx = (w * v.zoom) / 2;
  const my = (h * v.zoom) / 2;
  return { zoom: v.zoom, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
}

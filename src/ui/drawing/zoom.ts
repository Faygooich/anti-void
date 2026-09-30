/** The whole-screen editor's zoom (1 = fitted) and shift from the middle, screen px. */
export interface View {
  zoom: number;
  x: number;
  y: number;
}

export const ZOOM_MAX = 8;

/**
 * Zooms by `factor` keeping the point (`px`, `py` from the middle of the stage) where it is:
 * what was under the pointer stays under it.
 */
export function zoomAt(v: View, factor: number, px: number, py: number): View {
  const zoom = Math.min(ZOOM_MAX, Math.max(1, v.zoom * factor));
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

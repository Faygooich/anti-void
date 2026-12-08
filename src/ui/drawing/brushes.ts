/** The editor's tools, in the order the bar shows them. */
export const TOOLS = ['pencil', 'pixel', 'marker', 'soft', 'eraser', 'line', 'shape', 'fill', 'picker', 'select'] as const;
export type ToolId = (typeof TOOLS)[number];

/** Tools that leave paint along the pointer's way. */
export type BrushId = 'pencil' | 'pixel' | 'marker' | 'soft' | 'eraser';
export const BRUSH_TOOLS: readonly ToolId[] = ['pencil', 'pixel', 'marker', 'soft', 'eraser'];
/** Tools dragged from one corner to the other. */
export const DRAG_TOOLS: readonly ToolId[] = ['line', 'shape'];

export type ShapeKind = 'rect' | 'ellipse';
export type ShapeFill = 'outline' | 'filled';

export const SIZE_MIN = 1;
export const SIZE_MAX = 40;
export const OPACITY_MIN = 0.05;

/** What a tool can be set to: some have no size (fill, picker, selection), the picker and the selection have no opacity. */
export function toolHasSize(tool: ToolId): boolean {
  return tool !== 'fill' && tool !== 'picker' && tool !== 'select';
}
export function toolHasOpacity(tool: ToolId): boolean {
  return tool !== 'picker' && tool !== 'select';
}
/** Smoothing matters only to a line drawn by hand. */
export function toolSmooths(tool: ToolId): boolean {
  return BRUSH_TOOLS.includes(tool);
}

/** Each tool's own size and opacity when first picked. */
export const TOOL_DEFAULTS: Record<ToolId, { size: number; opacity: number }> = {
  pencil: { size: 4, opacity: 1 },
  pixel: { size: 1, opacity: 1 },
  marker: { size: 10, opacity: 0.5 },
  soft: { size: 16, opacity: 0.6 },
  eraser: { size: 12, opacity: 1 },
  line: { size: 3, opacity: 1 },
  shape: { size: 3, opacity: 1 },
  fill: { size: 1, opacity: 1 },
  picker: { size: 1, opacity: 1 },
  select: { size: 1, opacity: 1 },
};

/**
 * How wide a brush draws at a pen pressure (0…1; a mouse or a finger always presses 1). Each
 * brush answers the pen its own way: the pencil, the soft brush and the eraser get thinner under a
 * light touch; the marker and the pixel pencil stay even.
 */
export function brushWidth(brush: BrushId, size: number, pressure: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  switch (brush) {
    case 'pencil':
    case 'eraser':
      return Math.max(0.5, size * (0.25 + 0.75 * p));
    case 'soft':
      return Math.max(1, size * (0.4 + 0.6 * p));
    case 'marker':
    case 'pixel':
      return size;
  }
}

/** How strongly one dab of a brush lays paint at a pressure: only the soft brush fades with it. */
export function brushFlow(brush: BrushId, pressure: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  return brush === 'soft' ? 0.15 + 0.85 * p : 1;
}

/**
 * A pen's pressure as a brush takes it. Mice and fingers report 0.5 or 0 whatever they do, so
 * they draw full; a pen that says 0 (a first event before the tip reports) counts as half.
 */
export function penPressure(e: { pointerType: string; pressure: number }): number {
  if (e.pointerType !== 'pen') return 1;
  return e.pressure > 0 ? e.pressure : 0.5;
}

/**
 * A pen's pressure over one stroke. A pen says 0 when its tip lifts (every `pointerup`, and now and
 * then the last moves before it): that is not a light touch, so the stroke keeps the pressure it
 * last had instead of jumping to half (which left a blob at the end of a light line).
 */
export class PressureTracker {
  private last: number | null = null;

  /** A new stroke begins. */
  reset(): void {
    this.last = null;
  }

  read(e: { pointerType: string; pressure: number }): number {
    if (e.pointerType !== 'pen') return 1;
    if (e.pressure > 0) {
      this.last = e.pressure;
      return e.pressure;
    }
    return this.last ?? 0.5;
  }
}

/** How close (in time and on screen) a pen's tap after a stroke counts as the tip bouncing. */
export const BOUNCE_MS = 120;
export const BOUNCE_PX = 6;

/**
 * True when a pen touching down is the tip bouncing off the screen right after a stroke ended
 * (it leaves a stray dot): soon after the lift and next to where the stroke ended.
 */
export function isBounce(prevEnd: { x: number; y: number; at: number } | null, down: { x: number; y: number; at: number }): boolean {
  if (!prevEnd) return false;
  return down.at - prevEnd.at < BOUNCE_MS && Math.hypot(down.x - prevEnd.x, down.y - prevEnd.y) <= BOUNCE_PX;
}

/** A pen turned over (or its eraser button held) erases. */
export function penErases(e: { pointerType: string; buttons: number; button: number }): boolean {
  return e.pointerType === 'pen' && ((e.buttons & 32) !== 0 || e.button === 5);
}

/** A tool that leaves paint along the pointer's way. */
export type BrushId = 'pencil';
export const BRUSHES: readonly BrushId[] = ['pencil'];

export interface BrushSettings {
  color: string;
  /** The line's full width, canvas px. */
  size: number;
}

/**
 * How wide a brush draws at a pen pressure (0…1; a mouse or a finger always presses 1). Each
 * brush answers the pen its own way: the pencil gets thinner under a light touch.
 */
export function brushWidth(brush: BrushId, size: number, pressure: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  switch (brush) {
    case 'pencil':
      return Math.max(0.5, size * (0.25 + 0.75 * p));
  }
}

/**
 * A pen's pressure as a brush takes it. Mice and fingers report 0.5 or 0 whatever they do, so
 * they draw full; a pen that says 0 (a first event before the tip reports) counts as half.
 */
export function penPressure(e: { pointerType: string; pressure: number }): number {
  if (e.pointerType !== 'pen') return 1;
  return e.pressure > 0 ? e.pressure : 0.5;
}

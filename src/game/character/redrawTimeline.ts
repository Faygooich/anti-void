/**
 * «Перерисовка», the way a Матия is put on in a game: the pen crosses the old one out with a
 * scribble, she fades under it, then the pen sketches the new one part by part and she shows
 * through the lines. Only times here, in seconds; RedrawFx draws them.
 */

export const REDRAW_TIMES = {
  /** The scribble runs from the top of the old figure to her feet. */
  scribble: 0.6,
  /** The old one fades out, starting a little before the scribble is done. */
  oldFadeFrom: 0.48,
  oldFade: 0.28,
  /** The scribble fades away once she is gone. */
  scribbleFade: 0.32,
  /** The sketch starts this long after the swap. */
  sketchDelay: 0.06,
  /** The pen round the new one's outline (one line; a figure in pieces has a line per piece). */
  stroke: 0.62,
  strokeGap: 0.12,
  /** The new one shows through the line, a little before it is done. */
  newFadeLead: 0.12,
  newFade: 0.34,
  /** The line fades away after it is done. */
  sketchFade: 0.36,
} as const;

/** Where the drawing is at time `t`. Progress values are 0..1. */
export interface RedrawFrame {
  /** How much of the scribble is drawn, and how strong it is. */
  scribble: number;
  scribbleAlpha: number;
  /** The old Матия (before the swap) or the new one (after it). */
  figureAlpha: number;
  swapped: boolean;
  /** How much of each sketch line is drawn (one per piece of the outline). */
  sketch: number[];
  sketchAlpha: number;
  done: boolean;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Ease-in-out, like the pen speeding up and slowing down at the ends of a line. */
const ease = (v: number) => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};

/** When the old one is gone and the new one is put in her place. */
export function redrawSwapAt(): number {
  return REDRAW_TIMES.oldFadeFrom + REDRAW_TIMES.oldFade;
}

/** How long the whole drawing takes with `lines` sketch lines. */
export function redrawDuration(lines: number): number {
  return sketchEnd(lines) + REDRAW_TIMES.sketchFade;
}

function sketchEnd(lines: number): number {
  const T = REDRAW_TIMES;
  return redrawSwapAt() + T.sketchDelay + Math.max(0, lines - 1) * T.strokeGap + T.stroke;
}

export function redrawFrame(t: number, lines: number): RedrawFrame {
  const T = REDRAW_TIMES;
  const swapAt = redrawSwapAt();
  const swapped = t >= swapAt;
  const end = sketchEnd(lines);
  const sketchFrom = swapAt + T.sketchDelay;
  const newFrom = end - T.newFadeLead;
  return {
    scribble: ease(t / T.scribble),
    scribbleAlpha: 1 - clamp01((t - swapAt) / T.scribbleFade),
    figureAlpha: swapped ? ease((t - newFrom) / T.newFade) : 1 - clamp01((t - T.oldFadeFrom) / T.oldFade),
    swapped,
    sketch: Array.from({ length: lines }, (_, i) => ease((t - sketchFrom - i * T.strokeGap) / T.stroke)),
    sketchAlpha: 1 - clamp01((t - end) / T.sketchFade),
    done: t >= end + T.sketchFade,
  };
}

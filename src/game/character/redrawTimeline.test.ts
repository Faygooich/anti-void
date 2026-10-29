import { describe, expect, it } from 'vitest';
import { redrawDuration, redrawFrame, redrawSwapAt } from './redrawTimeline';

describe('«Перерисовка» timeline', () => {
  it('crosses the old one out, then swaps once she is gone', () => {
    const start = redrawFrame(0, 7);
    expect(start).toMatchObject({ scribble: 0, figureAlpha: 1, swapped: false, done: false });
    const before = redrawFrame(redrawSwapAt() - 0.001, 7);
    expect(before.swapped).toBe(false);
    expect(before.scribble).toBe(1);
    expect(before.figureAlpha).toBeLessThan(0.05);
    const after = redrawFrame(redrawSwapAt(), 7);
    expect(after.swapped).toBe(true);
    expect(after.figureAlpha).toBe(0);
  });

  it('sketches the outline (a second piece after the first), then the new one shows and the lines go', () => {
    const t = redrawSwapAt() + 0.2;
    const f = redrawFrame(t, 2);
    expect(f.sketch[0]).toBeGreaterThan(f.sketch[1]!);
    expect(f.sketch[0]).toBeGreaterThan(0);
    const end = redrawFrame(redrawDuration(2), 2);
    expect(end.done).toBe(true);
    expect(end.figureAlpha).toBe(1);
    expect(end.sketch.every((s) => s === 1)).toBe(true);
    expect(end.sketchAlpha).toBeCloseTo(0, 9);
  });

  it('takes under two seconds', () => {
    expect(redrawDuration(1)).toBeGreaterThan(1.4);
    expect(redrawDuration(1)).toBeLessThan(2);
  });
});

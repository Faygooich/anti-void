import { describe, expect, it } from 'vitest';
import { penLoop, traceOutlines } from './silhouette';

/** A mask from rows of '#' (inside) and '.' (outside). */
function mask(rows: string[]): { m: Uint8Array; w: number; h: number } {
  const w = rows[0]!.length;
  const h = rows.length;
  const m = new Uint8Array(w * h);
  rows.forEach((r, y) => [...r].forEach((c, x) => (m[y * w + x] = c === '#' ? 1 : 0)));
  return { m, w, h };
}

describe('silhouette', () => {
  it('goes round the merged shape once: a head on a body is one loop', () => {
    const { m, w, h } = mask([
      '..........',
      '...####...',
      '...####...',
      '....##....',
      '.########.',
      '.########.',
      '.##....##.',
      '.##....##.',
      '..........',
    ]);
    const loops = traceOutlines(m, w, h, 1);
    expect(loops).toHaveLength(1);
    const loop = loops[0]!;
    // Every inside cell that touches the outside is on the loop, and nothing outside is.
    for (const [x, y] of loop) expect(m[y * w + x]).toBe(1);
    const edge = (x: number, y: number) => m[y * w + x] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !m[(y + dy!) * w + x + dx!]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (edge(x, y)) expect(loop.some(([a, b]) => a === x && b === y)).toBe(true);
  });

  it('keeps apart blobs apart, biggest first, and drops specks', () => {
    const { m, w, h } = mask(['#.....', '..###.', '..###.', '..###.', '#.....']);
    const loops = traceOutlines(m, w, h, 3);
    expect(loops).toHaveLength(1);
    expect(loops[0]!.length).toBe(8);
  });

  it('a pen loop starts at the top and runs a little past its start', () => {
    const square: [number, number][] = [];
    for (let i = 0; i < 10; i++) square.push([i, 0]);
    for (let i = 0; i < 10; i++) square.push([10, i]);
    for (let i = 10; i > 0; i--) square.push([i, 10]);
    for (let i = 10; i > 0; i--) square.push([0, i]);
    const pen = penLoop(square, 2);
    expect(pen[0]![1]).toBeLessThan(1.5);
    expect(pen.length).toBeGreaterThan(square.length / 2);
  });
});

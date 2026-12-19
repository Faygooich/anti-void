import { describe, expect, it } from 'vitest';
import { hashSeed, outlinePath, stairPath, stairPoints, tracePath } from './handDrawn';

/** Every "x y" pair of a path's numbers: anchors and control points alike. */
function points(d: string): { x: number; y: number }[] {
  const nums = d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push({ x: nums[i]!, y: nums[i + 1]! });
  return out;
}

describe('outlinePath', () => {
  it('is the same for the same size and seed, and differs between seeds', () => {
    const a = outlinePath({ w: 320, h: 56, radius: 999, seed: 'a' });
    expect(outlinePath({ w: 320, h: 56, radius: 999, seed: 'a' })).toBe(a);
    expect(outlinePath({ w: 320, h: 56, radius: 999, seed: 'b' })).not.toBe(a);
  });

  it('is a closed path of finite numbers kept inside its box', () => {
    for (const [w, h, radius] of [
      [320, 56, 999],
      [320, 181, 36],
      [100, 37, 999],
      [24, 24, 12],
      [800, 600, 20],
    ] as const) {
      for (const seed of ['x', 'y', 'z', 'q']) {
        const d = outlinePath({ w, h, radius, seed });
        expect(d.startsWith('M')).toBe(true);
        expect(d.endsWith('Z')).toBe(true);
        for (const p of points(d)) {
          expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
          // Control points may swing a hair past an anchor, and the line's slip at its start a little more.
          expect(p.x).toBeGreaterThanOrEqual(-2);
          expect(p.y).toBeGreaterThanOrEqual(-2);
          expect(p.x).toBeLessThanOrEqual(w + 2);
          expect(p.y).toBeLessThanOrEqual(h + 2);
        }
      }
    }
  });

  it('starts the line, and so misses its own start, in a different place for every shape', () => {
    const starts = Array.from({ length: 40 }, (_, i) => {
      const m = outlinePath({ w: 320, h: 56, radius: 999, seed: `button-${i}` }).match(/^M(-?[\d.]+) (-?[\d.]+)/)!;
      return { x: Number(m[1]), y: Number(m[2]) };
    });
    // Not all at the right edge's middle, as when every shape began there: spread over the whole outline.
    expect(starts.filter((p) => p.x < 160).length).toBeGreaterThan(8);
    expect(starts.filter((p) => p.x >= 160).length).toBeGreaterThan(8);
    expect(new Set(starts.map((p) => `${Math.round(p.x / 15)},${Math.round(p.y / 10)}`)).size).toBeGreaterThan(15);
  });

  it('draws nothing in a box too small to hold a shape', () => {
    expect(outlinePath({ w: 6, h: 6, radius: 3, seed: 1 })).toBe('');
    expect(outlinePath({ w: 0, h: 0, radius: 3, seed: 1 })).toBe('');
  });

  it('survives a zero radius and a pill', () => {
    expect(outlinePath({ w: 100, h: 40, radius: 0, seed: 's' })).toMatch(/^M.*Z$/);
    expect(outlinePath({ w: 100, h: 40, radius: 1000, seed: 's' })).toMatch(/^M.*Z$/);
  });

  it('hashes a seed to a stable number', () => {
    expect(hashSeed('home-play')).toBe(hashSeed('home-play'));
    expect(hashSeed('home-play')).not.toBe(hashSeed('home-join'));
  });
});

describe('tracePath', () => {
  it('draws an outline onto a canvas path, scaled and moved', () => {
    const calls: string[] = [];
    const sink = {
      moveTo: (x: number, y: number) => calls.push(`M${x},${y}`),
      lineTo: (x: number, y: number) => calls.push(`L${x},${y}`),
      quadraticCurveTo: (...a: number[]) => calls.push(`Q${a.join(',')}`),
      bezierCurveTo: (...a: number[]) => calls.push(`C${a.join(',')}`),
      closePath: () => calls.push('Z'),
    };
    tracePath(sink, 'M1 2C3 4 5 6 7 8L-1.5 0.5Q1 1 2 2Z', 2, 10, 20);
    expect(calls).toEqual(['M12,24', 'C16,28,20,32,24,36', 'L7,21', 'Q12,22,14,24', 'Z']);
  });
  it('takes every command of a real outline', () => {
    const d = outlinePath({ w: 120, h: 60, radius: 14, seed: 'trace' });
    let moves = 0;
    let curves = 0;
    let closed = 0;
    tracePath({ moveTo: () => moves++, lineTo: () => undefined, quadraticCurveTo: () => undefined, bezierCurveTo: () => curves++, closePath: () => closed++ }, d);
    expect(moves).toBe(1);
    expect(curves).toBe((d.match(/C/g) ?? []).length);
    expect(closed).toBe(1);
  });
});

describe('stairPoints', () => {
  it('steps every corner two cells in and stays in its box', () => {
    const pts = stairPoints(0, 0, 100, 60, 4);
    expect(pts).toHaveLength(20);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(60);
    }
    // Each move goes straight across or straight down: a pixel line.
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[i]!, pts[(i + 1) % pts.length]!];
      expect(a[0] === b[0] || a[1] === b[1]).toBe(true);
    }
    expect(pts).not.toContainEqual([0, 0]);
    expect(stairPath(0, 0, 100, 60, 4)).toMatch(/^M8 0L92 0.*Z$/);
  });
});

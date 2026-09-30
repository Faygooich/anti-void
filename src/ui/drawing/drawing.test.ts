import { describe, expect, it } from 'vitest';
import { brushWidth, penPressure } from './brushes';
import { SnapshotHistory } from './history';
import { isBlank, Stabilizer, StrokePath, type StrokePoint } from './stroke';

const pt = (x: number, y: number, p = 1): StrokePoint => ({ x, y, p });

describe('SnapshotHistory', () => {
  it('undoes and redoes in order', () => {
    const h = new SnapshotHistory<number>(30);
    let v = 0;
    for (let i = 1; i <= 3; i++) {
      h.push(v);
      v = i;
    }
    v = h.undo(v)!;
    expect(v).toBe(2);
    v = h.undo(v)!;
    expect(v).toBe(1);
    v = h.redo(v)!;
    expect(v).toBe(2);
    expect(h.canRedo).toBe(true);
  });

  it('forgets what was undone once something new is done', () => {
    const h = new SnapshotHistory<number>(30);
    h.push(0);
    h.undo(1);
    h.push(0);
    expect(h.canRedo).toBe(false);
  });

  it('keeps only the last `limit` steps', () => {
    const h = new SnapshotHistory<number>(30);
    for (let i = 0; i < 40; i++) h.push(i);
    let v = 40;
    let steps = 0;
    for (let next = h.undo(v); next !== null; next = h.undo(v)) {
      v = next;
      steps++;
    }
    expect(steps).toBe(30);
    expect(v).toBe(10);
  });
});

describe('Stabilizer', () => {
  it('passes points through when off', () => {
    const s = new Stabilizer('off', 5);
    s.start(pt(0, 0));
    expect(s.add(pt(3, 4))).toEqual(pt(3, 4));
    expect(s.finish(pt(3, 4))).toBeNull();
  });

  it('trails a little on light and catches up at the end', () => {
    const s = new Stabilizer('light', 5);
    s.start(pt(0, 0));
    const a = s.add(pt(10, 0))!;
    expect(a.x).toBeGreaterThan(0);
    expect(a.x).toBeLessThan(10);
    expect(s.finish(pt(10, 0))).toEqual(pt(10, 0));
  });

  it('holds still on the rope until the pointer pulls it', () => {
    const s = new Stabilizer('strong', 5);
    s.start(pt(0, 0));
    expect(s.add(pt(3, 4))).toBeNull();
    const a = s.add(pt(10, 0))!;
    expect(a.x).toBeCloseTo(5);
    expect(a.y).toBeCloseTo(0);
    expect(s.finish(pt(10, 0))).toBeNull();
  });
});

describe('StrokePath', () => {
  const run = (curves: boolean, pts: StrokePoint[]) => {
    const path = new StrokePath(curves);
    const out = pts.flatMap((p) => path.add(p));
    return [...out, ...path.end()];
  };

  it('starts with a dot and ends on the last point', () => {
    for (const curves of [true, false]) {
      const out = run(curves, [pt(0, 0), pt(10, 0), pt(10, 10), pt(20, 10)]);
      expect(out[0]).toEqual(pt(0, 0));
      expect(out[out.length - 1]!.x).toBeCloseTo(20);
      expect(out[out.length - 1]!.y).toBeCloseTo(10);
    }
  });

  it('samples closely, with no gaps to fill with a straight chord', () => {
    const out = run(true, [pt(0, 0), pt(30, 0), pt(30, 30), pt(0, 30)]);
    for (let i = 1; i < out.length; i++) expect(Math.hypot(out[i]!.x - out[i - 1]!.x, out[i]!.y - out[i - 1]!.y)).toBeLessThan(1);
  });

  it('rounds a corner off with curves and keeps it without', () => {
    const corner = (curves: boolean) => run(curves, [pt(0, 0), pt(20, 0), pt(20, 20)]).some((s) => Math.abs(s.x - 20) < 0.01 && Math.abs(s.y) < 0.01);
    expect(corner(false)).toBe(true);
    expect(corner(true)).toBe(false);
  });

  it('fades the pressure along the way', () => {
    const out = run(false, [pt(0, 0, 0), pt(10, 0, 1)]);
    const ps = out.map((s) => s.p);
    expect(ps).toEqual([...ps].sort((a, b) => a - b));
  });
});

describe('brushes', () => {
  it('a light pen touch draws the pencil thinner, a mouse full width', () => {
    expect(brushWidth('pencil', 8, 1)).toBe(8);
    expect(brushWidth('pencil', 8, 0)).toBe(2);
    expect(penPressure({ pointerType: 'mouse', pressure: 0.5 })).toBe(1);
    expect(penPressure({ pointerType: 'touch', pressure: 0 })).toBe(1);
    expect(penPressure({ pointerType: 'pen', pressure: 0.3 })).toBe(0.3);
  });
});

describe('isBlank', () => {
  it('tells an empty buffer from one with a single visible pixel', () => {
    const data = new Uint8ClampedArray(4 * 16);
    expect(isBlank(data)).toBe(true);
    data[4 * 9 + 3] = 1;
    expect(isBlank(data)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { brushFlow, brushWidth, penErases, penPressure, TOOLS } from './brushes';
import { digitOpacity, snapLine, squareUp, stepSize, TOOL_KEYS, toolKeyLabel } from './keys';
import { clampView, zoomAt } from './zoom';
import { hexToHsv, hsvToHex, parseHex } from './color';
import { floodMask, grow } from './fill';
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

  it('each brush answers the pen its own way', () => {
    expect(brushWidth('marker', 10, 0.1)).toBe(10);
    expect(brushWidth('pixel', 3, 0.1)).toBe(3);
    expect(brushWidth('soft', 10, 0)).toBeLessThan(10);
    expect(brushFlow('soft', 0.1)).toBeLessThan(brushFlow('soft', 1));
    expect(brushFlow('pencil', 0.1)).toBe(1);
  });

  it('the eraser end of a pen erases', () => {
    expect(penErases({ pointerType: 'pen', buttons: 32, button: -1 })).toBe(true);
    expect(penErases({ pointerType: 'pen', buttons: 1, button: 0 })).toBe(false);
    expect(penErases({ pointerType: 'mouse', buttons: 32, button: 5 })).toBe(false);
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

describe('floodMask', () => {
  /** A 6×5 sheet with a closed square ring of ink (x/y 1…4 by 1…3). */
  const ring = () => {
    const w = 6;
    const h = 5;
    const data = new Uint8ClampedArray(w * h * 4);
    const ink = (x: number, y: number) => data.set([0, 0, 0, 255], (y * w + x) * 4);
    for (let x = 1; x <= 4; x++) {
      ink(x, 1);
      ink(x, 3);
    }
    ink(1, 2);
    ink(4, 2);
    return { data, w, h };
  };

  it('fills inside a closed line and stops at it', () => {
    const { data, w, h } = ring();
    const m = floodMask(data, w, h, 2, 2);
    expect([...m].reduce((a, b) => a + b, 0)).toBe(2);
    expect(m[2 * w + 2]).toBe(1);
    expect(m[2 * w + 3]).toBe(1);
  });

  it('fills everything around from outside, and grows under the line by one pixel', () => {
    const { data, w, h } = ring();
    const m = floodMask(data, w, h, 0, 0);
    expect([...m].reduce((a, b) => a + b, 0)).toBe(w * h - 10 - 2);
    const g = grow(m, w, h);
    expect(g[1 * w + 1]).toBe(1);
    expect(g[2 * w + 2]).toBe(0);
  });

  it('does nothing off the canvas', () => {
    const { data, w, h } = ring();
    expect([...floodMask(data, w, h, -1, 2)].some((v) => v)).toBe(false);
  });
});

describe('colours', () => {
  it('goes to HSV and back', () => {
    for (const hex of ['#2c2a27', '#e8594a', '#5aa9e6', '#ffffff', '#000000']) expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  });

  it('reads typed colours', () => {
    expect(parseHex('fa0')).toBe('#ffaa00');
    expect(parseHex(' #3F9B6B ')).toBe('#3f9b6b');
    expect(parseHex('#12345')).toBeNull();
  });
});

describe('keys', () => {
  it('steps the size finer while it is small and stays in range', () => {
    expect(stepSize(4, true)).toBe(5);
    expect(stepSize(10, true)).toBe(12);
    expect(stepSize(12, false)).toBe(10);
    expect(stepSize(10, false)).toBe(9);
    expect(stepSize(40, true)).toBe(40);
    expect(stepSize(1, false)).toBe(1);
  });

  it('digits set the opacity: 1 is 10 %, 0 is 100 %', () => {
    expect(digitOpacity('Digit1')).toBe(0.1);
    expect(digitOpacity('Numpad5')).toBe(0.5);
    expect(digitOpacity('Digit0')).toBe(1);
    expect(digitOpacity('KeyA')).toBeNull();
  });

  it('names each tool by its key', () => {
    expect(toolKeyLabel('pencil')).toBe('B');
    expect(toolKeyLabel('picker')).toBe('I');
    expect(new Set(Object.values(TOOL_KEYS)).size).toBe(TOOLS.length);
  });

  it('Shift turns a line to 45° steps and a box square', () => {
    const l = snapLine(pt(0, 0), pt(10, 2));
    expect(l.y).toBeCloseTo(0);
    expect(l.x).toBeCloseTo(Math.hypot(10, 2));
    const d = snapLine(pt(0, 0), pt(10, 9));
    expect(d.x).toBeCloseTo(d.y);
    expect(squareUp(pt(0, 0), pt(10, -4))).toEqual(pt(10, -10));
  });
});

describe('zoom', () => {
  it('keeps the point under the pointer where it is', () => {
    const v = zoomAt({ zoom: 1, x: 0, y: 0 }, 2, 100, 50);
    // A point 100 px right of the middle was at canvas offset 100; after zooming it is still under the pointer.
    expect((100 - v.x) / v.zoom).toBeCloseTo(100);
    expect(v.zoom).toBe(2);
  });

  it('stays between fitted and 800 %, and comes back to the middle when fitted', () => {
    expect(zoomAt({ zoom: 6, x: 0, y: 0 }, 4, 0, 0).zoom).toBe(8);
    expect(clampView(zoomAt({ zoom: 2, x: 30, y: 30 }, 0.1, 0, 0), 100, 100)).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(clampView({ zoom: 2, x: 500, y: -500 }, 100, 60)).toEqual({ zoom: 2, x: 100, y: -60 });
  });
});

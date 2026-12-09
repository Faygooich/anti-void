import { gifDelay, sheetCell, sheetOf } from './exportFrames';
import { describe, expect, it } from 'vitest';
import { brushFlow, brushWidth, isBounce, penErases, penPressure, PressureTracker, TOOLS } from './brushes';
import { digitOpacity, snapLine, squareUp, stepSize, TOOL_KEYS, toolKeyLabel } from './keys';
import { checkSize, clampView, gridShown, WHEEL_NOTCH, zoomAt, zoomMax } from './zoom';
import { hexToHsv, hsvToHex, parseHex } from './color';
import { floodMask, grow } from './fill';
import { History } from './history';
import { BLEND_MODES, BLEND_OP, buildGroups, DrawingModel, newLayer } from './model';
import { isBlank, Stabilizer, StrokePath, type StrokePoint } from './stroke';

const pt = (x: number, y: number, p = 1): StrokePoint => ({ x, y, p });

/** A history over a number: each step sets it, and undo puts the old value back. */
function counter(h: History) {
  const box = { v: 0 };
  const set = (to: number, key: string | null = null, at = 0, bytes = 10) => {
    const from = box.v;
    box.v = to;
    h.push({ bytes, undo: () => (box.v = from), redo: () => (box.v = to) }, key, at);
  };
  return { box, set };
}

describe('History', () => {
  it('undoes and redoes in order', () => {
    const h = new History();
    const { box, set } = counter(h);
    set(1);
    set(2);
    set(3);
    h.undo();
    expect(box.v).toBe(2);
    h.undo();
    expect(box.v).toBe(1);
    h.redo();
    expect(box.v).toBe(2);
    expect(h.canRedo).toBe(true);
  });

  it('forgets what was undone once something new is done', () => {
    const h = new History();
    const { set } = counter(h);
    set(1);
    h.undo();
    set(5);
    expect(h.canRedo).toBe(false);
  });

  it('drops the oldest steps past its memory, keeping a few last ones', () => {
    const h = new History({ budget: 100, minSteps: 3, maxSteps: 300 });
    const { set } = counter(h);
    for (let i = 1; i <= 40; i++) set(i);
    expect(h.steps).toBe(10);
    expect(h.bytes).toBeLessThanOrEqual(100);
    const big = new History({ budget: 100, minSteps: 3, maxSteps: 300 });
    const b = counter(big);
    for (let i = 1; i <= 5; i++) b.set(i, null, 0, 1000);
    expect(big.steps).toBe(3);
  });

  it('folds a quick run of the same edit into one step', () => {
    const h = new History();
    const { box, set } = counter(h);
    set(1, 'slider', 0);
    set(2, 'slider', 400);
    set(3, 'slider', 800);
    set(4, 'slider', 2500);
    expect(h.steps).toBe(2);
    h.undo();
    h.undo();
    expect(box.v).toBe(0);
  });
});

describe('layers', () => {
  const fake = () => {
    let n = 0;
    return new DrawingModel<{ n: number }>(
      () => ({ n: ++n }),
      (c) => ({ n: c.n + 1000 }),
    );
  };

  it('gathers clipped layers onto the one under them', () => {
    const ls = [newLayer('a', { clip: true }), newLayer('b'), newLayer('c', { clip: true }), newLayer('d', { clip: true }), newLayer('e')];
    const g = buildGroups(ls);
    expect(g.map((x) => [x.base.name, x.clipped.map((c) => c.name)])).toEqual([
      ['a', []],
      ['b', ['c', 'd']],
      ['e', []],
    ]);
  });

  it('knows a canvas operation for every blend mode', () => {
    for (const m of BLEND_MODES) expect(BLEND_OP[m]).toBeTruthy();
    expect(BLEND_OP.add).toBe('lighter');
  });

  it('makes a cel only when painted, and a duplicated frame shares it until painted', () => {
    const m = fake();
    const { layer, frame } = m.active;
    expect(m.cel(layer, frame)).toBeNull();
    const c = m.writable(layer, frame);
    const copy = m.duplicateFrame(frame)!;
    expect(m.cel(layer, copy)).toBe(c);
    const own = m.writable(layer, copy);
    expect(own).not.toBe(c);
    expect(m.writable(layer, frame)).toBe(c);
  });

  it('takes a layer out with its cels and puts it back', () => {
    const m = fake();
    const first = m.active.layer;
    const top = newLayer('top');
    m.insertLayer(top, 1);
    const c = m.writable(top.id, m.active.frame);
    const r = m.removeLayer(top.id)!;
    expect(m.layers.map((l) => l.id)).toEqual([first]);
    expect(m.removeLayer(first)).toBeNull();
    m.restoreLayer(r);
    expect(m.layers.map((l) => l.name)).toEqual(['Layer 1', 'top']);
    expect(m.cel(top.id, m.active.frame)).toBe(c);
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

  it('keeps the pressure it had when the light line catches up at the lift', () => {
    const s = new Stabilizer('light', 5);
    s.start(pt(0, 0, 0.2));
    s.add(pt(10, 0, 0.2));
    const end = s.finish(pt(12, 0, 0.5))!;
    expect(end.x).toBe(12);
    expect(end.p).toBeCloseTo(0.2);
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
    expect(brushWidth('pixel', 3, 0.1)).toBe(3);
    expect(brushWidth('soft', 10, 0)).toBeLessThan(10);
    expect(brushFlow('soft', 0.1)).toBeLessThan(brushFlow('soft', 1));
    expect(brushFlow('pencil', 0.1)).toBe(1);
  });

  it('a pen lifting (pressure 0) keeps the stroke’s last pressure', () => {
    const t = new PressureTracker();
    expect(t.read({ pointerType: 'pen', pressure: 0 })).toBe(0.5);
    expect(t.read({ pointerType: 'pen', pressure: 0.2 })).toBe(0.2);
    expect(t.read({ pointerType: 'pen', pressure: 0 })).toBe(0.2);
    expect(t.read({ pointerType: 'mouse', pressure: 0 })).toBe(1);
    t.reset();
    expect(t.read({ pointerType: 'pen', pressure: 0 })).toBe(0.5);
  });

  it('a tap right where a stroke just ended is the pen bouncing', () => {
    const end = { x: 10, y: 10, at: 1000 };
    expect(isBounce(end, { x: 12, y: 11, at: 1050 })).toBe(true);
    expect(isBounce(end, { x: 40, y: 10, at: 1050 })).toBe(false);
    expect(isBounce(end, { x: 10, y: 10, at: 1400 })).toBe(false);
    expect(isBounce(null, { x: 10, y: 10, at: 1050 })).toBe(false);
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
    expect(toolKeyLabel('brush')).toBe('B');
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

  it('lets a big canvas in until a pixel is 32 screen px, a small one still to 800 %', () => {
    // 200 pixels fitted into 320 px: 1.6 px each, so 20x makes 32.
    expect(zoomMax(320, 200)).toBe(20);
    expect(zoomAt({ zoom: 10, x: 0, y: 0 }, 4, 0, 0, zoomMax(320, 200)).zoom).toBe(20);
    expect(zoomMax(640, 40)).toBe(8);
  });

  it('shows the pixel grid only at the closest zoom and a wheel notch short of it', () => {
    expect(gridShown(20, 20)).toBe(true);
    expect(gridShown(20 / WHEEL_NOTCH, 20)).toBe(true);
    expect(gridShown(20 / WHEEL_NOTCH / WHEEL_NOTCH, 20)).toBe(false);
    expect(gridShown(8, 8)).toBe(true);
    expect(gridShown(6.887, 8)).toBe(true);
    expect(gridShown(5.9, 8)).toBe(false);
  });

  it('makes the checks 16 canvas px from 64, 8 from 32, 4 below', () => {
    expect(checkSize(400, 400)).toBe(16);
    expect(checkSize(64, 200)).toBe(16);
    expect(checkSize(63, 63)).toBe(8);
    expect(checkSize(32, 32)).toBe(8);
    expect(checkSize(31, 100)).toBe(4);
  });
});

describe('frames out', () => {
  it('a GIF frame lasts 1/fps, in whole hundredths, never under 20 ms', () => {
    expect(gifDelay(8)).toBe(130);
    expect(gifDelay(10)).toBe(100);
    expect(gifDelay(30)).toBe(30);
    expect(gifDelay(100)).toBe(20);
    expect(gifDelay(0)).toBe(1000);
  });
  it('a strip of frames lies side by side or top to bottom', () => {
    expect(sheetOf(4, 50, 30, false)).toEqual({ w: 200, h: 30 });
    expect(sheetOf(4, 50, 30, true)).toEqual({ w: 50, h: 120 });
    expect(sheetCell(2, 50, 30, false)).toEqual({ x: 100, y: 0 });
    expect(sheetCell(2, 50, 30, true)).toEqual({ x: 0, y: 60 });
  });
});

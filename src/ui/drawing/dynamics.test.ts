import { describe, expect, it } from 'vitest';
import { DYNAMICS_DEFAULTS, fakePressure, flowShare, kindOf, OWN_PRESET_MAX, readDynamics, readOwnPresets, speedShare, TAPER_TIP, taperShare, widthShare } from './dynamics';
import { brushFlow, brushWidth } from './brushes';
import { activePreset, readSettings } from './settings';

describe('brush dynamics', () => {
  it('settings saved before the ⚙ cards come as the brushes did', () => {
    expect(readDynamics(undefined)).toEqual(DYNAMICS_DEFAULTS);
    // Saved before there was a pen: the pencil's settings were the pen's, and the pencil comes anew.
    const d = readDynamics({ pencil: { taperStart: 0.2, minSize: 7, fakePressure: 'yes' }, soft: { spacing: 0 } });
    expect(d.pen.taperStart).toBe(0.2);
    expect(d.pen.minSize).toBe(DYNAMICS_DEFAULTS.pen.minSize);
    expect(d.pen.fakePressure).toBe(true);
    expect(d.pencil).toEqual(DYNAMICS_DEFAULTS.pencil);
    // Saved with a pen: each keeps its own.
    const both = readDynamics({ pen: { taperStart: 0.1 }, pencil: { taperStart: 0.3 } });
    expect([both.pen.taperStart, both.pencil.taperStart]).toEqual([0.1, 0.3]);
    // Dabs never pile onto one spot.
    expect(d.soft.spacing).toBeGreaterThanOrEqual(0.05);
  });

  it('with a pen the brushes keep the widths and flow they had', () => {
    for (const p of [0, 0.3, 1]) {
      expect(8 * widthShare(DYNAMICS_DEFAULTS.pen, p, 0)).toBeCloseTo(brushWidth('pencil', 8, p));
      // The pencil keeps one width.
      expect(widthShare(DYNAMICS_DEFAULTS.pencil, p, 1)).toBe(1);
      expect(10 * widthShare(DYNAMICS_DEFAULTS.soft, p, 0)).toBeCloseTo(brushWidth('soft', 10, p));
      expect(flowShare(DYNAMICS_DEFAULTS.soft, p)).toBeCloseTo(brushFlow('soft', p));
    }
  });

  it('the width stays between the min. size and the full size', () => {
    const d = { ...DYNAMICS_DEFAULTS.pen, minSize: 0.3, speedSize: 1 };
    for (const p of [0, 0.5, 1]) for (const v of [0, 0.5, 1]) {
      const w = widthShare(d, p, v);
      expect(w).toBeGreaterThanOrEqual(0.3);
      expect(w).toBeLessThanOrEqual(1);
    }
    expect(widthShare(d, 1, 0)).toBe(1);
  });

  it('the fake pressure is full when slow and lighter when fast', () => {
    expect(fakePressure(speedShare(0))).toBe(1);
    expect(fakePressure(speedShare(100))).toBeGreaterThan(0);
    expect(fakePressure(speedShare(2))).toBeLessThan(fakePressure(speedShare(1)));
  });

  it('a taper grows from its tip and shrinks to the end, evenly', () => {
    const along = Array.from({ length: 21 }, (_, i) => taperShare(i * 5, 100, 30, 30));
    expect(along[0]).toBeCloseTo(TAPER_TIP);
    expect(along[20]).toBeCloseTo(TAPER_TIP);
    expect(along[10]).toBe(1);
    for (let i = 1; i <= 10; i++) expect(along[i]!).toBeGreaterThanOrEqual(along[i - 1]!);
    for (let i = 11; i <= 20; i++) expect(along[i]!).toBeLessThanOrEqual(along[i - 1]!);
    // No end: only the start thins.
    expect(taperShare(95, Infinity, 30, 30)).toBe(1);
    // The start stays as it was drawn however long the line grows; only the last `end` px change.
    expect(taperShare(10, 200, 30, 30)).toBe(taperShare(10, 1000, 30, 30));
    expect(taperShare(150, 200, 30, 30)).toBe(1);
    // The end's depth: how thin its tip gets.
    expect(taperShare(100, 100, 0, 30, 0.5)).toBeCloseTo(1 - 0.5 * (1 - TAPER_TIP));
    expect(taperShare(100, 100, 0, 30, 0)).toBe(1);
  });

  it('the pencil, the marker or the soft brush in use comes back as «Кисть» with that preset (the pencil and the marker of then as the pen) and its size', () => {
    const s = readSettings({ tool: 'marker', tools: { marker: { size: 14, opacity: 0.5 }, pencil: { size: 3, opacity: 1 } } });
    expect(s.tool).toBe('brush');
    expect(s.preset).toBe('pen');
    expect(readSettings({ preset: 'pencil' }).preset).toBe('pen');
    expect(readSettings({ preset: 'pencil', dynamics: { pen: {} } }).preset).toBe('pencil');
    expect(readSettings({ tool: 'soft' }).preset).toBe('soft');
    expect(s.tools.brush).toEqual({ size: 14, opacity: 0.5 });
    expect(readSettings({ tool: 'line', tools: { pencil: { size: 3, opacity: 1 } } })).toMatchObject({ tool: 'line', preset: 'pen', tools: { brush: { size: 3, opacity: 1 } } });
  });

  it("own presets are kept safe: named, own ids, no twins, at most ${OWN_PRESET_MAX}", () => {
    const good = { id: 'own:a', name: '  Тушь ', kind: 'soft', dynamics: { taperStart: 0.9 } };
    const own = readOwnPresets([good, good, { id: 'pencil', name: 'x' }, { id: 'own:b', name: ' ' }, null, ...Array.from({ length: 30 }, (_, i) => ({ id: `own:${i}`, name: `n${i}` }))]);
    expect(own).toHaveLength(OWN_PRESET_MAX);
    expect(own[0]).toMatchObject({ id: 'own:a', name: 'Тушь' });
    expect(own[0]!.dynamics.taperStart).toBe(0.9);
    expect(own[0]!.dynamics.hardness).toBe(DYNAMICS_DEFAULTS.soft.hardness);
    expect(kindOf(own[1]!.dynamics)).toBe('hard');
    // Every ready preset is what it says it is.
    expect([kindOf(DYNAMICS_DEFAULTS.pen), kindOf(DYNAMICS_DEFAULTS.pencil), kindOf(DYNAMICS_DEFAULTS.soft)]).toEqual(['hard', 'hard', 'soft']);
    // A preset that went missing gives way to the pen.
    expect(activePreset(readSettings({ preset: 'own:gone' })).id).toBe('pen');
    expect(activePreset(readSettings({ preset: 'own:a', ownPresets: [good] }))).toMatchObject({ name: 'Тушь', kind: 'soft', own: true });
  });
});

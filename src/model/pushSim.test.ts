import { describe, expect, it } from 'vitest';
import { stepPushed, type PushedBody } from './pushSim';

const clamp = (v: number, r: number) => Math.min(5 - r, Math.max(r - 5, v));
const keep = (x: number, z: number, r: number) => ({ x: clamp(x, r), z: clamp(z, r) });
const body = (x: number, more: Partial<PushedBody> = {}): PushedBody => ({ x, z: 0, vx: 0, vz: 0, r: 0.5, lo: 0, hi: 1, heavy: false, active: false, ...more });
const run = (bodies: PushedBody[], ticks = 1) => {
  for (let i = 0; i < ticks; i++) stepPushed(bodies, 0.1, keep, 0.6);
};
const gap = (a: PushedBody, b: PushedBody) => Math.hypot(b.x - a.x, b.z - a.z) - a.r - b.r;

describe('pushed things', () => {
  it('knock each other on instead of passing through', () => {
    const a = body(-1.2, { vx: 6, active: true });
    const b = body(0);
    run([a, b], 3);
    expect(gap(a, b)).toBeGreaterThan(-1e-3);
    expect(b.vx).toBeGreaterThan(a.vx);
    expect(a.x).toBeLessThan(b.x);
  });

  it('a fast small one does not jump through', () => {
    const a = body(-1, { vx: 6, r: 0.15, active: true });
    const b = body(-0.5, { r: 0.15 });
    stepPushed([a, b], 0.25, keep, 0.6);
    expect(a.x).toBeLessThan(b.x);
  });

  it('against a wall they stay apart', () => {
    for (const heavy of [false, true]) {
      const a = body(3, { vx: 3, heavy, active: true });
      const b = body(4.5, { heavy });
      run([a, b], 5);
      expect(gap(a, b)).toBeGreaterThan(-1e-3);
      expect(b.x).toBeLessThanOrEqual(4.5);
    }
  });

  it('merged ones come apart once pushed', () => {
    const a = body(0, { active: true });
    const b = body(0);
    run([a, b]);
    expect(gap(a, b)).toBeGreaterThan(-1e-3);
  });

  it('resting ones and ones at other heights are left alone', () => {
    const a = body(0);
    const b = body(0.2);
    const c = body(0, { lo: 1, hi: 2, vz: 1, active: true });
    run([a, b, c]);
    expect([a.x, b.x]).toEqual([0, 0.2]);
    expect(c.x).toBe(0);
  });
});

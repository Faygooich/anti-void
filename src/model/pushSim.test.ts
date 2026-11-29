import { describe, expect, it } from 'vitest';
import { partsOf, stepPushed, touch, type PushedBody } from './pushSim';

const floor = { minX: -5, maxX: 5, minZ: -5, maxZ: 5, walls: [] };
/** A box collider `w` by `d` standing at x. */
const body = (x: number, more: Partial<PushedBody> = {}, w = 1, d = 1, lo = 0): PushedBody => ({
  x,
  z: 0,
  vx: 0,
  vz: 0,
  parts: partsOf([{ minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2, minY: lo, maxY: lo + 1 }], 0, 0),
  solid: true,
  heavy: false,
  active: false,
  ...more,
});
const run = (bodies: PushedBody[], ticks = 1) => {
  for (let i = 0; i < ticks; i++) stepPushed(bodies, 0.1, floor, 0.6);
};

describe('pushed things', () => {
  it('knock each other on instead of passing through', () => {
    const a = body(-1.2, { vx: 6, active: true });
    const b = body(0);
    run([a, b], 3);
    expect(b.x - a.x).toBeGreaterThan(0.999);
    expect(b.vx).toBeGreaterThan(a.vx);
  });

  it('meet only where their colliders do', () => {
    const a = body(-1, { vx: 1, active: true }, 0.2);
    const b = body(0, {}, 0.2);
    run([a, b], 7);
    expect(b.x).toBe(0);
    run([a, b], 3);
    expect(b.x).toBeGreaterThan(0);
    expect(b.x - a.x).toBeGreaterThan(0.199);
  });

  it('thin ones pass close side by side', () => {
    const a = body(0, { vx: 1, active: true }, 1, 0.1);
    const b = body(0, {}, 1, 0.1);
    b.z = 0.15;
    run([a, b]);
    expect([b.x, b.z]).toEqual([0, 0.15]);
  });

  it('a fast thin one does not jump through', () => {
    const a = body(-1, { vx: 6, active: true }, 0.05);
    const b = body(-0.5, {}, 0.05);
    stepPushed([a, b], 0.25, floor, 0.6);
    expect(a.x).toBeLessThan(b.x);
  });

  it('against a wall they stay apart', () => {
    for (const heavy of [false, true]) {
      const a = body(3, { vx: 3, heavy, active: true });
      const b = body(4.5, { heavy });
      run([a, b], 5);
      expect(b.x - a.x).toBeGreaterThan(0.999);
      expect(b.x).toBeLessThanOrEqual(4.5);
    }
  });

  it('merged ones come apart once pushed', () => {
    const a = body(0, { active: true });
    const b = body(0.1);
    run([a, b]);
    expect(Math.abs(b.x - a.x)).toBeGreaterThan(0.999);
  });

  it('resting ones, ones at other heights and ones without a collider are left alone', () => {
    const a = body(0);
    const b = body(0.2);
    const c = body(0, { vz: 1, active: true }, 1, 1, 1);
    const d = body(0, { vz: 1, active: true, solid: false });
    run([a, b, c, d]);
    expect([a.x, b.x, c.x, d.x]).toEqual([0, 0.2, 0, 0]);
  });

  it('a Матия touches the collider itself', () => {
    const a = body(0, {}, 2, 0.2);
    expect(touch(a, 0, 0.5, 0.3)).toBeNull();
    const hit = touch(a, 0.8, 0.3, 0.3)!;
    expect(hit.gap).toBeCloseTo(0.2);
    expect(hit.nz).toBeCloseTo(-1);
  });
});

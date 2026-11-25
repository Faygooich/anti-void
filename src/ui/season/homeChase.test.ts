import { describe, expect, it } from 'vitest';
import { rng } from './pencil';
import { CHASE, chaseSlow, chaseStep, fleeDir, mouseScares, newChaseGift, scare, tapScares, type Bounds, type ChasePointer } from './homeChase';

const B: Bounds = { x0: 40, y0: 200, x1: 1240, y1: 780 };
const away: ChasePointer = { x: -9999, y: -9999, vx: 0, vy: 0, present: false, touch: false };
const mouse = (x: number, y: number, vx = 0, vy = 0): ChasePointer => ({ x, y, vx, vy, present: true, touch: false });

/** Runs a gift for `secs`, moving it by what it wants (the walk's part, simplified). */
function run(g: ReturnType<typeof newChaseGift>, p: ChasePointer, secs: number, r = rng(1)) {
  const dt = 1 / 60;
  for (let t = 0; t < secs; t += dt) {
    const s = chaseStep(g, dt, p, B, [g], r);
    g.x += s.vx * dt;
    g.y += s.vy * dt;
  }
}

describe('home gifts chase', () => {
  it('a mouse near scares it, a far one does not', () => {
    expect(mouseScares({ x: 500, y: 500 }, mouse(600, 500))).toBe(true);
    expect(mouseScares({ x: 500, y: 500 }, mouse(800, 500))).toBe(false);
    // a fast move towards it is seen ahead
    expect(mouseScares({ x: 500, y: 500 }, mouse(800, 500, -1000, 0))).toBe(true);
    // a finger hovers over nothing
    expect(mouseScares({ x: 500, y: 500 }, { ...mouse(510, 500), touch: true })).toBe(false);
  });

  it('notices, then dashes away from the mouse', () => {
    const g = newChaseGift(600, 500, rng(2));
    const p = mouse(700, 500);
    const s = chaseStep(g, 1 / 60, p, B, [g], rng(3));
    expect(s.noticed).toBe(true);
    expect(g.mode).toBe('notice');
    chaseStep(g, 1 / 60, p, B, [g], rng(3));
    expect(g.mode).toBe('dash');
    const x0 = g.x;
    run(g, p, 0.8);
    expect(g.x).toBeLessThan(x0 - 100);
  });

  it('waits for its notice animation before running', () => {
    const g = newChaseGift(600, 500, rng(2));
    expect(scare(g)).toBe(true);
    const s = chaseStep(g, 1 / 60, mouse(700, 500), B, [g], rng(3), true);
    expect(s.noticed).toBe(false);
    expect(g.mode).toBe('notice');
  });

  it('is tired after three dashes in a row', () => {
    const g = newChaseGift(600, 500, rng(2));
    const r = rng(4);
    const dt = 1 / 60;
    let tired = false;
    for (let t = 0; t < 6 && !tired; t += dt) {
      // the mouse keeps right behind it
      const p = mouse(g.x + 60, g.y);
      const s = chaseStep(g, dt, p, B, [g], r);
      g.x += s.vx * dt;
      g.y += s.vy * dt;
      tired = g.mode === 'tired';
    }
    expect(tired).toBe(true);
    // and stands still, the mouse right on it
    const s = chaseStep(g, dt, mouse(g.x, g.y), B, [g], r);
    expect(Math.hypot(s.vx, s.vy)).toBe(0);
  });

  it('never leaves the floor, even cornered', () => {
    const g = newChaseGift(B.x0 + 5, B.y1 - 5, rng(2));
    const r = rng(5);
    const dt = 1 / 60;
    for (let t = 0; t < 20; t += dt) {
      const p = mouse(g.x + 40, g.y - 30);
      const s = chaseStep(g, dt, p, B, [g], r);
      g.x = Math.max(B.x0, Math.min(B.x1, g.x + s.vx * dt));
      g.y = Math.max(B.y0, Math.min(B.y1, g.y + s.vy * dt));
    }
    expect(g.x).toBeGreaterThanOrEqual(B.x0);
    expect(g.y).toBeLessThanOrEqual(B.y1);
  });

  it('cornered, it runs along the wall, not into it', () => {
    const g = newChaseGift(B.x0 + 10, 500, rng(2));
    const d = fleeDir(g, g.x + 80, 500, B);
    expect(d.x).toBeGreaterThan(-0.3);
  });

  it('slows down 10% every 10 s of chase, never under 55%', () => {
    expect(chaseSlow(0)).toBe(1);
    expect(chaseSlow(10)).toBeCloseTo(0.9);
    expect(chaseSlow(25)).toBeCloseTo(0.8);
    expect(chaseSlow(200)).toBe(CHASE.slowest);
  });

  it('a tap that missed nearby scares it, a far one does not', () => {
    expect(tapScares({ x: 500, y: 500 }, 650, 520)).toBe(true);
    expect(tapScares({ x: 500, y: 500 }, 800, 500)).toBe(false);
  });

  it('wanders by itself when nobody chases', () => {
    const g = newChaseGift(600, 500, rng(2));
    run(g, away, 12);
    expect(Math.hypot(g.x - 600, g.y - 500)).toBeGreaterThan(20);
  });
});

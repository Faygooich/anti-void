import { describe, expect, it } from 'vitest';
import { arcPoint, DEFAULT_RIG } from './rig';
import { solve } from './poseKit';

/** The hand of an arm with this shoulder angle, curl, length factor and elbow (torso space). */
function hand(side: 'L' | 'R', angle: number, bend: number, scale: number, elbow: number) {
  const limb = side === 'L' ? DEFAULT_RIG.armL : DEFAULT_RIG.armR;
  const len = limb.length * scale;
  const q = arcPoint(len, bend, len, elbow);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: limb.x + q.x * c - q.y * s, y: limb.y + q.x * s + q.y * c };
}

describe('a rounded elbow (arcPoint elbow)', () => {
  it('is the even arc when the elbow is 0', () => {
    for (const bend of [-1.2, -0.3, 0, 0.5, 1.4]) {
      for (const d of [0, 0.1, 0.3, 0.516]) {
        const a = arcPoint(0.516, bend, d);
        const b = arcPoint(0.516, bend, d, 0);
        expect(b.x).toBeCloseTo(a.x, 12);
        expect(b.y).toBeCloseTo(a.y, 12);
      }
    }
  });

  it('keeps the strip smooth and as long as the limb', () => {
    const L = 0.516;
    const n = 400;
    let prev = arcPoint(L, 2.2, 0, 1);
    let length = 0;
    for (let i = 1; i <= n; i++) {
      const p = arcPoint(L, 2.2, (i / n) * L, 1);
      length += Math.hypot(p.x - prev.x, p.y - prev.y);
      // No corner: the direction turns by at most a few hundredths of a radian per step.
      expect(Math.abs(p.angle - prev.angle)).toBeLessThan(0.05);
      prev = p;
    }
    expect(length).toBeCloseTo(L, 3);
    // The whole bend is there by the tip, and the forearm past the corner runs straight.
    expect(arcPoint(L, 2.2, L, 1).angle).toBeCloseTo(2.2, 9);
    expect(arcPoint(L, 2.2, 0.9 * L, 1).angle).toBeCloseTo(2.2, 9);
  });

  it('lets the solver put the hand on its target with the elbow out', () => {
    // Folded arms (elbow down and out) and a hand on the cheek (elbow out: a hint along the arm
    // would leave the side to chance).
    const cases = [
      { target: { x: -0.07, y: 0.34 }, hint: { x: 1, y: -0.9 } },
      { target: { x: 0.05, y: 0.4 }, hint: { x: 1, y: -0.9 } },
      { target: { x: -0.18, y: 0.84 }, hint: { x: 1, y: -0.2 } },
    ];
    for (const { target, hint } of cases) {
      const sol = solve(DEFAULT_RIG.armR, target, hint, 1, 1);
      const h = hand('R', sol.angle, sol.bend, sol.scale, 1);
      expect(Math.hypot(h.x - target.x, h.y - target.y)).toBeLessThan(0.002);
      // The corner (halfway down the arm) sits outside the line from the shoulder to the hand.
      const limb = DEFAULT_RIG.armR;
      const mid = arcPoint(limb.length * sol.scale, sol.bend, (limb.length * sol.scale) / 2, 1);
      const c = Math.cos(sol.angle);
      const s = Math.sin(sol.angle);
      const ex = limb.x + mid.x * c - mid.y * s;
      expect(ex).toBeGreaterThan((limb.x + h.x) / 2);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { rng } from '../../ui/season/pencil';
import { GIFT_BRAIN, giftSlow, newGiftBrain, openGift, scareRadius, stepGiftBrain, type GiftBrain, type GiftWorld } from './giftBrain';

/** A square room of `side` m centred on 0, a margin for the gift's half width. */
const room = (side: number, blocked?: (x: number, z: number) => boolean): GiftWorld => ({
  side,
  free: (x, z) => Math.abs(x) <= side / 2 - 0.3 && Math.abs(z) <= side / 2 - 0.3 && !blocked?.(x, z),
});

function run(g: GiftBrain, secs: number, matia: (g: GiftBrain) => { x: number; z: number } | null, w: GiftWorld, seed = 1) {
  const r = rng(seed);
  const events: string[] = [];
  for (let t = 0; t < secs; t += 0.1) {
    const e = stepGiftBrain(g, 0.1, matia(g), w, r);
    if (e) events.push(e);
  }
  return events;
}

describe('the gift in a subspace', () => {
  it('comes out first, then wanders by itself', () => {
    const g = newGiftBrain(0, 0);
    run(g, 1, () => ({ x: 6, z: 6 }), room(14));
    expect(g.mode).toBe('spawn');
    run(g, 15, () => ({ x: 6, z: 6 }), room(14));
    expect(Math.hypot(g.x, g.z)).toBeGreaterThan(0.2);
  });

  it('notices a Матия coming near, then runs away from her', () => {
    const g = newGiftBrain(0, 0);
    const w = room(14);
    run(g, 2.5, () => null, w);
    const events = run(g, 0.2, () => ({ x: 2, z: 0 }), w);
    expect(events).toContain('notice');
    expect(g.chasedOnce).toBe(true);
    run(g, 1.2, () => ({ x: 2, z: 0 }), w);
    expect(g.mode).toBe('flee');
    expect(g.x).toBeLessThan(-0.5);
  });

  it('is tired after three runs, and stands', () => {
    const g = newGiftBrain(0, 0);
    const w = room(30);
    run(g, 2.5, () => null, w);
    let tired = false;
    const r = rng(3);
    for (let t = 0; t < 12 && !tired; t += 0.1) {
      // she keeps 1.5 m behind it
      stepGiftBrain(g, 0.1, { x: g.x + 1.5, z: g.z }, w, r);
      tired = g.mode === 'tired';
    }
    expect(tired).toBe(true);
    const x = g.x;
    stepGiftBrain(g, 0.1, { x: g.x + 0.5, z: g.z }, w, r);
    expect(g.x).toBe(x);
  });

  it('never walks into walls or things', () => {
    const block = (x: number, z: number) => x > -1 && x < 1 && z > 1 && z < 3;
    const w = room(8, block);
    const g = newGiftBrain(0, -1);
    const r = rng(9);
    for (let t = 0; t < 40; t += 0.1) {
      const a = t * 0.7;
      stepGiftBrain(g, 0.1, { x: g.x + Math.cos(a) * 1.2, z: g.z + Math.sin(a) * 1.2 }, w, r);
      expect(w.free(g.x, g.z) || g.mode === 'jump').toBe(true);
    }
  });

  it('cornered, it jumps over the Матия', () => {
    const w = room(6);
    const g = newGiftBrain(-2.6, -2.6);
    run(g, 2.5, () => null, w);
    g.x = -2.65;
    g.z = -2.65;
    const events = run(g, 1.2, () => ({ x: -1.9, z: -1.9 }), w);
    expect(events).toContain('jump');
  });

  it('comes back when she is far away in a big room', () => {
    const w = room(40);
    const g = newGiftBrain(0, 0);
    run(g, 2.5, () => null, w);
    run(g, 20, () => ({ x: 15, z: 0 }), w);
    expect(Math.hypot(15 - g.x, g.z)).toBeLessThan(GIFT_BRAIN.far);
  });

  it('in a small room it is scared from nearer', () => {
    expect(scareRadius(20)).toBe(3);
    expect(scareRadius(4)).toBeCloseTo(1.8);
  });

  it('slows 8% every 10 s of chase, never under 60%', () => {
    expect(giftSlow(0)).toBe(1);
    expect(giftSlow(10)).toBeCloseTo(0.92);
    expect(giftSlow(500)).toBe(GIFT_BRAIN.slowest);
  });

  it('opened, nothing scares it any more', () => {
    const w = room(14);
    const g = newGiftBrain(0, 0);
    run(g, 2.5, () => null, w);
    openGift(g, 2.6);
    const events = run(g, 6, () => ({ x: g.x + 0.5, z: g.z }), w);
    expect(events).toEqual([]);
    expect(g.mode).toBe('open');
  });
});

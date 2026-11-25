import { describe, expect, it } from 'vitest';
import { rng } from '../../ui/season/pencil';
import { GiftActor } from './giftActor';
import { GiftRig } from './giftRig';

describe('gift rig', () => {
  it('stands the knees up and out over the middle of hip and foot', () => {
    const rig = new GiftRig(rng(1));
    rig.update(0);
    for (const g of rig.legs()) {
      expect(g.knee.y).toBeLessThan(Math.min(g.hip.y, g.tip.y));
      expect(Math.sign(g.knee.x - (g.hip.x + g.tip.x) / 2)).toBe(Math.sign(g.def.reach));
    }
  });

  it('never slides a standing foot, walking or running', () => {
    const rig = new GiftRig(rng(1));
    const actor = new GiftActor(rig, rng(2));
    actor.reduced = true;
    let prev = rig.legs();
    let steps = 0;
    let vx = 0;
    for (let i = 0; i < 360; i++) {
      // speed eases like the chase's
      vx += ((i < 120 ? 70 : i < 240 ? 170 : -170) - vx) * 0.15;
      actor.update(1 / 60, { vx, vy: 0 });
      const now = rig.legs();
      now.forEach((g, k) => {
        const was = prev[k]!;
        if (g.planted && was.planted) expect(Math.hypot(g.tip.x - was.tip.x, g.tip.y - was.tip.y)).toBeLessThan(0.5);
        if (was.planted && !g.planted) steps++;
        expect(g.stretch).toBeLessThan(1.25);
        expect(g.stretch).toBeGreaterThan(0.55);
      });
      prev = now;
    }
    expect(steps).toBeGreaterThan(30);
  });

  it('stays after the finale, and is gone after a dive until it spawns again', () => {
    const rig = new GiftRig(rng(3));
    const actor = new GiftActor(rig, rng(4));
    actor.play('finale');
    for (let i = 0; i < 60 * 4; i++) actor.update(1 / 60);
    expect(actor.state).toBe('move');
    expect(rig.pose.alpha).toBeGreaterThan(0.9);
    actor.play('dive');
    for (let i = 0; i < 60; i++) actor.update(1 / 60);
    expect(actor.state).toBe('gone');
    expect(rig.pose.alpha).toBe(0);
    actor.play('spawn');
    for (let i = 0; i < 60 * 2.5; i++) actor.update(1 / 60);
    expect(actor.state).toBe('move');
    expect(rig.pose.alpha).toBeGreaterThan(0.9);
  });
});

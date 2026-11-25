import { describe, expect, it } from 'vitest';
import { buildNavGrid } from '../../model/navgrid';
import { rng } from '../../ui/season/pencil';
import type { RoomDimensions } from '../../types/subspace';
import type { ServerMessage } from '../protocol';
import { RoomGifts, type GiftHooks } from './roomGifts';

const ROOM: RoomDimensions = { width: 10, depth: 10, height: 3 };

function setup(hooks: Partial<GiftHooks> = {}) {
  const sent: ServerMessage[] = [];
  const clock = { t: 0 };
  const matia = { x: 0, z: 0 };
  const nav = buildNavGrid(ROOM, []);
  const gifts = new RoomGifts(
    { roll: () => 2, catch: () => ({ count: 1, badge: null }), count: () => 0, ...hooks },
    { send: (_u, m) => sent.push(m), nav: () => nav, room: () => ROOM, matia: () => matia, now: () => clock.t, rand: rng(4) },
  );
  return { gifts, sent, clock, matia };
}

describe('the New Year gift in a room', () => {
  it('comes out at least 3 m from the Матия, for its player only', () => {
    const { gifts, sent } = setup();
    gifts.join('u1');
    const g = sent[0];
    expect(g?.type).toBe('GIFT');
    if (g?.type !== 'GIFT') return;
    expect(g.gift).toBe(2);
    expect(Math.hypot(g.x, g.z)).toBeGreaterThanOrEqual(3);
  });

  it('no gift when the roll says none', () => {
    const { gifts, sent } = setup({ roll: () => null });
    gifts.join('u1');
    expect(sent).toEqual([]);
    expect(gifts.of('u1')).toBeNull();
  });

  it('a click from afar, too early, or as a guest is not believed', () => {
    const { gifts, sent, clock, matia } = setup();
    gifts.join('u1');
    const g = gifts.of('u1')!;
    clock.t = 5000;
    gifts.catch('u1', g.id, false);
    expect(sent.some((m) => m.type === 'GIFT_OPEN')).toBe(false);
    Object.assign(matia, { x: g.brain.x + 1, z: g.brain.z });
    clock.t = 500;
    gifts.catch('u1', g.id, false);
    clock.t = 5000;
    gifts.catch('u1', g.id, true);
    gifts.catch('u1', 'other', false);
    expect(sent.some((m) => m.type === 'GIFT_OPEN')).toBe(false);
  });

  it('caught near: it opens, then leaves the room; a second click does nothing', () => {
    let calls = 0;
    const { gifts, sent, clock, matia } = setup({
      catch: () => {
        calls++;
        return { count: 3, badge: { id: 'ny2027', data: {} as never, gotAt: '', owners: 1 } };
      },
    });
    gifts.join('u1');
    const g = gifts.of('u1')!;
    clock.t = 5000;
    Object.assign(matia, { x: g.brain.x + 1.5, z: g.brain.z });
    gifts.catch('u1', g.id, false);
    gifts.catch('u1', g.id, false);
    expect(calls).toBe(1);
    const open = sent.find((m) => m.type === 'GIFT_OPEN');
    expect(open).toMatchObject({ count: 3, badge: { id: 'ny2027' } });
    for (let i = 0; i < 20; i++) gifts.tick(0.1);
    expect(gifts.of('u1')?.brain.mode).toBe('open');
    for (let i = 0; i < 40; i++) gifts.tick(0.1);
    expect(gifts.of('u1')).toBeNull();
    expect(sent.at(-1)).toEqual({ type: 'GIFT_GONE', id: g.id });
  });

  it('caught elsewhere already: it goes', () => {
    const { gifts, sent, clock, matia } = setup({ catch: () => null });
    gifts.join('u1');
    const g = gifts.of('u1')!;
    clock.t = 5000;
    Object.assign(matia, { x: g.brain.x, z: g.brain.z + 1 });
    gifts.catch('u1', g.id, false);
    expect(sent.at(-1)).toEqual({ type: 'GIFT_GONE', id: g.id });
    expect(gifts.of('u1')).toBeNull();
  });

  it('runs from the Матия on the room tick, inside the room', () => {
    const { gifts, sent, matia } = setup();
    gifts.join('u1');
    const g = gifts.of('u1')!;
    for (let i = 0; i < 25; i++) gifts.tick(0.1);
    Object.assign(matia, { x: g.brain.x + 1.5, z: g.brain.z });
    for (let i = 0; i < 30; i++) gifts.tick(0.1);
    expect(sent.some((m) => m.type === 'GIFT' && m.cue === 'notice')).toBe(true);
    expect(Math.abs(g.brain.x)).toBeLessThan(5);
    expect(Math.abs(g.brain.z)).toBeLessThan(5);
  });
});

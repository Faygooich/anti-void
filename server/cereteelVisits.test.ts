import { describe, expect, it } from 'vitest';
import { msUntilNextSlot, rollVisits, visitChance, type VisitRoom } from './cereteelVisits';

describe('Церетэл visits', () => {
  it('5% a player, 1% a point of value, at most 75%', () => {
    expect(visitChance(0, 10)).toBe(0);
    expect(visitChance(1, 0)).toBeCloseTo(0.05);
    expect(visitChance(3, 4)).toBeCloseTo(0.19);
    expect(visitChance(10, 40)).toBe(0.75);
  });

  it('rolls at :00 and :30 Moscow time', () => {
    // 2026-10-21 17:10 MSK = 14:10 UTC: 20 minutes to 17:30.
    expect(msUntilNextSlot(Date.UTC(2026, 9, 21, 14, 10))).toBe(20 * 60_000);
    // Right on 15:30 MSK: the next one is half an hour away.
    expect(msUntilNextSlot(Date.UTC(2026, 9, 21, 12, 30))).toBe(30 * 60_000);
  });

  it('only rooms with 20+ objects and someone inside', () => {
    const visited: string[] = [];
    const room = (name: string, objects: number, players: number): VisitRoom => ({ objects, players, value: () => 0, visit: () => visited.push(name) });
    const n = rollVisits([room('few', 19, 5), room('empty', 30, 0), room('ok', 20, 1)], () => 0.01);
    expect(n).toBe(1);
    expect(visited).toEqual(['ok']);
    expect(rollVisits([room('miss', 20, 1)], () => 0.05)).toBe(0);
  });
});

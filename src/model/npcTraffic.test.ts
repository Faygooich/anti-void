import { describe, expect, it } from 'vitest';
import { buildNavGrid, clearLine } from './navgrid';
import { blockedAhead, paused, rerouted, resumed, stillClear } from './npcTraffic';
import { pathAt, type WalkPath } from './path';
import { createSpatialObject } from './subspace';

const room = { width: 10, depth: 10, height: 3 };
const straight: WalkPath = { points: [{ x: -4, z: 0 }, { x: 4, z: 0 }], start: 0, speed: 1, loop: false };

describe('an NPC among Матии', () => {
  it('sees someone right ahead, not behind or off to the side', () => {
    // At t = 2 s it is at x = -2, walking to +x.
    expect(blockedAhead(straight, 2000, [{ x: -1.5, z: 0.1 }])).toBe(true);
    expect(blockedAhead(straight, 2000, [{ x: -2.5, z: 0 }])).toBe(false);
    expect(blockedAhead(straight, 2000, [{ x: -1.5, z: 1 }])).toBe(false);
    expect(blockedAhead(straight, 2000, [{ x: 0, z: 0 }])).toBe(false);
  });

  it('holds still while waiting and goes on from the same spot', () => {
    const held = paused(straight, 2000);
    expect(pathAt(held, 9000).x).toBeCloseTo(-2);
    const going = resumed(held, 9000);
    expect(going.pausedAt).toBeUndefined();
    expect(pathAt(going, 9000).x).toBeCloseTo(-2);
    expect(pathAt(going, 10000).x).toBeCloseTo(-1);
  });

  it('walks around someone who stays in the way, then on to its end', () => {
    const g = buildNavGrid(room, [], [{ x: -1.5, z: 0, r: 0.3 }]);
    const next = rerouted(g, paused(straight, 2000), 5000, 400)!;
    expect(next).not.toBeNull();
    expect(next.start).toBe(5000);
    expect(next.points[0]).toEqual({ x: -2, z: 0 });
    expect(next.points.at(-1)).toEqual({ x: 4, z: 0 });
    // Standing right by the Матия, its first step is away from it; from the first corner on, clear of it.
    expect(next.points.every((p, i) => i < 2 || clearLine(g, next.points[i - 1]!, p))).toBe(true);
  });

  it('someone standing on the corner it was heading for: around her to the next point', () => {
    const corner: WalkPath = { points: [{ x: -4, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 4 }], start: 0, speed: 1, loop: false };
    const g = buildNavGrid(room, [], [{ x: 0, z: 0, r: 0.3 }]);
    const next = rerouted(g, paused(corner, 3500), 6000, 400)!;
    expect(next).not.toBeNull();
    expect(next.points.at(-1)).toEqual({ x: 0, z: 4 });
    expect(next.points.some((p) => p.x === 0 && p.z === 0)).toBe(false);
  });

  it('a table put on its way: the rest of the walk is no longer clear, and goes around it', () => {
    const t = createSpatialObject('Стол', 1, 0);
    t.size = { w: 1, h: 0.8 };
    t.hitbox = { mode: 'sprite', rects: [] };
    t.collision = { enabled: true, width: 1, depth: 1 };
    const g = buildNavGrid(room, [t]);
    expect(stillClear(g, straight, 1000)).toBe(false);
    const next = rerouted(g, straight, 1000, 400)!;
    expect(stillClear(g, next, 1000)).toBe(true);
  });

  it('a round walk rerouted keeps going round its whole lap', () => {
    const lap = [{ x: -3, z: -3 }, { x: 3, z: -3 }, { x: 3, z: 3 }, { x: -3, z: 3 }, { x: -3, z: -3 }];
    const walk: WalkPath = { points: [{ x: 0, z: -4 }, ...lap], start: 0, speed: 1, loop: true, lead: 1 };
    const g = buildNavGrid(room, [], [{ x: 3, z: 0, r: 0.3 }]);
    // 3.16 m in, then 6 m along the first side and 2 m up the second: right before the Матия at (3, 0).
    const t = (Math.hypot(3, 1) + 6 + 2.4) * 1000;
    const next = rerouted(g, walk, t, 400)!;
    expect(next.loop).toBe(true);
    // The way around (to the corner it was heading for) keeps clear of the Матия; the next lap
    // meets it again if it stays, and waits and goes around again.
    const around = next.points.slice(0, (next.lead ?? 1) + 1);
    expect(around.at(-1)).toEqual({ x: 3, z: 3 });
    expect(around.every((p, i) => i < 2 || clearLine(g, around[i - 1]!, p))).toBe(true);
    for (let s = 0; s < 100_000; s += 731) expect(Number.isFinite(pathAt(next, t + s).x)).toBe(true);
    // Its lap still passes every corner.
    const seen = new Set(next.points.slice(next.lead).map((p) => `${p.x},${p.z}`));
    for (const c of lap) expect(seen.has(`${c.x},${c.z}`)).toBe(true);
  });
});

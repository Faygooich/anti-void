import { describe, expect, it } from 'vitest';
import { buildNavGrid, clearLine, findPath, NAV_RADIUS, planWalk, standable } from './navgrid';
import { pathAt } from './path';
import { createSpatialObject, createWallObject } from './subspace';

const room = { width: 8, depth: 8, height: 3 };

/** A table across the middle: 4 m along x, 0.6 m deep, from x = -2 to 2. */
function table() {
  const t = createSpatialObject('Стол', 0, 0);
  t.size = { w: 4, h: 0.8 };
  t.hitbox = { mode: 'sprite', rects: [] };
  t.collision = { enabled: true, width: 4, depth: 0.6 };
  return t;
}

/** Whether every leg of a walk stays clear of what blocks the grid. */
const clear = (g: ReturnType<typeof buildNavGrid>, pts: { x: number; z: number }[]) => pts.every((p, i) => i === 0 || clearLine(g, pts[i - 1]!, p));

describe('finding the way around', () => {
  it('a free room: one straight leg', () => {
    const g = buildNavGrid(room, []);
    const p = findPath(g, { x: -2, z: -2 }, { x: 2, z: 2 });
    expect(p).toEqual({ points: [{ x: -2, z: -2 }, { x: 2, z: 2 }], reached: true });
  });

  it('goes around a table, never through it', () => {
    const g = buildNavGrid(room, [table()]);
    expect(standable(g, { x: 0, z: 0 })).toBe(false);
    const p = findPath(g, { x: 0, z: -1.5 }, { x: 0, z: 1.5 });
    expect(p.reached).toBe(true);
    expect(p.points.length).toBeGreaterThan(2);
    expect(clear(g, p.points)).toBe(true);
    expect(p.points.at(-1)).toEqual({ x: 0, z: 1.5 });
    // Around one end of it: past x = ±(2 + radius).
    expect(Math.max(...p.points.map((q) => Math.abs(q.x)))).toBeGreaterThan(2 + NAV_RADIUS - 0.01);
  });

  it('keeps off the walls, and posters on them change nothing', () => {
    const g = buildNavGrid(room, [createWallObject('Картина', 'north', 0, 1.5)]);
    expect(standable(g, { x: 0, z: -3.95 })).toBe(false);
    expect(standable(g, { x: 0, z: -3.5 })).toBe(true);
  });

  it('a point inside a wardrobe: as near as it can get, not reached', () => {
    const w = createSpatialObject('Шкаф', 2, 2);
    w.hitbox = { mode: 'sprite', rects: [] };
    w.collision = { enabled: true, width: 1.2, depth: 1.2 };
    w.size = { w: 1.2, h: 2 };
    const g = buildNavGrid(room, [w]);
    const p = findPath(g, { x: -2, z: -2 }, { x: 2, z: 2 });
    expect(p.reached).toBe(false);
    const end = p.points.at(-1)!;
    expect(standable(g, end)).toBe(true);
    expect(Math.hypot(end.x - 2, end.z - 2)).toBeLessThan(1.2);
  });

  it('low things are stepped over, high ones walked under; a turned-off collision blocks nothing', () => {
    const rug = createSpatialObject('Порог', 0, 0);
    rug.size = { w: 2, h: 0.1 };
    rug.hitbox = { mode: 'sprite', rects: [] };
    rug.collision = { enabled: true, width: 2, depth: 0.5 };
    const shelf = createSpatialObject('Полка', 2, 0);
    shelf.position.y = 1.8;
    shelf.size = { w: 1, h: 0.3 };
    shelf.hitbox = { mode: 'sprite', rects: [] };
    shelf.collision = { enabled: true, width: 1, depth: 0.4 };
    const ghost = { ...table(), collision: { enabled: false, width: 4, depth: 0.6 } };
    const g = buildNavGrid(room, [rug, shelf, ghost]);
    expect(standable(g, { x: 0, z: 0 })).toBe(true);
    expect(standable(g, { x: 2, z: 0 })).toBe(true);
  });

  it('a Матия in the way is a disc to go around', () => {
    const g = buildNavGrid(room, [], [{ x: 0, z: 0, r: 0.3 }]);
    expect(standable(g, { x: 0, z: 0 })).toBe(false);
    expect(standable(g, { x: 0, z: 1 })).toBe(true);
  });
});

describe('planned walks', () => {
  it('a round walk: the way in once, then the lap round the table again and again', () => {
    const g = buildNavGrid(room, [table()]);
    const stops = [{ x: -3, z: -1.5 }, { x: 3, z: -1.5 }, { x: 3, z: 1.5 }, { x: -3, z: 1.5 }];
    const plan = planWalk(g, { x: 0, z: -3 }, stops, true, 400);
    expect(plan.missed).toBe(0);
    expect(plan.points[plan.lead]).toEqual(stops[0]);
    expect(plan.points.at(-1)).toEqual(stops[0]);
    expect(clear(g, plan.points)).toBe(true);
    const path = { points: plan.points, start: 0, speed: 1, loop: true, lead: plan.lead };
    // Many laps later it is still on the lap, never back on the way in or in the table.
    for (let t = 0; t < 200_000; t += 997) {
      const p = pathAt(path, t);
      expect(standable(g, p)).toBe(true);
    }
  });

  it('a paused walk holds still, and its time goes on from where it was', () => {
    const path = { points: [{ x: 0, z: 0 }, { x: 10, z: 0 }], start: 0, speed: 1, loop: false, pausedAt: 3000 };
    expect(pathAt(path, 8000).x).toBeCloseTo(3);
    expect(pathAt({ ...path, pausedAt: undefined, start: 5000 }, 8000).x).toBeCloseTo(3);
  });

  it('old walks without `lead` are walked as before', () => {
    const path = { points: [{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 1, z: 1 }], start: 0, speed: 1, loop: true };
    expect(pathAt(path, 500)).toMatchObject({ x: 0.5, z: 0 });
    // Lap: (1,0) → (1,1) → back to (1,0): 2 m.
    expect(pathAt(path, 1000 + 2000 + 500)).toMatchObject({ x: 1, z: 0.5 });
  });
});

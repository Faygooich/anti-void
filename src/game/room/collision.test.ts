import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES } from '../../model/profiles';
import type { Keyboard } from '../input/Keyboard';
import { OOB_NO_RETURN } from '../../config/oob';
import { LocalPlayer } from '../player/LocalPlayer';
import { groundAt, moveWithCollision, type Aabb } from './collision';

const room = { width: 12, depth: 12, height: 4.5 };
const R = 0.35;
const box = (x0: number, x1: number, z0: number, z1: number, id = 'b'): Aabb => ({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: 0, maxY: 2, id });
const body = { y: 0, height: 1.7 };

/** Walks the way a frame loop does: many small moves with the same direction. */
function walk(x: number, z: number, vx: number, vz: number, boxes: Aabb[], seconds = 2) {
  let p = { x, z };
  for (let t = 0; t < seconds; t += 1 / 60) p = moveWithCollision(p.x, p.z, vx / 60, vz / 60, R, room, boxes, body);
  return p;
}

describe('collision resolution', () => {
  it('slides along an L-shaped corner without jumping to the far side', () => {
    const boxes = [box(1, 3, -1, 1), box(1, 3, 1, 3)];
    const p = walk(-1, 0.5, 3, 0, boxes, 1);
    expect(p.x).toBeLessThanOrEqual(1 - R + 1e-3);
    const q = walk(0, 0, 2, 2, boxes, 1.2);
    expect(q.x).toBeLessThan(1 - R + 1e-2);
    expect(q.z).toBeGreaterThan(2);
  });

  it('a moving solid pushes the body out on the side it was on, not through itself', () => {
    // A thin plank swept in one long frame from z=-0.5 to z=0.1: the body at z=0 is now past its middle.
    const was = { kind: 'obb' as const, cx: 0, cz: -0.5, hx: 2, hz: 0.15, cos: 1, sin: 0 };
    const plank = { ...box(-2, 2, -0.05, 0.25), was };
    const p = moveWithCollision(0, 0, 0, 0, R, room, [plank], body);
    expect(p.z).toBeGreaterThan(0.25 + R - 1e-3);
    // Without where it was: out by the nearest face, back through the plank.
    const q = moveWithCollision(0, 0, 0, 0, R, room, [box(-2, 2, -0.05, 0.25)], body);
    expect(q.z).toBeLessThan(-0.05);
  });

  it('does not catch on the seam of two boxes sharing an edge', () => {
    const boxes = [box(1, 2, -3, 0, 'a'), box(1, 2, 0, 3, 'b')];
    const p = walk(0, -2.5, 0, 3, boxes, 2.5);
    expect(p.z).toBeGreaterThan(2.5);
    expect(p.x).toBeCloseTo(0, 5);
  });

  it('pushes a body that is inside a box out by the nearest face, not the far side', () => {
    const b = box(-1, 1, -1, 1);
    const p = moveWithCollision(0.8, 0, 0.001, 0, R, room, [b], body);
    expect(p.x).toBeGreaterThan(1);
    expect(p.x).toBeLessThan(1 + R + 0.01);
    const q = moveWithCollision(0, 0.8, 0, -0.001, R, room, [b], body);
    expect(q.z).toBeGreaterThan(1);
  });

  it('never counts an exact touch as an overlap, on any centimetre edge', () => {
    for (let i = 0; i < 400; i++) {
      const edge = 0.01 * (i - 200) + 0.0033;
      const b = box(edge, edge + 1, -1, 1);
      let p = { x: edge - R - 0.2, z: 0, touched: [] as string[], stuck: false };
      for (let f = 0; f < 90; f++) p = moveWithCollision(p.x, 0.3 * 0 + 0, 0.02, 0, R, room, [b], body);
      expect(p.x).toBeLessThanOrEqual(edge - R + 1e-3);
      expect(p.x).toBeGreaterThan(edge - R - 1e-3);
    }
  });

  it('rolls around a turned box and a cylinder', () => {
    const c = Math.cos(Math.PI / 6);
    const s = Math.sin(Math.PI / 6);
    const turned: Aabb = {
      minX: -1.5,
      maxX: 1.5,
      minZ: -1.5,
      maxZ: 1.5,
      minY: 0,
      maxY: 2,
      id: 't',
      shape: { kind: 'obb', cx: 0, cz: 0, hx: 1, hz: 0.2, cos: c, sin: s },
    };
    // The bounding corner is empty space: a turned thin slab leaves it free.
    const corner = moveWithCollision(1.3, 1.3, 0, 0, R, room, [turned], body);
    expect(corner.x).toBeCloseTo(1.3, 5);
    const cyl: Aabb = { minX: -1, maxX: 1, minZ: -1, maxZ: 1, minY: 0, maxY: 2, id: 'c', shape: { kind: 'cyl', cx: 0, cz: 0, r: 1 } };
    const p = walk(-3, 0.1, 3, 0, [cyl], 3);
    expect(p.x).toBeGreaterThan(1);
  });

  it('a solid against a wall wins and pushes the body out through it', () => {
    const wall = box(3, 5.5, -2, 2);
    const p = moveWithCollision(5.75, 0, 0.1, 0, R, room, [wall], body);
    expect(p.stuck).toBe(true);
  });

  it('stands on a top mostly over the edge, falls once off it', () => {
    const b = box(0, 2, -1, 1);
    expect(groundAt(1.9, 0, 0.5, R, [{ ...b, maxY: 0.5 }]).y).toBe(0.5);
    expect(groundAt(2.4, 0, 0.5, R, [{ ...b, maxY: 0.5 }]).y).toBe(0);
  });
});

describe('out of bounds, kept on purpose', () => {
  const keys = (held: string[] = []) => ({ isDown: (a: string) => held.includes(a) }) as unknown as Keyboard;
  const profile = BUILTIN_PROFILES[0]!;
  const run = (p: LocalPlayer, boxes: Aabb[], seconds: number, held: string[]) => {
    for (let t = 0; t < seconds; t += 1 / 60) p.update(1 / 60, keys(held), 0, profile, room, boxes, 1.7);
  };

  it('stays in a room with nothing at the walls', () => {
    const p = new LocalPlayer(0, 0);
    run(p, [], 6, ['right']);
    expect(p.x).toBeLessThanOrEqual(6 - R + 1e-3);
  });

  it('squeezed into a dead end by the wall, a second of pressing pops her out, and she walks the void', () => {
    // A box in the corner leaves a gap narrower than her body next to the wall.
    const gap = box(3, 5.5, -2, 2, 'gap');
    const p = new LocalPlayer(5.4, 0);
    run(p, [gap], 3, ['right']);
    expect(Math.abs(p.x)).toBeGreaterThan(5.9);
    run(p, [], 2, ['right']);
    expect(p.x).toBeGreaterThan(7);
  });

  it('walking back into the room from outside throws her in', () => {
    const p = new LocalPlayer(7, 0);
    run(p, [], 3, ['left']);
    expect(p.x).toBeLessThanOrEqual(6 - R + 1e-3);
  });
});

describe('past the point of no return', () => {
  const keys = (held: string[] = []) => ({ isDown: (a: string) => held.includes(a) }) as unknown as Keyboard;
  const profile = BUILTIN_PROFILES[0]!;
  const W = OOB_NO_RETURN;
  const run = (p: LocalPlayer, seconds: number, held: string[]) => {
    for (let t = 0; t < seconds; t += 1 / 60) p.update(1 / 60, keys(held), 0, profile, room, [], 1.7);
  };

  it('lets her walk back from before it', () => {
    const p = new LocalPlayer(6 + W - 5, 0);
    p.voidWall = true;
    run(p, 3, ['left']);
    expect(p.x).toBeLessThan(6 + W - 5);
  });

  it('once crossed, holds her at that distance from the room, while she can still walk along it and further out', () => {
    const p = new LocalPlayer(6 + W - 0.5, 0);
    p.voidWall = true;
    run(p, 1, ['right']);
    expect(p.x).toBeGreaterThan(6 + W);
    run(p, 6, ['left']);
    expect(p.x).toBeGreaterThanOrEqual(6 + W - 1e-6);
    const z = p.z;
    run(p, 2, ['up']);
    expect(Math.abs(p.z - z)).toBeGreaterThan(1);
  });

  it('is gone after a teleport, and never there without the void wall (the Pages edition)', () => {
    const p = new LocalPlayer(6 + W + 5, 0);
    p.voidWall = true;
    run(p, 0.1, []);
    p.teleport(6 + W - 5, 0);
    run(p, 3, ['left']);
    expect(p.x).toBeLessThan(6 + W - 5);
    const q = new LocalPlayer(6 + W + 5, 0);
    run(q, 3, ['left']);
    expect(q.x).toBeLessThan(6 + W);
  });
});

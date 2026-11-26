import { describe, expect, it } from 'vitest';
import { createSpatialObject, createWallObject } from './subspace';
import { moveMembers, movable, scaleMembers, selectionCenter, sized, turnMembers, turnAxes, turnOf, turned, wrapDegrees } from './transform';
import type { SpatialObject, WallObject } from '../types/subspace';
import type { ThingObject } from '../types/subspace';

const room = { width: 8, depth: 6, height: 3 };

describe('the transform tool', () => {
  it('moves an object and keeps it in the room', () => {
    const o = createSpatialObject('Стол', 1, 1);
    const [moved] = moveMembers([o], { x: 0.37, y: 0, z: 0 }, room, false, ['x']) as SpatialObject[];
    expect(moved!.position.x).toBeCloseTo(1.37);
    const [far] = moveMembers([o], { x: 10, y: 0, z: 0 }, room, false, ['x']) as SpatialObject[];
    expect(far!.position.x).toBeCloseTo(4);
  });

  it('with Ctrl the spot lands on 0.1 m along the moving axes only', () => {
    const o = { ...createSpatialObject('Стол', 1.03, 0.27), position: { x: 1.03, y: 0.44, z: 0.27 } };
    const [moved] = moveMembers([o], { x: 0.21, y: 0, z: 0 }, room, true, ['x']) as SpatialObject[];
    expect(moved!.position.x).toBeCloseTo(1.2);
    expect(moved!.position.y).toBeCloseTo(0.44);
    expect(moved!.position.z).toBeCloseTo(0.27);
  });

  it('a poster slides along its wall and never leaves it', () => {
    const p = createWallObject('Постер', 'north', 0, 1.5);
    const [moved] = moveMembers([p], { x: 0.5, y: 0.2, z: 3 }, room, false, ['x', 'y']) as WallObject[];
    expect(moved!.wallId).toBe('north');
    expect(moved!.local.x).toBeCloseTo(0.5);
    expect(moved!.local.y).toBeCloseTo(1.7);
  });

  it('turns wrap around and snap to 15°', () => {
    const o = createSpatialObject('Стул', 0, 0);
    expect(turned({ ...o, rotation: 170 }, 'roll', 20, false).rotation).toBe(-170);
    expect(turned(o, 'yaw', 22, true).rotation).toBe(15);
    expect(wrapDegrees(180)).toBe(180);
    expect(wrapDegrees(-180)).toBe(-180);
    const tipped = turned({ ...o, billboard: 'none' }, 'tiltX', -88, true) as SpatialObject;
    expect(tipped.tilt.x).toBe(-90);
    expect(tipped.rotation).toBe(o.rotation);
  });

  it('every object but an NPC has three rings, an NPC only tips', () => {
    const o = createSpatialObject('Стул', 0, 0);
    expect(turnAxes({ ...o, billboard: 'none' })).toEqual(['yaw', 'tiltX', 'tiltZ']);
    expect(turnAxes({ ...o, billboard: 'yaw' })).toEqual(['roll', 'tiltX', 'tiltZ']);
    expect(turnAxes({ ...o, billboard: 'full' })).toEqual(['roll', 'tiltX', 'tiltZ']);
    expect(turnAxes(createWallObject('Постер', 'east', 0, 1))).toEqual(['roll', 'tiltX', 'tiltY']);
    expect(turnAxes({ ...o, kind: 'npc' } as unknown as ThingObject)).toEqual(['tiltX', 'tiltZ']);
  });

  it('a poster leans out of its wall on its own two axes and keeps its turn in the plane', () => {
    const p = { ...createWallObject('Постер', 'east', 0, 1), rotation: 30 };
    const a = turned(p, 'tiltX', 40, false) as WallObject;
    expect(a.tilt).toEqual({ x: 40, y: 0 });
    const b = turned(a, 'tiltY', -20, false) as WallObject;
    expect(b.tilt).toEqual({ x: 40, y: -20 });
    expect(b.rotation).toBe(30);
    expect(turnOf(b, 'tiltY')).toBe(-20);
    expect(turnOf(p, 'tiltX')).toBe(0);
  });

  it('sizes within the fields\' ranges, snapping to tenths', () => {
    const o = { ...createSpatialObject('Куст', 0, 0), scale: 1 };
    expect(sized(o, 'all', 1.26, false).scale).toBeCloseTo(1.26);
    expect(sized(o, 'all', 1.26, true).scale).toBeCloseTo(1.3);
    expect(sized(o, 'all', 100, false).scale).toBe(4);
    expect(sized(o, 'all', 0, true).scale).toBe(0.1);
    const wide = sized({ ...o, size: { w: 1, h: 2 } }, 'w', 1.5, false);
    expect(wide.size).toEqual({ w: 1.5, h: 2 });
  });

  it('a locked member stays out of the drag', () => {
    const a = createSpatialObject('a', 0, 0);
    const b = { ...createSpatialObject('b', 1, 0), locked: true };
    expect(movable([a, b]).map((o) => o.name)).toEqual(['a']);
  });

  describe('many at once', () => {
    const rule = (): SpatialObject['rules'] => [
      { id: 'r', enabled: true, trigger: { type: 'zone', edge: 'enter', shape: 'rect', radius: 1, w: 2, d: 1, height: 2, offset: { x: 1, y: 0, z: 0 }, yaw: 0 }, conditions: [], actions: [], cooldown: 0 } as never,
    ];
    const set = () => {
      const a = { ...createSpatialObject('A', -1, 0), billboard: 'none' as const, rules: rule() };
      const b = { ...createSpatialObject('B', 1, 0), billboard: 'none' as const };
      const c = createSpatialObject('C', 0, 1);
      return [a, b, c] as SpatialObject[];
    };

    it('the centre is the middle of the box round the members', () => {
      expect(selectionCenter(set(), room)).toEqual({ x: 0, y: 0, z: 0.5 });
    });

    it('a quarter turn about y moves them round the centre and turns them', () => {
      const m = set();
      const c = selectionCenter(m, room);
      const [a, b] = turnMembers(m, 'yaw', 90, c, room) as SpatialObject[];
      expect(a!.position.x).toBeCloseTo(-0.5);
      expect(a!.position.z).toBeCloseTo(0.5 + 1);
      expect(b!.position.z).toBeCloseTo(0.5 - 1);
      expect(a!.rotation).toBeCloseTo(90);
      expect(a!.tilt.x).toBeCloseTo(0);
      const zone = (a!.rules[0]!.trigger as { offset: { x: number; z: number }; yaw: number });
      expect(zone.yaw).toBeCloseTo(90);
      expect(zone.offset.x).toBeCloseTo(0);
      expect(Math.abs(zone.offset.z)).toBeCloseTo(1);
    });

    it('a tip about x tips a standing sprite and keeps a facing one upright', () => {
      const m = set();
      const out = turnMembers(m, 'tiltX', -30, selectionCenter(m, room), room) as SpatialObject[];
      expect(out[0]!.tilt.x).toBeCloseTo(-30);
      expect(out[2]!.tilt.x).toBe(0);
      expect(out[2]!.position.y).not.toBe(0);
    });

    it('a poster stays out of the turn', () => {
      const p = createWallObject('Постер', 'north', 0, 1.5);
      const [out] = turnMembers([p], 'yaw', 45, { x: 1, y: 1, z: 1 }, room);
      expect(out).toBe(p);
    });

    it('resizing grows sizes, distances and zones by one factor, within every size limit', () => {
      const m = set();
      const c = selectionCenter(m, room);
      const { list, factor } = scaleMembers(m, 2, c, room, false);
      expect(factor).toBe(2);
      expect((list[0] as SpatialObject).scale).toBeCloseTo(m[0]!.scale * 2);
      expect((list[0] as SpatialObject).position.x).toBeCloseTo(-2);
      const zone = list[0]!.rules[0]!.trigger as { w: number; offset: { x: number } };
      expect(zone.w).toBeCloseTo(4);
      expect(zone.offset.x).toBeCloseTo(2);
      expect(scaleMembers(m, 100, c, room, false).factor).toBeLessThan(100);
      expect(scaleMembers(m, 0.0001, c, room, false).factor).toBeGreaterThan(0.0001);
    });
  });
});

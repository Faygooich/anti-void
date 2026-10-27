import { describe, expect, it } from 'vitest';
import { createSpatialObject, createWallObject } from './subspace';
import { moveMembers, movable, sized, turnAxes, turnOf, turned, wrapDegrees } from './transform';
import type { SpatialObject, SubspaceObject, WallObject } from '../types/subspace';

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
    expect(turnAxes({ ...o, kind: 'npc' } as unknown as SubspaceObject)).toEqual(['tiltX', 'tiltZ']);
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
});

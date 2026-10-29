import { describe, expect, it } from 'vitest';
import { arrivalInRoom, roomScheme } from './roomScheme';
import { createEmptySubspace, createSpatialObject, createWallObject } from './subspace';

describe('roomScheme', () => {
  it('keeps sizes and places, drops pictures, hidden objects and what hangs on the ceiling', () => {
    const s = createEmptySubspace('Кафе');
    const table = { ...createSpatialObject('Стол', 2, 1), size: { w: 2, h: 1 }, scale: 1.5 };
    const hidden = { ...createSpatialObject('Тайник', 0, 0), visible: false };
    const lamp = createWallObject('Лампа', 'ceiling', 0, 0);
    const poster = { ...createWallObject('Вывеска', 'north', 1, 2), size: { w: 2, h: 1 }, scale: 1 };
    s.objects.push(table, hidden, lamp, poster);
    const scheme = roomScheme(s);
    expect(scheme.room).toEqual(s.room);
    expect(scheme.objects).toHaveLength(2);
    expect(scheme.objects[0]).toEqual({ kind: 'stand', x: 2, y: 0, z: 1, w: 3, h: 1.5, yaw: null });
    const flat = scheme.objects[1]!;
    expect(flat.kind).toBe('flat');
    if (flat.kind === 'flat') {
      for (const c of flat.corners) expect(c.z).toBeCloseTo(-s.room.depth / 2 + poster.depthOffset, 3);
      expect(Math.min(...flat.corners.map((c) => c.x))).toBeCloseTo(0);
      expect(Math.max(...flat.corners.map((c) => c.y))).toBeCloseTo(2.5);
    }
    expect(JSON.stringify(scheme)).not.toContain('assetId');
  });

  it('keeps an arrival inside the walls', () => {
    expect(arrivalInRoom({ x: 9, z: -1 }, { width: 6, depth: 4, height: 3 })).toEqual({ x: 3, z: -1 });
  });
});

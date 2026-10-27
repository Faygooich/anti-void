import { describe, expect, it } from 'vitest';
import type { Zone } from '../types/interaction';
import { withZoneShape, zoneHeight, zoneShape } from './zone';

const ROOM_H = 4.5;

describe('zones as shapes for the 3D handles', () => {
  it('a circle is a cylinder, a rectangle a box, standing on the zone\'s offset', () => {
    const circle: Zone = { shape: 'circle', radius: 2, w: 4, d: 4, height: 3, offset: { x: 1, y: 0.5, z: -1 } };
    expect(zoneShape(circle, ROOM_H)).toEqual({ kind: 'cylinder', x: 1, y: 2, z: -1, r: 2, h: 3 });
    const rect: Zone = { shape: 'rect', radius: 0, w: 4, d: 2, height: 2, yaw: 30 };
    expect(zoneShape(rect, ROOM_H)).toEqual({ kind: 'box', x: 0, y: 1, z: 0, w: 4, h: 2, d: 2, yaw: 30 });
  });

  it('looking at a zone changes nothing: an endless one stays endless, no empty offset or turn appears', () => {
    const old: Zone = { shape: 'circle', radius: 1.5, w: 3, d: 3 };
    expect(zoneHeight(old, ROOM_H)).toBe(ROOM_H);
    expect(withZoneShape(old, zoneShape(old, ROOM_H), ROOM_H)).toEqual(old);
    const rect: Zone = { shape: 'rect', radius: 0, w: 4, d: 2, height: 2 };
    expect(withZoneShape(rect, zoneShape(rect, ROOM_H), ROOM_H)).toEqual(rect);
  });

  it('a pulled face gives the zone a height and an offset, within the fields\' limits', () => {
    const old: Zone = { shape: 'rect', radius: 0, w: 4, d: 2 };
    const shape = zoneShape(old, ROOM_H);
    if (shape.kind !== 'box') throw new Error('a box');
    const next = withZoneShape(old, { ...shape, h: 2, y: 1, w: 0.02, yaw: 45 }, ROOM_H);
    expect(next.height).toBe(2);
    expect(next.w).toBe(0.3);
    expect(next.yaw).toBe(45);
    expect(next.offset).toBeUndefined();
    const raised = withZoneShape(old, { ...shape, h: 2, y: 3 }, ROOM_H);
    expect(raised.offset).toEqual({ x: 0, y: 2, z: 0 });
  });
});

import { describe, expect, it } from 'vitest';
import { createSpatialObject, createWallObject } from '../model/subspace';
import { heightGap, objectSpan, reachDistance } from './context';

const room = { width: 8, depth: 8, height: 4.5 };

describe('reach in 3D: the gap in height between a body and an object', () => {
  it('shares a height with an ordinary object, so the old floor distance stays', () => {
    const chair = createSpatialObject('Стул', 2, 0);
    expect(objectSpan(chair, room)).toEqual({ bottom: 0, top: 1 });
    expect(heightGap(chair, room, 0)).toBe(0);
    expect(reachDistance(chair, room, 0, 0, 0)).toBeCloseTo(2);
    // A low jump still reaches it: her body (1.7 m) overlaps the chair's 1 m.
    expect(heightGap(chair, room, 0.8)).toBe(0);
  });

  it('a lamp under the ceiling is far from someone on the floor, and near enough from a ladder', () => {
    const lamp = { ...createSpatialObject('Лампа', 0, 0), position: { x: 0, y: 3.5, z: 0 } };
    expect(heightGap(lamp, room, 0)).toBeCloseTo(3.5 - 1.7);
    expect(reachDistance(lamp, room, 1, 0, 0)).toBeCloseTo(Math.hypot(1, 1.8));
    expect(heightGap(lamp, room, 2)).toBe(0);
  });

  it('falls away below an object too (a jump over a low thing, an object under a platform)', () => {
    const rug = { ...createSpatialObject('Коврик', 0, 0), size: { w: 1, h: 0.1 } };
    expect(heightGap(rug, room, 1.5)).toBeCloseTo(1.4);
  });

  it('a poster is measured by its size around its spot on the wall, a rug on the floor at its own height', () => {
    const poster = createWallObject('Постер', 'north', 0, 3.5);
    const span = objectSpan(poster, room);
    expect(span.bottom).toBeCloseTo(3.5 - 0.8);
    expect(span.top).toBeCloseTo(3.5 + 0.8);
    expect(heightGap(poster, room, 0)).toBeCloseTo(2.7 - 1.7);
    const hatch = createWallObject('Люк', 'floor', 0, 0);
    expect(objectSpan(hatch, room)).toEqual({ bottom: 0, top: 0 });
  });
});

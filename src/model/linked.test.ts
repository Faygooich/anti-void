import { describe, expect, it } from 'vitest';
import { anotherLinked, followLinked, linkedWith, makeLinked, sameLinked, unlinked } from './linked';
import { createSpatialObject, createWallObject } from './subspace';

describe('linked copies', () => {
  const lamp = makeLinked({ ...createSpatialObject('Лампа', 1, 2), localVars: { яркость: 1 } });

  it('a copy stands aside with the same rules and look', () => {
    const copy = anotherLinked(lamp);
    expect(copy.id).not.toBe(lamp.id);
    expect(copy.link).toBe(lamp.link);
    expect(copy.kind === 'spatial' && copy.position.x).toBeCloseTo(1.8);
    expect(sameLinked(copy, lamp)).toBe(true);
    expect(linkedWith([lamp, copy, createSpatialObject('другое', 0, 0)], lamp).map((o) => o.id)).toEqual([copy.id]);
  });

  it('an edit to one reaches the copy, which keeps its own place and variables', () => {
    const copy = { ...anotherLinked(lamp), localVars: { яркость: 5 } };
    const edited = { ...lamp, name: 'Фонарь', scale: 2, rules: [{ id: 'r1', enabled: true, trigger: { type: 'interact' as const }, conditions: [], actions: [], cooldown: 0 }] };
    const next = followLinked(copy, edited)!;
    expect(next.name).toBe('Фонарь');
    expect(next.scale).toBe(2);
    expect(next.rules).toEqual(edited.rules);
    expect(next.id).toBe(copy.id);
    expect(next.localVars).toEqual({ яркость: 5 });
    expect(next.kind === 'spatial' && next.position).toEqual(copy.kind === 'spatial' && copy.position);
  });

  it('a group or a walk under way stays with its own object', () => {
    const copy = anotherLinked(lamp);
    const grouped = { ...lamp, group: { id: 'g', name: 'Свет' }, path: { points: [{ x: 0, z: 0 }], start: 0, speed: 1, loop: false } };
    const next = followLinked(copy, grouped)!;
    expect(next.group).toBeUndefined();
    expect(next.path).toBeUndefined();
  });

  it('a poster does not follow a standing object; unlinking lets go', () => {
    const poster = { ...createWallObject('p', 'north', 0, 1), link: lamp.link };
    expect(followLinked(poster, lamp)).toBeNull();
    expect(unlinked(lamp).link).toBeUndefined();
  });
});

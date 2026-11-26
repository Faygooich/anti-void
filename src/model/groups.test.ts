import { describe, expect, it } from 'vitest';
import type { GroupObject, RoomDimensions, SpatialObject, SubspaceObject, WallObject } from '../types/subspace';
import { clampShift, duplicateGroup, groupAnchor, makeGroup, nextGroupName, scaleGroup, shiftGroup, shiftMembers, turnGroup, ungroupMembers } from './groups';
import { objectSchema, subspaceSchema } from './schemas';
import { createEmptySubspace, createSpatialObject, createWallObject } from './subspace';
import { ancestors, byId, canNest, descendants, newGroupObject, thingsAsShown, thingsIn, tidyParents } from './tree';

const room: RoomDimensions = { width: 10, depth: 8, height: 4 };
const at = (o: SubspaceObject) => (o as SpatialObject).position;
const inside = <T extends SubspaceObject>(o: T, parent: string): T => ({ ...o, parent });

describe('groups as folders', () => {
  it('names a new group by the first free number', () => {
    expect(nextGroupName([newGroupObject('g1', 'Группа 1', at(createSpatialObject('a', 0, 0)))], 'Группа')).toBe('Группа 2');
  });

  it('reads the tree out of the flat list: what a group holds at any depth, and the groups around an object', () => {
    const cafe = newGroupObject('cafe', 'Кафе', { x: 0, y: 0, z: 0 });
    const table = newGroupObject('table', 'Столик', { x: 0, y: 0, z: 0 }, 'cafe');
    // The list is not in tree order: a chair before its table, the table before the café.
    const chair = inside(createSpatialObject('стул', 1, 0), 'table');
    const door = createSpatialObject('дверь', 2, 0);
    const objects = [chair, door, table, cafe];
    expect(descendants('cafe', objects).map((o) => o.name)).toEqual(['стул', 'Столик']);
    expect(thingsIn('cafe', objects).map((o) => o.name)).toEqual(['стул']);
    expect(ancestors(chair, byId(objects)).map((g) => g.name)).toEqual(['Столик', 'Кафе']);
  });

  it('hides and locks what is in a hidden or locked group, each keeping its own flag', () => {
    const g = { ...newGroupObject('g', 'Свет', { x: 0, y: 0, z: 0 }), visible: false, locked: true };
    const lamp = inside(createSpatialObject('лампа', 0, 0), 'g');
    const shown = thingsAsShown([g, lamp, createSpatialObject('стол', 1, 0)]);
    expect(shown.map((o) => [o.name, o.visible, !!o.locked])).toEqual([
      ['лампа', false, true],
      ['стол', true, false],
    ]);
    expect(lamp.visible).toBe(true);
  });

  it('keeps groups within 5 levels and never inside themselves', () => {
    const chain: GroupObject[] = [];
    for (let i = 0; i < 5; i++) chain.push(newGroupObject(`g${i}`, `${i}`, { x: 0, y: 0, z: 0 }, i ? `g${i - 1}` : undefined));
    const thing = createSpatialObject('a', 0, 0);
    expect(canNest(thing, chain[4]!, chain)).toBe(true);
    expect(canNest(newGroupObject('x', 'x', { x: 0, y: 0, z: 0 }), chain[4]!, chain)).toBe(false);
    expect(canNest(chain[0]!, chain[3]!, chain)).toBe(false);
  });

  it('drops a parent that names no group, closes a loop or goes too deep', () => {
    const a = newGroupObject('a', 'a', { x: 0, y: 0, z: 0 }, 'b');
    const b = newGroupObject('b', 'b', { x: 0, y: 0, z: 0 }, 'a');
    const lost = inside(createSpatialObject('lost', 0, 0), 'nowhere');
    const fixed = tidyParents([a, b, lost]);
    expect(fixed.find((o) => o.name === 'lost')!.parent).toBeUndefined();
    // One of the two in the loop lets go; the other may stay in it.
    expect(fixed.filter((o) => o.parent).length).toBeLessThanOrEqual(1);
  });

  it('makes a group around the outermost of what is picked, where they all were', () => {
    const outer = newGroupObject('outer', 'Кафе', { x: 0, y: 0, z: 0 });
    const a = inside(createSpatialObject('a', -2, 1), 'outer');
    const b = inside({ ...createSpatialObject('b', 4, 3), position: { x: 4, y: 1, z: 3 } }, 'outer');
    const made = makeGroup([a, b], [outer, a, b], 'Столик', room)!;
    expect(made.group).toMatchObject({ kind: 'group', name: 'Столик', parent: 'outer', position: { x: 1, y: 0, z: 2 } });
    expect(made.members.map((o) => o.parent)).toEqual([made.group.id, made.group.id]);
  });

  it('takes a group apart into the group around it', () => {
    const outer = newGroupObject('outer', 'Кафе', { x: 0, y: 0, z: 0 });
    const g = newGroupObject('g', 'Столик', { x: 0, y: 0, z: 0 }, 'outer');
    const a = inside(createSpatialObject('a', 0, 0), 'g');
    expect(ungroupMembers(g, [outer, g, a]).map((o) => o.parent)).toEqual(['outer']);
  });

  it('moves standing objects and posters together, posters only within their surface', () => {
    const spatial = createSpatialObject('box', 0, 0);
    const poster = createWallObject('poster', 'north', 1, 2);
    const rug = createWallObject('rug', 'floor', 0, 0);
    const [s, p, r] = shiftMembers([spatial, poster, rug], { x: 1, y: 0.5, z: 1 }, room) as [SpatialObject, WallObject, WallObject];
    expect(s.position).toEqual({ x: 1, y: 0.5, z: 1 });
    // The north wall runs along x; z would lift the poster off it, so only x and the height change.
    expect(p.local).toEqual({ x: 2, y: 2.5 });
    // The floor's local y points north (towards -z).
    expect(r.local).toEqual({ x: 1, y: -1 });
  });

  it('moves a group with all it holds and its point, stopping at the room edge', () => {
    const g = newGroupObject('g', 'Г', { x: 1, y: 0, z: 0 });
    const inner = newGroupObject('h', 'Внутри', { x: 3, y: 0, z: 0 }, 'g');
    const a = inside(createSpatialObject('a', 3, 0), 'h');
    const b = inside(createSpatialObject('b', 0, 0), 'g');
    const moved = new Map(shiftGroup(g, [g, inner, a, b], { x: 5, y: -2, z: 0 }, room).map((o) => [o.id, o]));
    expect(clampShift([a, b], { x: 5, y: -2, z: 0 }, room)).toEqual({ x: 2, y: 0, z: 0 });
    expect([at(moved.get('g')!).x, at(moved.get('h')!).x, at(moved.get(a.id)!).x, at(moved.get(b.id)!).x]).toEqual([3, 5, 5, 2]);
  });

  it('turns a group round its point: objects go round and turn, the groups inside keep count', () => {
    const g = newGroupObject('g', 'Г', { x: 0, y: 0, z: 0 });
    const inner = newGroupObject('h', 'Внутри', { x: 1, y: 0, z: 0 }, 'g');
    const a = inside({ ...createSpatialObject('a', 2, 0), billboard: 'none' as const }, 'h');
    const moved = new Map(turnGroup(g, [g, inner, a], 90, room).map((o) => [o.id, o]));
    const p = at(moved.get(a.id)!);
    expect(p.x).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(-2);
    expect((moved.get(a.id) as SpatialObject).rotation).toBeCloseTo(90);
    expect(at(moved.get('h')!).z).toBeCloseTo(-1);
    expect([(moved.get('g') as GroupObject).rotation, (moved.get('h') as GroupObject).rotation]).toEqual([90, 90]);
    expect(at(moved.get('g')!)).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('grows a group round its point, sizes and distances alike', () => {
    const g = newGroupObject('g', 'Г', { x: 0, y: 0, z: 0 });
    const a = inside(createSpatialObject('a', 1, 0), 'g');
    const { list, factor } = scaleGroup(g, [g, a], 2, room);
    const moved = new Map(list.map((o) => [o.id, o]));
    expect(factor).toBe(2);
    expect(at(moved.get(a.id)!).x).toBeCloseTo(2);
    expect((moved.get(a.id) as SpatialObject).scale).toBe(2);
    expect((moved.get('g') as GroupObject).scale).toBe(2);
  });

  it('lets an object outside the room stay out without holding the others back', () => {
    const out = { ...createSpatialObject('out', 20, 0), unbounded: true };
    expect(clampShift([out, createSpatialObject('in', 0, 0)], { x: 3, y: 0, z: 0 }, room).x).toBe(3);
  });

  it('puts a new group at the middle of its spread and its lowest point', () => {
    const a = createSpatialObject('a', -2, 1);
    const b = { ...createSpatialObject('b', 4, 3), position: { x: 4, y: 1, z: 3 } };
    expect(groupAnchor([a, b], room)).toEqual({ x: 1, y: 0, z: 2 });
  });

  it('copies a group with everything in it under new ids, its rules naming the copies', () => {
    const g = newGroupObject('g', 'Стол', { x: 0, y: 0, z: 0 });
    const lamp = inside(createSpatialObject('лампа', 0, 0), 'g');
    const knob = { ...inside(createWallObject('кнопка', 'north', 0, 2), 'g'), rules: [{ id: 'r', enabled: true, trigger: { type: 'click' as const }, conditions: [], actions: [{ type: 'setVisibility' as const, mode: 'toggle' as const, target: { kind: 'object' as const, id: lamp.id } }], cooldown: 0 }] };
    const copies = duplicateGroup(g, [g, lamp, knob], room);
    const top = copies[0]!;
    expect(top).toMatchObject({ kind: 'group', name: 'Стол' });
    expect(top.id).not.toBe('g');
    expect(copies.slice(1).every((c) => c.parent === top.id)).toBe(true);
    const lampCopy = copies.find((c) => c.name === 'лампа')!;
    expect(copies.find((c) => c.name === 'кнопка')!.rules[0]!.actions[0]).toMatchObject({ target: { kind: 'object', id: lampCopy.id } });
    expect(at(top).x).toBeCloseTo(0.6);
  });

  it('keeps groups and parents through the object schema (server and saved files)', () => {
    const g = newGroupObject('g_1', 'Группа 1', { x: 1, y: 0, z: 2 });
    expect(objectSchema.parse(JSON.parse(JSON.stringify(g)))).toEqual(g);
    const a = inside(createSpatialObject('a', 0, 0), 'g_1');
    expect(objectSchema.parse(JSON.parse(JSON.stringify(a))).parent).toBe('g_1');
  });
});

describe('rooms from before groups were folders', () => {
  it('turns each old group mark into a group object, standing where its X/Y/Z were', () => {
    const s = createEmptySubspace('Кафе');
    const mark = { id: 'g_old', name: 'Столик' };
    const door = createSpatialObject('дверь', 4, 0);
    const a = { ...createSpatialObject('стол', -2, 1), group: mark };
    const b = { ...createSpatialObject('стул', 2, 3), group: mark };
    const alone = { ...createSpatialObject('один', 0, 0), group: { id: 'g_lone', name: 'Один' } };
    const raw = JSON.parse(JSON.stringify({ ...s, objects: [door, a, b, alone] }));
    const parsed = subspaceSchema.parse(raw);
    expect(parsed.objects.map((o) => [o.kind, o.name, o.parent ?? null])).toEqual([
      ['spatial', 'дверь', null],
      ['group', 'Столик', null],
      ['spatial', 'стол', 'g_old'],
      ['spatial', 'стул', 'g_old'],
      ['spatial', 'один', null],
    ]);
    expect(at(parsed.objects[1]!)).toEqual({ x: 0, y: 0, z: 2 });
    expect(parsed.objects.some((o) => 'group' in o)).toBe(false);
    // Parsed again it stays as it is.
    expect(subspaceSchema.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
  });
});

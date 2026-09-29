import { describe, expect, it } from 'vitest';
import type { RoomDimensions, SubspaceObject } from '../types/subspace';
import { clampShift, duplicateGroup, groupAnchor, groupOf, grouped, groupsOf, nextGroupName, shiftMembers, ungrouped } from './groups';
import { objectSchema } from './schemas';
import { createSpatialObject, createWallObject } from './subspace';

const room: RoomDimensions = { width: 10, depth: 8, height: 4 };

describe('object groups', () => {
  it('finds groups in list order and drops a mark left on one object', () => {
    const [a, b] = grouped([createSpatialObject('a', 0, 0), createSpatialObject('b', 1, 0)], 'Группа 1');
    const [c] = grouped([createSpatialObject('c', 2, 0)], 'Группа 2');
    const objects = [a!, createSpatialObject('free', 3, 0), b!, c!];
    const groups = [...groupsOf(objects).values()];
    expect(groups.map((g) => [g.name, g.members.map((o) => o.name)])).toEqual([['Группа 1', ['a', 'b']]]);
    expect(groupOf(objects, c!)).toBeNull();
    expect(groupOf(objects, b!)?.members.length).toBe(2);
    expect(ungrouped(a!).group).toBeUndefined();
  });

  it('names a new group by the first free number', () => {
    const objects = grouped([createSpatialObject('a', 0, 0), createSpatialObject('b', 1, 0)], 'Группа 1');
    expect(nextGroupName(objects, 'Группа')).toBe('Группа 2');
  });

  it('moves standing objects and posters together, posters only within their surface', () => {
    const spatial = createSpatialObject('box', 0, 0);
    const poster = createWallObject('poster', 'north', 1, 2);
    const rug = { ...createWallObject('rug', 'floor', 0, 0) };
    const moved = shiftMembers([spatial, poster, rug], { x: 1, y: 0.5, z: 1 }, room);
    const [s, p, r] = moved as [Extract<SubspaceObject, { kind: 'spatial' }>, Extract<SubspaceObject, { kind: 'wall' }>, Extract<SubspaceObject, { kind: 'wall' }>];
    expect(s.position).toEqual({ x: 1, y: 0.5, z: 1 });
    // The north wall runs along x; z would lift the poster off it, so only x and the height change.
    expect(p.local).toEqual({ x: 2, y: 2.5 });
    // The floor's local y points north (towards -z).
    expect(r.local).toEqual({ x: 1, y: -1 });
  });

  it('stops the whole group where its first member reaches the room edge', () => {
    const members = [createSpatialObject('a', 3, 0), createSpatialObject('b', 0, 0)];
    expect(clampShift(members, { x: 5, y: -2, z: 0 }, room)).toEqual({ x: 2, y: 0, z: 0 });
    const [a, b] = shiftMembers(members, { x: 5, y: 0, z: 0 }, room) as Extract<SubspaceObject, { kind: 'spatial' }>[];
    expect([a!.position.x, b!.position.x]).toEqual([5, 2]);
  });

  it('lets an object outside the room stay out without holding the others back', () => {
    const out = { ...createSpatialObject('out', 20, 0), unbounded: true };
    expect(clampShift([out, createSpatialObject('in', 0, 0)], { x: 3, y: 0, z: 0 }, room).x).toBe(3);
  });

  it('anchors a group at the middle of its spread and its lowest point', () => {
    const a = createSpatialObject('a', -2, 1);
    const b = { ...createSpatialObject('b', 4, 3), position: { x: 4, y: 1, z: 3 } };
    expect(groupAnchor([a, b], room)).toEqual({ x: 1, y: 0, z: 2 });
  });

  it('copies a group as a new group of the same name', () => {
    const members = grouped([createSpatialObject('a', 0, 0), createWallObject('p', 'north', 0, 2)], 'Стол');
    const copies = duplicateGroup(members, room);
    expect(copies.map((c) => c.group?.name)).toEqual(['Стол', 'Стол']);
    expect(new Set(copies.map((c) => c.group?.id)).size).toBe(1);
    expect(copies[0]!.group!.id).not.toBe(members[0]!.group!.id);
    expect(copies.every((c, i) => c.id !== members[i]!.id)).toBe(true);
  });

  it('keeps the group mark through the room schema (server and saved files)', () => {
    const [a] = grouped([createSpatialObject('a', 0, 0), createSpatialObject('b', 1, 0)], 'Группа 1');
    expect(objectSchema.parse(JSON.parse(JSON.stringify(a))).group).toEqual(a!.group);
  });
});

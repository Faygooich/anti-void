import { describe, expect, it } from 'vitest';
import type { SubspaceObject } from '../types/subspace';
import { createNpcObject, createSpatialObject } from './subspace';
import { newGroupObject } from './tree';
import { dropPlan, treeFilter } from './treeView';
import { createDefaultCharacter } from './character';

const inside = <T extends SubspaceObject>(o: T, parent: string, id: string): T => ({ ...o, id, parent });
const at = { x: 0, y: 0, z: 0 };

// Кафе: Столики > (Столик у окна: стол, стул) ; Свет: лампа ; дверь (tag «выход»), бармен (NPC with a rule).
const tables = newGroupObject('g_tables', 'Столики', at);
const win = newGroupObject('g_win', 'Столик у окна', at, 'g_tables');
const table = inside(createSpatialObject('стол', 0, 0), 'g_win', 'o_table');
const chair = { ...inside(createSpatialObject('стул', 0, 0), 'g_win', 'o_chair'), visible: false };
const light = newGroupObject('g_light', 'Свет', at);
const lamp = { ...inside(createSpatialObject('лампа', 0, 0), 'g_light', 'o_lamp'), locked: true };
const door = { ...createSpatialObject('дверь', 0, 0), id: 'o_door', tags: ['выход'] };
const npc = { ...createNpcObject(createDefaultCharacter('бармен'), 0, 0), id: 'o_npc', name: 'бармен', rules: [{ id: 'r', enabled: true, trigger: { type: 'click' as const }, conditions: [], actions: [], cooldown: 0 }] };
const room: SubspaceObject[] = [tables, win, table, chair, light, lamp, door, npc];
const ids = (s: Set<string> | null) => (s ? [...s].sort() : null);

describe('the object list: search and filters', () => {
  it('shows everything when nothing is typed or chosen', () => {
    expect(treeFilter(room, '  ', null)).toBeNull();
  });

  it('finds a thing with the groups around it', () => {
    expect(ids(treeFilter(room, 'СТУ', null))).toEqual(['g_tables', 'g_win', 'o_chair']);
  });

  it('finds by a tag too', () => {
    expect(ids(treeFilter(room, 'выход', null))).toEqual(['o_door']);
  });

  it('a group found by its name comes whole', () => {
    expect(ids(treeFilter(room, 'у окна', null))).toEqual(['g_tables', 'g_win', 'o_chair', 'o_table']);
  });

  it('filters by kind, rules, hidden and locked, and keeps the groups alone', () => {
    expect(ids(treeFilter(room, '', 'npc'))).toEqual(['o_npc']);
    expect(ids(treeFilter(room, '', 'rules'))).toEqual(['o_npc']);
    expect(ids(treeFilter(room, '', 'hidden'))).toEqual(['g_tables', 'g_win', 'o_chair']);
    expect(ids(treeFilter(room, '', 'locked'))).toEqual(['g_light', 'o_lamp']);
    expect(ids(treeFilter(room, '', 'groups'))).toEqual(['g_light', 'g_tables', 'g_win']);
  });

  it('a search and a filter together', () => {
    expect(ids(treeFilter(room, 'ст', 'hidden'))).toEqual(['g_tables', 'g_win', 'o_chair']);
  });
});

describe('the object list: dropping a row', () => {
  it('into a group goes to its end', () => {
    expect(dropPlan(room, door, { kind: 'into', id: 'g_light' })).toEqual({ parent: 'g_light', index: 6 });
  });

  it('beside a row goes into that row’s group', () => {
    expect(dropPlan(room, door, { kind: 'before', id: 'o_table' })).toEqual({ parent: 'g_win', index: 2 });
    expect(dropPlan(room, lamp, { kind: 'after', id: 'o_door' })).toEqual({ parent: undefined, index: 6 });
  });

  it('never puts a group into itself or what is inside it', () => {
    expect(dropPlan(room, tables, { kind: 'into', id: 'g_win' })).toBeNull();
    expect(dropPlan(room, tables, { kind: 'before', id: 'o_chair' })).toBeNull();
  });
});

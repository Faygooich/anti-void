import { describe, expect, it } from 'vitest';
import { subspaceSchema } from './schemas';
import { createBoardObject, createEmptySubspace, createSpatialObject } from './subspace';
import { collectHuds, collectVars, renameVar } from './varUsage';
import type { InteractionRule } from '../types/interaction';
import type { SubspaceData } from '../types/subspace';
import type { ThingObject } from '../types/subspace';

const rule = (id: string, r: Partial<InteractionRule>): InteractionRule => ({ id, name: id, enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0, ...r });

function cafe(): SubspaceData {
  const s = createEmptySubspace('Кафе');
  s.varDefs = [{ name: 'coins', scope: 'player', initial: 5, remember: true }];
  s.variables = { takings: 3 };
  const counter = createSpatialObject('Стойка', 0, 0);
  counter.id = 'o_counter';
  counter.localVars = { cups: 1 };
  counter.rules = [
    rule('pay', {
      conditions: [{ type: 'variable', scope: 'player', name: 'coins', op: 'gte', value: 3 }],
      actions: [
        { type: 'setVar', scope: 'player', name: 'coins', op: 'sub', value: 3 },
        { type: 'setVar', scope: 'player', name: 'orders', op: 'add', value: 1 },
        { type: 'setVar', scope: 'subspace', name: 'takings', op: 'add', value: 3, useVar: true, from: { scope: 'local', name: 'price' } },
        { type: 'showText', text: 'Заказ №{player.orders}, {player.coins} осталось', seconds: 2 },
      ],
    }),
    rule('mood', { trigger: { type: 'varChanged', scope: 'subspace', name: 'mood' } }),
  ];
  const sign = createSpatialObject('Табличка', 1, 0);
  sign.id = 'o_sign';
  sign.name = 'Выручка {room.takings}';
  const board = createBoardObject('Постоянные', 2, 0, 'orders');
  board.id = 'o_board';
  s.objects = [counter, sign, board];
  s.achievements = [{ id: 'a1', name: '{player.orders} заказов', description: '', image: null }];
  return s;
}

describe('a new leaderboard', () => {
  // The server refuses a board that ranks by nothing, so the object was silently never made.
  it('is a valid object even in a room with no player variable', () => {
    const s = createEmptySubspace('Пусто');
    s.objects = [createBoardObject('Таблица лидеров', 0, 0, '')];
    expect(subspaceSchema.safeParse(s).error).toBeUndefined();
    expect((s.objects[0] as ThingObject).board!.name).toBe('score');
  });
});

const names = (s: SubspaceData) => [...collectVars(s).values()].map((u) => `${u.scope}:${u.name}`).sort();

describe('the list of variables gathers itself', () => {
  it('from every place a variable is used, each name once', () => {
    const vars = collectVars(cafe());
    expect([...vars.keys()].sort()).toEqual(['local:cups', 'local:price', 'player:coins', 'player:orders', 'subspace:mood', 'subspace:takings']);
    // coins: the list, a condition, a step, a text: one entry, four places.
    expect(vars.get('player:coins')!.places.map((p) => p.what).sort()).toEqual(['list', 'rule', 'rule', 'text']);
    expect(vars.get('player:orders')!.places.map((p) => p.what).sort()).toEqual(['achievement', 'board', 'rule', 'text']);
    expect(vars.get('subspace:takings')!.places.some((p) => p.what === 'text' && p.objectId === 'o_sign')).toBe(true);
  });

  it('a variable no rule, text or value uses any more is gone; one still used elsewhere stays', () => {
    const s = cafe();
    s.objects[0]!.rules = s.objects[0]!.rules.filter((r) => r.id !== 'mood');
    expect(names(s)).not.toContain('subspace:mood');
    s.objects[0]!.rules = [];
    // orders is still on the board and in the achievement; coins in the list.
    expect(names(s)).toEqual(['local:cups', 'player:coins', 'player:orders', 'subspace:takings']);
  });

  it('is the same after the room is saved and read back', () => {
    const s = cafe();
    const back = subspaceSchema.parse(JSON.parse(JSON.stringify(s)));
    expect(names(back)).toEqual(names(s));
  });

  it('does not depend on the order the rules and objects were made in', () => {
    const s = cafe();
    const t = cafe();
    t.objects[0]!.rules.reverse();
    t.objects.reverse();
    expect(names(t)).toEqual(names(s));
  });
});

describe('renaming a variable', () => {
  it('changes it in steps, conditions, triggers, texts, the board, the list and the values', () => {
    const s = cafe();
    const a = renameVar(s, 'player', 'orders', 'visits');
    expect(JSON.stringify(a.objects)).not.toMatch(/orders/);
    expect((a.objects.find((o) => o.id === 'o_board') as ThingObject).board!.name).toBe('visits');
    expect(a.achievements![0]!.name).toBe('{player.visits} заказов');
    // Untouched objects are not sent again.
    expect(a.objects.map((o) => o.id).sort()).toEqual(['o_board', 'o_counter']);
    const b = renameVar(s, 'subspace', 'takings', 'cash');
    expect(b.variables).toEqual({ cash: 3 });
    expect(b.objects.find((o) => o.id === 'o_sign')!.name).toBe('Выручка {room.cash}');
    const c = renameVar(s, 'local', 'cups', 'mugs');
    expect(c.objects[0]!.localVars).toEqual({ mugs: 1 });
    // Another scope's variable of the same name stays.
    const d = renameVar(s, 'subspace', 'coins', 'x');
    expect(d.objects).toEqual([]);
    expect(d.varDefs).toBeNull();
  });
});

describe('the room’s indicators', () => {
  it('each «Показать индикатор» once, by its id, with its words; its variable is in the list', () => {
    const s = cafe();
    s.objects[0]!.rules.push(
      rule('hud', {
        actions: [
          { type: 'showHud', key: 'h_coffee', label: 'Кофе', mode: 'variable', seconds: 0, audience: 'self', var: { scope: 'player', name: 'coffee' } },
          { type: 'showHud', key: 'h_coffee', label: 'Кофе', mode: 'variable', seconds: 0, audience: 'all', var: { scope: 'player', name: 'coffee' } },
        ],
      }),
    );
    s.objects[1]!.rules = [rule('t', { actions: [{ type: 'showHud', key: 'h_t', label: 'Готовлю', mode: 'progress', seconds: 5, audience: 'self' }] })];
    expect(collectHuds(s.objects)).toEqual([
      { key: 'h_coffee', caption: 'Кофе', objectId: 'o_counter' },
      { key: 'h_t', caption: 'Готовлю', objectId: 'o_sign' },
    ]);
    expect(collectVars(s).has('player:coffee')).toBe(true);
  });
});

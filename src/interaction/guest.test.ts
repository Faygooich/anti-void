import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { actionSchema, ruleSchema } from '../model/schemas';
import { createSpatialObject } from '../model/subspace';
import type { InteractionRule, VarDef, VarValue } from '../types/interaction';
import type { SubspaceObject } from '../types/subspace';
import { applyVarOp, fillText, moscowTime } from './context';
import { runLogic, type LogicWorld } from './engine';
import { chatMatches } from './triggers';

const room = { width: 12, depth: 12, height: 4.5 };
const guest = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false, username: 'masha', name: 'Маша' };

let n = 0;
const rule = (r: Partial<InteractionRule>): InteractionRule => ({ id: `g${++n}`, enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0, ...r });
function thing(rules: InteractionRule[]): SubspaceObject {
  const o = createSpatialObject('Стойка', 0, 0);
  o.rules = rules;
  return o;
}
const world = (objects: SubspaceObject[], pvars: Record<string, VarValue> = {}, defs: VarDef[] = [], vars: Record<string, VarValue> = {}): LogicWorld => ({
  objects,
  room,
  vars,
  ambience: createAmbience(),
  defs,
  playerVars: () => pvars,
});
const fire = (w: LogicWorld, objectId: string) => runLogic(w, [{ objectId, trigger: 'interact', player: guest, depth: 0 }], { now: 10, cooldowns: new Map(), clock: Date.UTC(2026, 9, 7, 20, 5) });

describe('player variables', () => {
  it('a coffee costs 3 coins: enough pays, too few goes to "иначе"', () => {
    const coins: VarDef = { name: 'монетки', scope: 'player', initial: 10, remember: true };
    const counter = thing([
      rule({
        conditions: [{ type: 'variable', scope: 'player', name: 'монетки', op: 'gte', value: 3 }],
        actions: [{ type: 'setVar', scope: 'player', name: 'монетки', op: 'sub', value: 3 }],
        else: [{ type: 'showText', text: 'Не хватает...', seconds: 2 }],
      }),
    ]);
    // Never set: the starting value from the list (10) is what the rules see.
    const rich = fire(world([counter], {}, [coins]), counter.id);
    expect(rich.playerVars).toEqual([{ playerId: 'p1', name: 'монетки', value: 7 }]);
    const poor = fire(world([counter], { монетки: 1 }, [coins]), counter.id);
    expect(poor.playerVars).toEqual([]);
    expect(poor.fx[0]).toMatchObject({ text: 'Не хватает...' });
  });

  it('the fifth coffee is a gift: counts orders, compares, starts over', () => {
    const counter = thing([
      rule({
        actions: [{ type: 'setVar', scope: 'player', name: 'заказы', op: 'add', value: 1 }],
      }),
      rule({
        conditions: [{ type: 'variable', scope: 'player', name: 'заказы', op: 'gte', value: 5 }],
        actions: [
          { type: 'showText', text: '{player.nick}, этот в подарок!', seconds: 2 },
          { type: 'setVar', scope: 'player', name: 'заказы', op: 'set', value: 0 },
        ],
      }),
    ]);
    const r = fire(world([counter], { заказы: 4 }), counter.id);
    expect(r.fx[0]).toMatchObject({ text: '@masha, этот в подарок!' });
    expect(r.playerVars).toEqual([{ playerId: 'p1', name: 'заказы', value: 0 }]);
  });

  it('takes a value from another variable (the price from "цена_капучино")', () => {
    const counter = thing([rule({ actions: [{ type: 'setVar', scope: 'player', name: 'монетки', op: 'sub', value: 0, useVar: true, from: { scope: 'subspace', name: 'цена' } }] })]);
    const r = fire(world([counter], { монетки: 10 }, [], { цена: 4 }), counter.id);
    expect(r.playerVars[0]?.value).toBe(6);
  });
});

describe('variable operations and texts', () => {
  it('−, ×, a random whole number in range', () => {
    expect(applyVarOp(10, 'sub', 3)).toBe(7);
    expect(applyVarOp(4, 'mul', 2.5)).toBe(10);
    for (let i = 0; i < 50; i++) {
      const v = applyVarOp(0, 'random', 2, 5) as number;
      expect(Number.isInteger(v) && v >= 2 && v <= 5).toBe(true);
    }
    expect(applyVarOp(0, 'random', 1, 6, () => 0.999)).toBe(6);
  });

  it('fills in the player, the time in Moscow and variables', () => {
    const o = createSpatialObject('Табличка', 0, 0);
    o.localVars = { color: 'синий' };
    const ctx = {
      object: o,
      vars: { score: 3 },
      playerVars: { coins: 12 },
      defs: new Map(),
      player: guest,
      distance: 0,
      clock: Date.UTC(2026, 9, 7, 20, 5),
    };
    expect(fillText('Привет, {player.nick}! У тебя {player.coins}. {time}, {date}, счёт {room.score}, {object.color}, {room.нет}, {score}', ctx)).toBe(
      'Привет, @masha! У тебя 12. 23:05, 07.10, счёт 3, синий, {room.нет}, {score}',
    );
    expect(fillText('{time.hours}:{time.minutes} {player.name}', ctx)).toBe('23:05 Маша');
    expect(moscowTime(Date.UTC(2026, 9, 7, 21, 30)).hours).toBe(0);
  });

  it('"содержит" ignores case', () => {
    const o = thing([rule({ conditions: [{ type: 'variable', scope: 'player', name: 'ответ', op: 'contains', value: 'КОФЕ' }], actions: [{ type: 'showText', text: 'да', seconds: 1 }] })]);
    expect(fire(world([o], { ответ: 'хочу кофе, пожалуйста' }), o.id).firedRules).toHaveLength(1);
  });
});

describe('menus, questions and chat', () => {
  it('a menu is a prompt for whoever set the rule off, its texts filled in', () => {
    const o = thing([
      rule({
        actions: [
          {
            type: 'showMenu',
            title: 'Кофейня',
            text: 'Что будешь, {player.name}?',
            buttons: [
              { label: 'Капучино', price: '3', image: null, signal: 'капучино' },
              { label: 'Чай', price: '2', image: null, signal: 'чай' },
            ],
          },
          { type: 'askPlayer', text: 'Имя на стаканчике?', scope: 'player', name: 'имя', signal: 'имя_есть', image: 'cup' },
        ],
      }),
    ]);
    const r = fire(world([o]), o.id);
    expect(r.prompts[0]).toMatchObject({ kind: 'menu', playerId: 'p1', objectId: o.id, text: 'Что будешь, Маша?', depth: 0 });
    expect(r.prompts[1]).toMatchObject({ kind: 'ask', name: 'имя', signal: 'имя_есть', image: 'cup' });
    // No picture: the window carries none.
    expect(r.prompts[0]).not.toHaveProperty('image');
  });

  it('chat words: any of them, any case, ё as е', () => {
    expect(chatMatches('кофе, чай', 'Можно ЧАЙ?')).toBe(true);
    expect(chatMatches('ёлка', 'елка тут')).toBe(true);
    expect(chatMatches('кофе', 'какао')).toBe(false);
    expect(chatMatches(' , ', 'что угодно')).toBe(false);
  });
});

describe('the rule format', () => {
  it('reads the old variable steps as "Изменить переменную"', () => {
    expect(actionSchema.parse({ type: 'setLocalVar', name: 'n', op: 'add', value: 1 })).toEqual({ type: 'setVar', scope: 'local', name: 'n', op: 'add', value: 1 });
    expect(actionSchema.parse({ type: 'setSubspaceVar', name: 's', op: 'toggle', value: true })).toEqual({ type: 'setVar', scope: 'subspace', name: 's', op: 'toggle', value: true });
  });

  it('keeps menus, questions and chat triggers', () => {
    const r = rule({
      trigger: { type: 'chat', words: 'кофе', radius: 3 },
      actions: [
        { type: 'showMenu', title: 'Т', text: '', buttons: [{ label: 'a', price: '', image: null, signal: 'x' }] },
        { type: 'askPlayer', text: '?', scope: 'subspace', name: 'q', signal: '' },
      ],
    });
    expect(ruleSchema.parse(r)).toEqual(r);
  });
});

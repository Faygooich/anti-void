import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { subspaceSchema } from '../model/schemas';
import { createEmptySubspace, createSpatialObject } from '../model/subspace';
import type { InteractionRule } from '../types/interaction';
import type { SubspaceObject } from '../types/subspace';
import { runLogic, type LogicWorld } from './engine';
import { fillDeep, migrateText, parseToken, scanTokens, validVarName } from './substitutions';
import type { ThingObject } from '../types/subspace';

const guest = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false, username: 'masha', name: 'Маша' };
const room = { width: 10, depth: 10, height: 4 };
const rule = (r: Partial<InteractionRule>): InteractionRule => ({ id: 'r1', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0, ...r });

describe('the {…} words', () => {
  it('reads where.what, the same in every language', () => {
    expect(parseToken('player.nick')).toEqual({ kind: 'nick' });
    expect(parseToken('player.name')).toEqual({ kind: 'matia' });
    expect(parseToken('player.coins')).toEqual({ kind: 'var', scope: 'player', name: 'coins' });
    expect(parseToken('room.score')).toEqual({ kind: 'var', scope: 'subspace', name: 'score' });
    expect(parseToken(' object.open ')).toEqual({ kind: 'var', scope: 'local', name: 'open' });
    expect(parseToken('time.minutes')).toEqual({ kind: 'time', part: 'minutes' });
    expect(parseToken('date')).toEqual({ kind: 'date' });
    // The old Russian spellings and bare names are not words of the system any more.
    expect(parseToken('сейчас.время')).toBeNull();
    expect(parseToken('score')).toBeNull();
    expect(scanTokens('a {room.x} b {нет} {time}').map((t) => [t.start, t.end])).toEqual([
      [2, 10],
      [19, 25],
    ]);
  });

  it('new variable names are Latin, and a player variable is never nick or name', () => {
    expect(validVarName('subspace', 'cappuccino_total')).toBe(true);
    expect(validVarName('subspace', 'счёт')).toBe(false);
    expect(validVarName('subspace', '2x')).toBe(false);
    expect(validVarName('player', 'nick')).toBe(false);
    expect(validVarName('subspace', 'nick')).toBe(true);
  });

  it('fills every word of a step but never ids, choices or variable names', () => {
    const fill = (s: string) => s.replace('{x}', 'X');
    expect(fillDeep({ type: 'setVar', scope: 'player', name: '{x}', op: 'set', value: 'a{x}' }, fill)).toEqual({ type: 'setVar', scope: 'player', name: '{x}', op: 'set', value: 'aX' });
    expect(fillDeep({ type: 'sendSignal', name: 'go_{x}', target: { kind: 'tag', tag: 't{x}' } }, fill)).toEqual({ type: 'sendSignal', name: 'go_X', target: { kind: 'tag', tag: 'tX' } });
    const plain = { type: 'wait', seconds: 1 };
    expect(fillDeep(plain, fill)).toBe(plain);
  });
});

describe('the room fills {…} in any field', () => {
  const world = (objects: SubspaceObject[]): LogicWorld => ({ objects, room, vars: { score: 7 }, ambience: createAmbience(), defs: [], playerVars: () => ({ coins: 3 }) });
  const fire = (w: LogicWorld, objectId: string) => runLogic(w, [{ objectId, trigger: 'interact', player: guest, depth: 0 }], { now: 10, cooldowns: new Map(), clock: Date.UTC(2026, 9, 20, 11, 5) });

  it('in a text, a signal, a compared value, a thing given and an indicator', () => {
    const a = createSpatialObject('Стойка', 0, 0);
    const b = createSpatialObject('Дверь', 1, 0);
    a.localVars = { cups: 2 };
    a.rules = [
      rule({
        conditions: [{ type: 'variable', scope: 'player', name: 'coins', op: 'eq', value: '{player.coins}' }],
        actions: [
          { type: 'showText', text: '{player.nick}: {room.score}, {object.cups}, {time}', seconds: 2 },
          { type: 'giveItem', name: 'cup for {player.name}', image: null, droppable: false },
          { type: 'showHud', key: 'k', label: 'Score {room.score}', mode: 'text', seconds: 0, audience: 'self' },
          { type: 'showHud', key: 'v', label: 'Кофе', mode: 'variable', seconds: 0, audience: 'all', var: { scope: 'player', name: 'coins' } },
          { type: 'sendSignal', name: 'open_{room.score}', target: { kind: 'object', id: b.id } },
        ],
      }),
    ];
    b.rules = [rule({ id: 'r2', trigger: { type: 'signal', name: 'open_{room.score}' }, actions: [{ type: 'showText', text: 'opened', seconds: 1 }] })];
    const r = fire(world([a, b]), a.id);
    expect(r.fx[0]).toMatchObject({ text: '@masha: 7, 2, 14:05' });
    expect(r.items).toEqual([{ playerId: 'p1', item: expect.objectContaining({ name: 'cup for Маша' }) }]);
    // An indicator's words go to the screens as written: each player fills them in, live.
    expect(r.fx.filter((f) => f.kind === 'hud')).toEqual([
      { kind: 'hud', playerId: 'p1', key: 'k', label: 'Score {room.score}', mode: 'text', seconds: 0, objectId: a.id },
      { kind: 'hud', playerId: null, key: 'v', label: 'Кофе: {player.coins}', mode: 'text', seconds: 0, objectId: a.id },
    ]);
    expect(r.fx.some((f) => f.kind === 'text' && f.text === 'opened')).toBe(true);
  });
});

describe('rooms from before 26w43a', () => {
  it('rewrites the old words to the new ones', () => {
    const local = (n: string) => n === 'цвет';
    const roomVar = (n: string) => n === 'счёт';
    expect(migrateText('Привет, {игрок.ник}! {игрок.имя} {сейчас.время} {сейчас.часы}:{сейчас.минуты}', local, roomVar)).toBe('Привет, {player.nick}! {player.name} {time} {time.hours}:{time.minutes}');
    expect(migrateText('{now.time} {player.nick} {игрок.монетки}', local, roomVar)).toBe('{time} {player.nick} {player.монетки}');
    expect(migrateText('{счёт} {цвет} {нет}', local, roomVar)).toBe('{room.счёт} {object.цвет} {нет}');
  });

  it('a whole saved room reads in the new words, and again unchanged', () => {
    const data = createEmptySubspace('Кафе');
    const sign = createSpatialObject('Табличка', 0, 0);
    sign.localVars = { цвет: 'синий' };
    sign.sign = { text: 'Сейчас {сейчас.время}, счёт {счёт}, {цвет}' } as ThingObject['sign'];
    sign.rules = [rule({ actions: [{ type: 'setVar', scope: 'subspace', name: 'заказы', op: 'add', value: 1 }, { type: 'showText', text: '{заказы} для {игрок.ник}', seconds: 2 }] })];
    const raw = JSON.parse(JSON.stringify({ ...data, objects: [sign], variables: { счёт: 1 } }));
    const once = subspaceSchema.parse(raw);
    const o = once.objects[0] as ThingObject;
    expect(o.sign?.text).toBe('Сейчас {time}, счёт {room.счёт}, {object.цвет}');
    expect(o.rules[0]!.actions[1]).toMatchObject({ text: '{room.заказы} для {player.nick}' });
    // A variable's own name stays.
    expect(o.rules[0]!.actions[0]).toMatchObject({ name: 'заказы' });
    expect(subspaceSchema.parse(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});

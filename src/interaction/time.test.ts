import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { newSign } from '../model/look';
import { ruleSchema, subspaceSchema } from '../model/schemas';
import { createEmptySubspace, createSpatialObject } from '../model/subspace';
import type { InteractionAction, InteractionRule } from '../types/interaction';
import type { SubspaceObject } from '../types/subspace';
import { NOBODY, runLogic, type LogicWorld } from './engine';
import type { ThingObject } from '../types/subspace';

const room = { width: 12, depth: 12, height: 4.5 };
const guest = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false };
let n = 0;
const rule = (r: Partial<InteractionRule>): InteractionRule => ({ id: `t${++n}`, enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0, ...r });
function thing(rules: InteractionRule[]): SubspaceObject {
  const o = createSpatialObject('Часы', 0, 0);
  o.rules = rules;
  return o;
}
const world = (objects: SubspaceObject[]): LogicWorld => ({ objects, room, vars: {}, ambience: createAmbience() });
const fire = (o: SubspaceObject, player = guest) => runLogic(world([o]), [{ objectId: o.id, trigger: 'interact', player, depth: 0 }], { now: 10, cooldowns: new Map() });
const say = (text: string): InteractionAction => ({ type: 'showText', text, seconds: 1 });
const texts = (r: ReturnType<typeof runLogic>) => r.fx.flatMap((f) => (f.kind === 'text' ? [f.text] : []));

describe('repeat, one of, chance', () => {
  it('repeats the steps after it, pauses included', () => {
    const o = thing([rule({ actions: [say('старт'), { type: 'repeat', times: 3 }, say('тик')] })]);
    expect(texts(fire(o))).toEqual(['старт', 'тик', 'тик', 'тик']);
    const p = thing([rule({ actions: [{ type: 'repeat', times: 2 }, say('а'), { type: 'wait', seconds: 1 }] })]);
    const r = fire(p);
    expect(texts(r)).toEqual(['а']);
    expect(r.paused[0]?.actions.map((a) => a.type)).toEqual(['showText', 'wait']);
  });

  it('runs one of the next steps and goes on after them', () => {
    const o = thing([rule({ actions: [{ type: 'oneOf', count: 3 }, say('a'), say('b'), say('c'), say('конец')] })]);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const t = texts(fire(o));
      expect(t).toHaveLength(2);
      expect(t[1]).toBe('конец');
      seen.add(t[0]!);
    }
    expect(seen).toEqual(new Set(['a', 'b', 'c']));
  });

  it('a chance of 0 never passes, of 100 always does', () => {
    expect(fire(thing([rule({ conditions: [{ type: 'chance', percent: 0 }], actions: [say('x')] })])).firedRules).toHaveLength(0);
    expect(fire(thing([rule({ conditions: [{ type: 'chance', percent: 100 }], actions: [say('x')] })])).firedRules).toHaveLength(1);
  });
});

describe('rules without a player', () => {
  it('steps about whoever set it off do nothing; the world still changes', () => {
    const o = thing([rule({ actions: [{ type: 'showImage', assetId: null, seconds: 1 }, { type: 'setEnabled', mode: 'off' }, { type: 'setVar', scope: 'player', name: 'n', op: 'add', value: 1 }] })]);
    const r = fire(o, NOBODY);
    expect(r.fx).toEqual([]);
    expect(r.ops.some((op) => op.op === 'objectUpdate' && !op.object.enabled)).toBe(true);
  });

  it('asks the authority to stop the waits of target objects, and shows indicators', () => {
    const o = thing([rule({ actions: [{ type: 'cancelWaits' }, { type: 'showHud', key: 'k', label: 'Готовлю', mode: 'progress', seconds: 10, audience: 'all' }] })]);
    const r = fire(o);
    expect(r.cancels).toEqual([o.id]);
    expect(r.fx).toEqual([{ kind: 'hud', playerId: null, key: 'k', label: 'Готовлю', mode: 'progress', seconds: 10, objectId: o.id }]);
  });

  it('switches the ambient sound', () => {
    const o = thing([rule({ actions: [{ type: 'setLoopSound', mode: 'toggle' }] })]) as ThingObject;
    o.loop = { assetId: null, on: true, volume: 0.5, radius: 5 };
    const r = fire(o);
    const op = r.ops[0];
    expect(op?.op === 'objectUpdate' && (op.object as ThingObject).loop?.on).toBe(false);
  });
});

describe('the format', () => {
  it('keeps the new triggers, signs, sounds and a sleeping room', () => {
    for (const trigger of [{ type: 'roomStart' }, { type: 'every', seconds: 5 }, { type: 'clock', hour: 23, minute: 0 }, { type: 'varChanged', scope: 'player', name: 'n' }, { type: 'playerJoin' }, { type: 'playerLeave' }] as const) {
      const r = rule({ trigger });
      expect(ruleSchema.parse(r)).toEqual(r);
    }
    const s = createEmptySubspace('Кафе');
    const sign = createSpatialObject('Вывеска', 0, 0);
    sign.sign = newSign('Выручка: {выручка}');
    sign.loop = { assetId: null, on: false, volume: 0.4, radius: 8 };
    s.objects.push(sign);
    s.logic = { savedAt: 5, waits: [{ at: 9, key: 'k', ruleId: 'r', objectId: sign.id, actions: [say('потом')], depth: 0, player: { id: 'p', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false } }] };
    const back = subspaceSchema.parse(JSON.parse(JSON.stringify(s)));
    expect((back.objects[0] as ThingObject).sign).toEqual(sign.sign);
    expect((back.objects[0] as ThingObject).loop).toEqual(sign.loop);
    expect(back.logic).toEqual(s.logic);
  });
});

import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { ruleSchema } from '../model/schemas';
import { createSpatialObject } from '../model/subspace';
import { newGroupObject } from '../model/tree';
import type { InteractionRule } from '../types/interaction';
import type { SubspaceObject } from '../types/subspace';
import { continueLogic, MAX_SIGNAL_DEPTH, runLogic, type LogicClock, type LogicWorld } from './engine';
import { inZone } from './triggers';

const room = { width: 12, depth: 12, height: 4.5 };
const guest = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false };
const other = { id: 'p2', position: { x: 5, y: 0, z: 5 }, moving: false, isOwner: false };

let n = 0;
function rule(r: Partial<InteractionRule>): InteractionRule {
  return { id: `r${++n}`, enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0, ...r };
}

function thing(name: string, rules: InteractionRule[], extra: Partial<SubspaceObject> = {}): SubspaceObject {
  const o = createSpatialObject(name, 0, 0);
  o.rules = rules;
  return { ...o, ...extra } as SubspaceObject;
}

const world = (objects: SubspaceObject[], vars: LogicWorld['vars'] = {}): LogicWorld => ({ objects, room, vars, ambience: createAmbience() });
const clock = (extra: Partial<LogicClock> = {}): LogicClock => ({ now: 10, cooldowns: new Map(), ...extra });
const updated = (r: ReturnType<typeof runLogic>, id: string) => r.ops.flatMap((op) => (op.op === 'objectUpdate' && op.object.id === id ? [op.object] : []))[0];

describe('logic: rules beyond their own object', () => {
  it('a counter switches a coffee machine on (another object as the target)', () => {
    const machine = thing('Машина', []);
    const counter = thing('Стойка', [rule({ actions: [{ type: 'setEnabled', mode: 'off', target: { kind: 'object', id: machine.id } }] })]);
    const r = runLogic(world([counter, machine]), [{ objectId: counter.id, trigger: 'interact', player: guest, depth: 0 }], clock());
    expect(updated(r, machine.id)?.enabled).toBe(false);
    expect(updated(r, counter.id)).toBeUndefined();
  });

  it('reaches every object with a tag, and a group as one thing (the lamps in it keep their own flags)', () => {
    const t1 = thing('Столик 1', [], { tags: ['столик'] });
    const t2 = thing('Столик 2', [], { tags: ['столик', 'у окна'] });
    const light = newGroupObject('g', 'Свет', { x: 0, y: 0, z: 0 });
    const lamp = thing('Лампа', [], { parent: 'g' });
    const lamp2 = thing('Лампа 2', [], { parent: 'g' });
    const button = thing('Кнопка', [
      rule({
        actions: [
          { type: 'setVisibility', mode: 'off', target: { kind: 'tag', tag: 'столик' } },
          { type: 'setVisibility', mode: 'off', target: { kind: 'object', id: 'g' } },
        ],
      }),
    ]);
    const r = runLogic(world([button, t1, t2, light, lamp, lamp2]), [{ objectId: button.id, trigger: 'interact', player: guest, depth: 0 }], clock());
    for (const o of [t1, t2, light]) expect(updated(r, o.id)?.visible).toBe(false);
    for (const o of [lamp, lamp2]) expect(updated(r, o.id)).toBeUndefined();
  });

  it('reads an old «Кому: группа» as the group itself', () => {
    const a = ruleSchema.parse(rule({ actions: [{ type: 'setVisibility', mode: 'off', target: { kind: 'group', id: 'g' } as never }] }));
    expect(a.actions[0]).toMatchObject({ target: { kind: 'object', id: 'g' } });
  });

  it('a signal sets off the receiving rules, and the player who started it comes along', () => {
    const machine = thing('Машина', [rule({ trigger: { type: 'signal', name: 'кофе' }, conditions: [{ type: 'playerState', state: 'guest' }], actions: [{ type: 'showText', text: 'Варю', seconds: 2 }] })]);
    const deaf = thing('Стул', [rule({ trigger: { type: 'signal', name: 'чай' }, actions: [{ type: 'showText', text: 'не я', seconds: 2 }] })]);
    const counter = thing('Стойка', [rule({ actions: [{ type: 'sendSignal', name: 'кофе', target: { kind: 'all' } }] })]);
    const r = runLogic(world([counter, machine, deaf]), [{ objectId: counter.id, trigger: 'interact', player: guest, depth: 0 }], clock());
    expect(r.fx).toEqual([{ kind: 'text', objectId: machine.id, text: 'Варю', seconds: 2 }]);
    expect(r.log.find((l) => l.objectId === machine.id)).toMatchObject({ outcome: 'fired', signal: 'кофе', from: counter.id, depth: 1, playerId: 'p1' });
  });

  it('a chain of signals stops at the depth limit and says so in the log', () => {
    const chain = Array.from({ length: 12 }, (_, i) => thing(`Звено ${i}`, []));
    chain.forEach((o, i) => {
      const next = chain[i + 1];
      o.rules = [rule({ trigger: { type: 'signal', name: 'дальше' }, actions: next ? [{ type: 'sendSignal', name: 'дальше', target: { kind: 'object', id: next.id } }] : [] })];
    });
    const r = runLogic(world(chain), [{ objectId: chain[0]!.id, trigger: 'signal', signal: 'дальше', player: guest, depth: 0 }], clock());
    expect(r.firedRules).toHaveLength(MAX_SIGNAL_DEPTH + 1);
    expect(r.log.at(-1)).toMatchObject({ outcome: 'depth', objectId: chain[MAX_SIGNAL_DEPTH + 1]!.id });
  });

  it('two objects signalling each other back and forth are stopped by the cooldown', () => {
    const a = thing('A', []);
    const b = thing('B', []);
    a.rules = [rule({ trigger: { type: 'signal', name: 'пинг' }, actions: [{ type: 'sendSignal', name: 'пинг', target: { kind: 'object', id: b.id } }] })];
    b.rules = [rule({ trigger: { type: 'signal', name: 'пинг' }, actions: [{ type: 'sendSignal', name: 'пинг', target: { kind: 'object', id: a.id } }] })];
    const r = runLogic(world([a, b]), [{ objectId: a.id, trigger: 'signal', signal: 'пинг', player: guest, depth: 0 }], clock());
    expect(r.firedRules).toHaveLength(2);
    expect(r.log.at(-1)?.outcome).toBe('cooldown');
  });

  it('a room out of budget stops the chain and logs it once', () => {
    const lamp = thing('Лампа', [rule({ actions: Array.from({ length: 10 }, () => ({ type: 'setGlow' as const, mode: 'toggle' as const, color: null, audience: 'all' as const })) })]);
    const r = runLogic(world([lamp]), [{ objectId: lamp.id, trigger: 'interact', player: guest, depth: 0 }], clock({ budget: 3 }));
    expect(r.spent).toBe(3);
    expect(r.log.filter((l) => l.outcome === 'budget')).toHaveLength(1);
  });
});

describe('logic: conditions', () => {
  const sign = (r: Partial<InteractionRule>) => thing('Табличка', [rule({ actions: [{ type: 'showText', text: 'да', seconds: 1 }], ...r })]);
  const fire = (o: SubspaceObject, vars: LogicWorld['vars'] = {}) => runLogic(world([o], vars), [{ objectId: o.id, trigger: 'interact', player: guest, depth: 0 }], clock());

  it('runs "иначе" when the conditions fail, and logs which one failed', () => {
    const o = sign({
      conditions: [{ type: 'always' }, { type: 'variable', scope: 'subspace', name: 'монетки', op: 'gte', value: 3 }],
      else: [{ type: 'showText', text: 'Не хватает...', seconds: 1 }],
    });
    const poor = fire(o, { монетки: 1 });
    expect(poor.fx).toEqual([{ kind: 'text', objectId: o.id, text: 'Не хватает...', seconds: 1 }]);
    expect(poor.log[0]).toMatchObject({ outcome: 'else', condition: 1 });
    expect(fire(o, { монетки: 5 }).fx[0]).toMatchObject({ text: 'да' });
  });

  it('"хотя бы одно" passes on any condition, "НЕ" turns a condition around', () => {
    const any = sign({ match: 'any', conditions: [{ type: 'objectDisabled' }, { type: 'playerState', state: 'guest' }] });
    expect(fire(any).firedRules).toHaveLength(1);
    const notGuest = sign({ conditions: [{ type: 'playerState', state: 'guest', not: true }] });
    const r = fire(notGuest);
    expect(r.firedRules).toHaveLength(0);
    expect(r.log[0]).toMatchObject({ outcome: 'failed', condition: 0 });
    const none = sign({ match: 'any', conditions: [{ type: 'objectDisabled' }] });
    expect(fire(none).log[0]).toMatchObject({ outcome: 'failed', condition: -1 });
  });
});

describe('logic: cooldowns and pauses', () => {
  it('a shared cooldown holds the rule for everyone; a personal one only for whoever set it off', () => {
    const shared = thing('Машина', [rule({ cooldown: 10, sharedCooldown: true, actions: [{ type: 'showText', text: 'варю', seconds: 1 }] })]);
    const c = clock();
    const w = world([shared]);
    expect(runLogic(w, [{ objectId: shared.id, trigger: 'interact', player: guest, depth: 0 }], c).firedRules).toHaveLength(1);
    const second = runLogic(w, [{ objectId: shared.id, trigger: 'interact', player: other, depth: 0 }], c);
    expect(second.firedRules).toHaveLength(0);
    expect(second.log[0]?.outcome).toBe('cooldown');

    const own = thing('Кнопка', [rule({ cooldown: 10, actions: [{ type: 'showText', text: 'ок', seconds: 1 }] })]);
    const c2 = clock();
    runLogic(world([own]), [{ objectId: own.id, trigger: 'interact', player: guest, depth: 0 }], c2);
    expect(runLogic(world([own]), [{ objectId: own.id, trigger: 'interact', player: other, depth: 0 }], c2).firedRules).toHaveLength(1);
  });

  it('copies of an object (same rule ids) keep their own cooldowns', () => {
    const r1 = rule({ cooldown: 10, actions: [{ type: 'showText', text: 'ок', seconds: 1 }] });
    const a = thing('Стул', [r1]);
    const b = thing('Стул', [structuredClone(r1)]);
    const c = clock();
    runLogic(world([a, b]), [{ objectId: a.id, trigger: 'interact', player: guest, depth: 0 }], c);
    expect(runLogic(world([a, b]), [{ objectId: b.id, trigger: 'interact', player: guest, depth: 0 }], c).firedRules).toHaveLength(1);
  });

  it('a pause carries on with the same targets and signals afterwards', () => {
    const machine = thing('Машина', [rule({ trigger: { type: 'signal', name: 'готово' }, actions: [{ type: 'setEnabled', mode: 'off' }] })]);
    const counter = thing('Стойка', [rule({ actions: [{ type: 'wait', seconds: 10 }, { type: 'sendSignal', name: 'готово', target: { kind: 'object', id: machine.id } }] })]);
    const w = world([counter, machine]);
    const first = runLogic(w, [{ objectId: counter.id, trigger: 'interact', player: guest, depth: 0 }], clock());
    expect(first.paused).toHaveLength(1);
    const later = continueLogic(w, first.paused[0]!, guest, clock());
    expect(updated(later, machine.id)?.enabled).toBe(false);
    expect(later.log[0]?.outcome).toBe('resumed');
  });
});

describe('logic: Матии an action works on', () => {
  it('everyone in the room, or everyone near the object', () => {
    const portal = thing('Свет', [rule({ actions: [{ type: 'showImage', assetId: null, seconds: 1, who: { kind: 'room' } }] })]);
    const all = runLogic(world([portal]), [{ objectId: portal.id, trigger: 'interact', player: guest, depth: 0 }], clock({ players: [guest, other] }));
    expect(all.fx.map((f) => ('playerId' in f ? f.playerId : null))).toEqual(['p1', 'p2']);
    const near = thing('Свет', [rule({ actions: [{ type: 'showImage', assetId: null, seconds: 1, who: { kind: 'near', radius: 2 } }] })]);
    const close = runLogic(world([near]), [{ objectId: near.id, trigger: 'interact', player: guest, depth: 0 }], clock({ players: [guest, other] }));
    expect(close.fx.map((f) => ('playerId' in f ? f.playerId : null))).toEqual(['p1']);
  });
});

describe('logic: a picture\'s caption', () => {
  it('goes with the shown picture, and is left out when empty', () => {
    const run = (caption?: string) => {
      const o = thing('Ключ', [rule({ actions: [{ type: 'showImage', assetId: null, seconds: 1, ...(caption !== undefined ? { caption } : {}) }] })]);
      return runLogic(world([o]), [{ objectId: o.id, trigger: 'interact', player: guest, depth: 0 }], clock()).fx[0];
    };
    expect(run('Старый ключ')).toMatchObject({ kind: 'image', caption: 'Старый ключ' });
    expect(run('')).not.toHaveProperty('caption');
    expect(run()).not.toHaveProperty('caption');
  });
});

describe('logic: the rule format', () => {
  it('reads old zone triggers as zones', () => {
    const old = (type: string, radius: number) => ruleSchema.parse({ id: 'z', enabled: true, trigger: { type, radius }, conditions: [], actions: [], cooldown: 0 });
    expect(old('proximity', 2).trigger).toEqual({ type: 'zone', edge: 'in', shape: 'circle', radius: 2, w: 4, d: 4 });
    expect(old('enterArea', 1.5).trigger).toMatchObject({ type: 'zone', edge: 'in', radius: 1.5 });
    expect(old('leaveArea', 3).trigger).toMatchObject({ type: 'zone', edge: 'out', radius: 3 });
  });

  it('keeps the new fields and lets old rules go without them', () => {
    const r = rule({ name: 'Заказ', match: 'any', sharedCooldown: true, conditions: [{ type: 'always', not: true }], else: [{ type: 'sendSignal', name: 'нет', target: { kind: 'tag', tag: 'столик' } }] });
    expect(ruleSchema.parse(r)).toEqual(r);
    const plain = { id: 'p', enabled: true, trigger: { type: 'click' }, conditions: [{ type: 'always' }], actions: [{ type: 'showText', text: 'x', seconds: 1 }], cooldown: 0 };
    expect(ruleSchema.parse(plain)).toEqual(plain);
  });

  it('zones: a circle by radius, a rectangle by its sides', () => {
    expect(inZone({ shape: 'circle', radius: 1, w: 0, d: 0 }, 0.7, 0.7)).toBe(true);
    expect(inZone({ shape: 'circle', radius: 1, w: 0, d: 0 }, 0.8, 0.8)).toBe(false);
    expect(inZone({ shape: 'rect', radius: 0, w: 4, d: 1 }, 1.9, 0.4)).toBe(true);
    expect(inZone({ shape: 'rect', radius: 0, w: 4, d: 1 }, 1.9, 0.6)).toBe(false);
  });

  it('zones in 3D: height, offset and turn; old endless zones ignore the height', () => {
    const tall = { shape: 'circle', radius: 1, w: 0, d: 0, height: 2 } as const;
    expect(inZone(tall, 0, 0, 0, 0)).toBe(true);
    expect(inZone(tall, 0, 0, 0, 1.5)).toBe(true); // feet in it
    expect(inZone(tall, 0, 0, 0, 2.5)).toBe(false); // over it
    const high = { shape: 'circle', radius: 1, w: 0, d: 0, height: 1, offset: { x: 0, y: 3, z: 0 } } as const;
    expect(inZone(high, 0, 0, 0, 0)).toBe(false); // the body (1.7 m) ends below it
    expect(inZone(high, 0, 0, 0, 1.5)).toBe(true); // her head reaches into it
    expect(inZone({ shape: 'circle', radius: 1, w: 0, d: 0 }, 0, 0, 0, 50)).toBe(true); // endless
    const moved = { shape: 'rect', radius: 0, w: 4, d: 1, offset: { x: 5, y: 0, z: 0 }, yaw: 90 } as const;
    expect(inZone(moved, 5, 1.9)).toBe(true); // turned a quarter: its long side runs along z
    expect(inZone(moved, 5, 2.1)).toBe(false);
    expect(inZone(moved, 6, 0)).toBe(false);
  });
});

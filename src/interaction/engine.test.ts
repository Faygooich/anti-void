import { describe, expect, it } from 'vitest';
import { createBlinkieObject, createSpatialObject } from '../model/subspace';
import { objectSchema } from '../model/schemas';
import type { InteractionRule } from '../types/interaction';
import { continueInteraction, runInteraction, type InteractionInput } from './engine';

const room = { width: 12, depth: 12, height: 4.5 };
const player = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false };

function door(rules: InteractionRule[]) {
  const obj = createSpatialObject('Дверь', 1, 0);
  obj.rules = rules;
  return obj;
}

const input = (object: ReturnType<typeof door>, extra: Partial<InteractionInput> = {}): InteractionInput => ({
  object,
  room,
  vars: {},
  trigger: 'interact',
  player,
  now: 10,
  cooldowns: new Map(),
  ...extra,
});

describe('interaction engine', () => {
  it('runs the door example: Interact → always → toggle animation, toggle collision, show text', () => {
    const obj = door([
      {
        id: 'r',
        enabled: true,
        trigger: { type: 'interact' },
        conditions: [{ type: 'always' }],
        actions: [
          { type: 'playAnimation', mode: 'toggle' },
          { type: 'setCollision', mode: 'toggle' },
          { type: 'showText', text: 'Открыто', seconds: 2 },
        ],
        cooldown: 0,
      },
    ]);
    const r = runInteraction(input(obj));
    expect(r.firedRules).toEqual(['r']);
    const op = r.ops[0];
    expect(op?.op).toBe('objectUpdate');
    if (op?.op === 'objectUpdate' && op.object.kind === 'spatial') {
      expect(op.object.animation.playing).toBe(true);
      expect(op.object.collision.enabled).toBe(false);
    }
    expect(r.fx).toEqual([{ kind: 'text', objectId: obj.id, text: 'Открыто', seconds: 2 }]);
    // The input object itself is never mutated.
    expect(obj.animation.playing).toBe(false);
  });

  it('ignores rules for other triggers and respects conditions', () => {
    const obj = door([
      { id: 'a', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'showText', text: 'клик', seconds: 1 }], cooldown: 0 },
      { id: 'b', enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'objectDisabled' }], actions: [{ type: 'showText', text: 'нет', seconds: 1 }], cooldown: 0 },
    ]);
    expect(runInteraction(input(obj)).firedRules).toEqual([]);
  });

  it('updates local and subspace variables and compares them', () => {
    const obj = door([
      {
        id: 'count',
        enabled: true,
        trigger: { type: 'interact' },
        conditions: [{ type: 'variable', scope: 'subspace', name: 'score', op: 'lt', value: 3 }],
        actions: [
          { type: 'setSubspaceVar', name: 'score', op: 'add', value: 1 },
          { type: 'setLocalVar', name: 'opened', op: 'toggle', value: true },
        ],
        cooldown: 0,
      },
    ]);
    const r = runInteraction(input(obj, { vars: { score: 2 } }));
    expect(r.ops).toContainEqual({ op: 'varSet', name: 'score', value: 3 });
    const upd = r.ops.find((o) => o.op === 'objectUpdate');
    expect(upd?.op === 'objectUpdate' && upd.object.localVars.opened).toBe(true);
    expect(runInteraction(input(obj, { vars: { score: 3 } })).firedRules).toEqual([]);
  });

  it('applies per-player cooldowns', () => {
    const obj = door([{ id: 'c', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'showText', text: 'x', seconds: 1 }], cooldown: 2 }]);
    const cooldowns = new Map<string, number>();
    expect(runInteraction(input(obj, { cooldowns, now: 1 })).firedRules).toHaveLength(1);
    expect(runInteraction(input(obj, { cooldowns, now: 2 })).firedRules).toHaveLength(0);
    expect(runInteraction(input(obj, { cooldowns, now: 3.5 })).firedRules).toHaveLength(1);
  });

  it('checks the distance condition against the object position', () => {
    const obj = door([{ id: 'd', enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'distance', op: 'lt', value: 0.5 }], actions: [{ type: 'showText', text: 'x', seconds: 1 }], cooldown: 0 }]);
    expect(runInteraction(input(obj)).firedRules).toHaveLength(0); // player is 1 m away
    expect(runInteraction(input(obj, { player: { ...player, position: { x: 0.8, y: 0, z: 0 } } })).firedRules).toHaveLength(1);
  });

  it('a blinkie sends only its user on, to a normalised @id and the chosen arrival point', () => {
    const obj = createBlinkieObject('Блинк', 0, 0);
    expect(objectSchema.safeParse(obj).success).toBe(true);
    expect(runInteraction(input(obj)).fx).toEqual([{ kind: 'portal', playerId: 'p1', handle: '', arrival: null }]);
    const action = obj.rules[0]!.actions[0]!;
    if (action.type !== 'goToSubspace') throw new Error('not a blinkie');
    Object.assign(action, { handle: ' @MatiYa ', customArrival: true, x: 2, z: -1.5 });
    expect(runInteraction(input(obj)).fx).toEqual([{ kind: 'portal', playerId: 'p1', handle: 'matiya', arrival: { x: 2, z: -1.5 } }]);
    Object.assign(action, { handle: 'a!' });
    expect(runInteraction(input(obj)).fx[0]).toMatchObject({ kind: 'portal', handle: '' });
  });

  it('a pause holds the rest of the rule back, and the rule does not fire again meanwhile', () => {
    const obj = door([
      {
        id: 'p',
        enabled: true,
        trigger: { type: 'interact' },
        conditions: [],
        actions: [
          { type: 'showText', text: 'раз', seconds: 1 },
          { type: 'wait', seconds: 1.5 },
          { type: 'setEnabled', mode: 'off' },
          { type: 'wait', seconds: 2 },
          { type: 'showText', text: 'два', seconds: 1 },
        ],
        cooldown: 0,
      },
    ]);
    const first = runInteraction(input(obj));
    expect(first.fx).toEqual([{ kind: 'text', objectId: obj.id, text: 'раз', seconds: 1 }]);
    expect(first.ops).toEqual([]);
    expect(first.paused).toHaveLength(1);
    const chain = first.paused[0]!;
    expect(chain).toMatchObject({ key: 'p:p1', ruleId: 'p', delay: 1.5 });

    expect(runInteraction(input(obj, { paused: new Set([chain.key]) })).firedRules).toEqual([]);
    expect(runInteraction(input(obj, { paused: new Set(['p:someone']) })).firedRules).toEqual(['p']);

    const second = continueInteraction({ object: obj, room, vars: {}, player }, chain);
    const upd = second.ops[0];
    expect(upd?.op === 'objectUpdate' && upd.object.enabled).toBe(false);
    expect(second.fx).toEqual([]);
    expect(second.paused).toMatchObject([{ key: 'p:p1', delay: 2 }]);

    const third = continueInteraction({ object: obj, room, vars: {}, player }, second.paused[0]!);
    expect(third.fx).toEqual([{ kind: 'text', objectId: obj.id, text: 'два', seconds: 1 }]);
    expect(third.paused).toEqual([]);
    expect(objectSchema.safeParse(obj).success).toBe(true);
  });
});

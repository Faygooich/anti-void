import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { createSpatialObject } from '../model/subspace';
import { newGroupObject } from '../model/tree';
import type { InteractionAction, InteractionRule } from '../types/interaction';
import type { GroupObject, SpatialObject, SubspaceObject } from '../types/subspace';
import { runLogic, type LogicClock, type LogicWorld } from './engine';

const room = { width: 12, depth: 12, height: 4.5 };
const guest = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false };
let n = 0;
const rule = (r: Partial<InteractionRule>): InteractionRule => ({ id: `r${++n}`, enabled: true, trigger: { type: 'click' }, conditions: [], actions: [], cooldown: 0, ...r });
const world = (objects: SubspaceObject[]): LogicWorld => ({ objects, room, vars: {}, ambience: createAmbience() });
const clock = (): LogicClock => ({ now: 10, cooldowns: new Map(), clock: 1000 });
const updated = (r: ReturnType<typeof runLogic>, id: string) => r.ops.flatMap((op) => (op.op === 'objectUpdate' && op.object.id === id ? [op.object] : []))[0];
const thing = (name: string, x: number, parent?: string, extra: Partial<SpatialObject> = {}): SpatialObject => ({ ...createSpatialObject(name, x, 0), id: `o_${name}`, ...(parent ? { parent } : {}), ...extra });
const group = (id: string, x: number, parent?: string, rules: InteractionRule[] = []): GroupObject => ({ ...newGroupObject(id, id, { x, y: 0, z: 0 }, parent), rules });
const say = (text: string): InteractionAction => ({ type: 'showText', text, seconds: 2 });

describe('a group is an object to the rules', () => {
  it('a click on an object sets off its rules, then its group’s, then the group around that', () => {
    const cafe = group('cafe', 0, undefined, [rule({ actions: [say('кафе')] })]);
    const table = group('table', 1, 'cafe', [rule({ actions: [say('столик')] })]);
    const chair = thing('chair', 1, 'table', { rules: [rule({ actions: [say('стул')] })] });
    const r = runLogic(world([cafe, table, chair]), [{ objectId: chair.id, trigger: 'click', player: guest, depth: 0 }], clock());
    expect(r.fx.map((f) => (f.kind === 'text' ? f.text : ''))).toEqual(['стул', 'столик', 'кафе']);
  });

  it('E near an object of the group is E on the group (a zone stays its own)', () => {
    const g = group('g', 0, undefined, [rule({ trigger: { type: 'interact' }, actions: [say('E')] })]);
    const lamp = thing('lamp', 0, 'g');
    const r = runLogic(world([g, lamp]), [{ objectId: lamp.id, trigger: 'interact', player: guest, depth: 0 }], clock());
    expect(r.fx).toHaveLength(1);
  });

  it('moves the whole group: its point and everything in it, gliding together', () => {
    const g = group('g', 1);
    const a = thing('a', 1, 'g');
    const b = thing('b', 2, 'g');
    const button = thing('button', 0, undefined, { rules: [rule({ actions: [{ type: 'moveObject', relative: true, x: 1, y: 0, z: 1, seconds: 2, ease: 'smooth', target: { kind: 'object', id: 'g' } }] })] });
    const r = runLogic(world([g, a, b, button]), [{ objectId: button.id, trigger: 'click', player: guest, depth: 0 }], clock());
    expect((updated(r, 'g') as GroupObject).position).toEqual({ x: 2, y: 0, z: 1 });
    expect((updated(r, a.id) as SpatialObject).position).toEqual({ x: 2, y: 0, z: 1 });
    expect((updated(r, b.id) as SpatialObject).position).toEqual({ x: 3, y: 0, z: 1 });
    expect((updated(r, a.id) as SpatialObject).glide).toEqual({ seconds: 2, ease: 'smooth', at: 1000 });
  });

  it('turns the whole group round its point', () => {
    const g = group('g', 0);
    const a = thing('a', 2, 'g');
    const button = thing('button', 0, undefined, { rules: [rule({ actions: [{ type: 'turnObject', relative: true, degrees: 90, seconds: 0, ease: 'smooth', target: { kind: 'object', id: 'g' } }] })] });
    const r = runLogic(world([g, a, button]), [{ objectId: button.id, trigger: 'click', player: guest, depth: 0 }], clock());
    const p = (updated(r, a.id) as SpatialObject).position;
    expect(p.x).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(-2);
    expect((updated(r, 'g') as GroupObject).rotation).toBe(90);
  });

  it('hides the group itself, and lights every lamp inside', () => {
    const g = group('g', 0);
    const l1 = thing('l1', 1, 'g');
    const l2 = thing('l2', 2, 'g');
    const button = thing('button', 0, undefined, {
      rules: [
        rule({
          actions: [
            { type: 'setGlow', mode: 'on', color: null, audience: 'all', target: { kind: 'object', id: 'g' } },
            { type: 'setVisibility', mode: 'off', target: { kind: 'object', id: 'g' } },
          ],
        }),
      ],
    });
    const r = runLogic(world([g, l1, l2, button]), [{ objectId: button.id, trigger: 'click', player: guest, depth: 0 }], clock());
    expect((updated(r, l1.id) as SpatialObject).glow?.on).toBe(true);
    expect((updated(r, l2.id) as SpatialObject).glow?.on).toBe(true);
    expect((updated(r, 'g') as GroupObject).visible).toBe(false);
    expect((updated(r, l1.id) as SpatialObject).visible).toBe(true);
  });

  it('a step of words on a group hangs over its point', () => {
    const g = group('g', 3);
    const button = thing('button', 0, undefined, { rules: [rule({ actions: [{ ...say('тут'), target: { kind: 'object', id: 'g' } } as InteractionAction] })] });
    const r = runLogic(world([g, button]), [{ objectId: button.id, trigger: 'click', player: guest, depth: 0 }], clock());
    expect(r.fx[0]).toMatchObject({ kind: 'text', objectId: 'g', at: { x: 3, y: 1.8, z: 0 } });
  });

  it('«Группы» variables: an object in the group reads and writes its group’s', () => {
    const g = { ...group('g', 0), localVars: { visits: 2 } };
    const chair = thing('chair', 0, 'g', {
      rules: [
        rule({
          conditions: [{ type: 'variable', scope: 'group', name: 'visits', op: 'gte', value: 2 }],
          actions: [{ type: 'setVar', scope: 'group', name: 'visits', op: 'add', value: 1 }, say('{group.visits}')],
        }),
      ],
    });
    const r = runLogic(world([g, chair]), [{ objectId: chair.id, trigger: 'click', player: guest, depth: 0 }], clock());
    expect((updated(r, 'g') as GroupObject).localVars.visits).toBe(3);
    expect(r.fx[0]).toMatchObject({ kind: 'text', text: '3' });
  });
});

import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { ruleSchema } from '../model/schemas';
import { createSpatialObject } from '../model/subspace';
import type { HeldItem, InteractionRule } from '../types/interaction';
import type { SubspaceObject } from '../types/subspace';
import { runLogic, type LogicWorld } from './engine';

const room = { width: 12, depth: 12, height: 4.5 };
const cup: HeldItem = { name: 'чашка', image: null, droppable: false };
const guest = (item: HeldItem | null = null, isCrew = false) => ({ id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false, item, isCrew });
let n = 0;
const rule = (r: Partial<InteractionRule>): InteractionRule => ({ id: `h${++n}`, enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0, ...r });
function thing(rules: InteractionRule[], x = 0): SubspaceObject {
  const o = createSpatialObject('Стойка', x, 0);
  o.rules = rules;
  return o;
}
const world = (objects: SubspaceObject[]): LogicWorld => ({ objects, room, vars: {}, ambience: createAmbience() });
const fire = (objects: SubspaceObject[], player = guest(), trigger: 'interact' | 'useItem' = 'interact') =>
  runLogic(world(objects), [{ objectId: objects[0]!.id, trigger, player, depth: 0 }], { now: 10, cooldowns: new Map() });

describe('things in hands', () => {
  it('gives a cup, and the next step already sees it in the hand', () => {
    const o = thing([
      rule({
        actions: [
          { type: 'giveItem', name: 'чашка', image: null, droppable: true },
          { type: 'sendSignal', name: 'проверь', target: { kind: 'self' } },
        ],
      }),
      rule({ trigger: { type: 'signal', name: 'проверь' }, conditions: [{ type: 'holdsItem', item: 'чашка' }], actions: [{ type: 'showText', text: 'держит', seconds: 1 }] }),
    ]);
    const r = fire([o]);
    expect(r.items).toEqual([{ playerId: 'p1', item: { name: 'чашка', image: null, droppable: true } }]);
    expect(r.fx[0]).toMatchObject({ text: 'держит' });
  });

  it('the sink takes the cup and counts it; "Забрать" with a name leaves other things alone', () => {
    const sink = thing([
      rule({
        trigger: { type: 'useItem', item: 'чашка' },
        actions: [
          { type: 'takeItem', item: 'чашка' },
          { type: 'setVar', scope: 'subspace', name: 'вымыто', op: 'add', value: 1 },
        ],
      }),
    ]);
    const r = fire([sink], guest(cup), 'useItem');
    expect(r.items).toEqual([{ playerId: 'p1', item: null }]);
    expect(r.ops).toContainEqual({ op: 'varSet', name: 'вымыто', value: 1 });
    const keyOnly = thing([rule({ actions: [{ type: 'takeItem', item: 'ключ' }] })]);
    expect(fire([keyOnly], guest(cup)).items).toEqual([]);
  });

  it('E with a thing runs only the rules for that thing (and the ones for any thing)', () => {
    const say = (text: string) => ({ type: 'showText' as const, text, seconds: 1 });
    const counter = thing([
      rule({ trigger: { type: 'useItem', item: 'бургер' }, actions: [say('бургер')] }),
      rule({ trigger: { type: 'useItem', item: 'фри' }, actions: [say('фри')] }),
      rule({ trigger: { type: 'useItem', item: '' }, actions: [say('что-то')] }),
    ]);
    const burger: HeldItem = { name: 'бургер', image: null, droppable: true };
    expect(fire([counter], guest(burger), 'useItem').fx.map((f) => (f as { text?: string }).text)).toEqual(['бургер', 'что-то']);
  });

  it('"держит предмет" with an empty name means anything; staff are told apart', () => {
    const any = thing([rule({ conditions: [{ type: 'holdsItem', item: '' }], actions: [{ type: 'showText', text: 'да', seconds: 1 }] })]);
    expect(fire([any], guest(cup)).firedRules).toHaveLength(1);
    expect(fire([any], guest()).firedRules).toHaveLength(0);
    const till = thing([rule({ conditions: [{ type: 'playerState', state: 'crew' }], actions: [{ type: 'showText', text: 'касса', seconds: 1 }] })]);
    expect(fire([till], guest(null, true)).firedRules).toHaveLength(1);
    expect(fire([till], guest(null, false)).firedRules).toHaveLength(0);
  });

  it('things on the head stack up to 30 when asked; "Забрать" by name pulls one out, "держит" sees all', () => {
    const hat = (name: string, stack: boolean) => thing([rule({ actions: [{ type: 'giveItem', name, image: null, droppable: true, slot: 'head', stack }] })]);
    const cap: HeldItem = { name: 'кепка', image: null, droppable: true, onHead: true };
    expect(fire([hat('шляпа', true)], guest(cap)).items[0]!.item).toEqual({ ...cap, name: 'шляпа', under: [{ name: 'кепка', image: null, droppable: true }] });
    // Without the switch, or over a thing in the hand, it replaces.
    expect(fire([hat('шляпа', false)], guest(cap)).items[0]!.item).toEqual({ ...cap, name: 'шляпа' });
    expect(fire([hat('шляпа', true)], guest(cup)).items[0]!.item).toEqual({ ...cap, name: 'шляпа' });
    const full: HeldItem = { ...cap, under: Array.from({ length: 29 }, () => ({ name: 'кепка', image: null, droppable: true })) };
    expect(fire([hat('шляпа', true)], guest(full)).items).toEqual([]);
    const tall: HeldItem = { ...cap, name: 'шляпа', under: [{ name: 'кепка', image: null, droppable: true }] };
    const holds = thing([rule({ conditions: [{ type: 'holdsItem', item: 'кепка' }], actions: [{ type: 'takeItem', item: 'кепка' }] })]);
    expect(fire([holds], guest(tall)).items[0]!.item).toEqual({ ...cap, name: 'шляпа' });
    const all = thing([rule({ actions: [{ type: 'takeItem', item: '' }] })]);
    expect(fire([all], guest(tall)).items[0]!.item).toBeNull();
  });
});

describe('copies', () => {
  it('asks for a copy at a point beside the object, and deletes only copies', () => {
    const template = thing([], 3);
    const o = thing([rule({ actions: [{ type: 'spawnCopy', template: template.id, relative: true, x: 1, y: 0, z: -2, minutes: 5 }] })], 1);
    const r = fire([o, template]);
    expect(r.spawns).toEqual([{ template: template.id, at: { x: 2, y: 0, z: -2 }, minutes: 5 }]);
    const copy = { ...thing([rule({ actions: [{ type: 'deleteCopy' }] })]), temp: { until: 1, from: template.id } };
    expect(fire([copy]).deletes).toEqual([copy.id]);
    const plain = thing([rule({ actions: [{ type: 'deleteCopy' }] })]);
    expect(fire([plain]).deletes).toEqual([]);
  });

  it('keeps the new steps in the format', () => {
    const r = rule({
      trigger: { type: 'useItem', item: '' },
      conditions: [{ type: 'holdsItem', item: 'ключ', not: true }],
      actions: [
        { type: 'giveItem', name: 'ключ', image: null, droppable: false },
        { type: 'takeItem', item: '' },
        { type: 'spawnCopy', template: 'o_t', relative: false, x: 1, y: 0, z: 1, minutes: 0.5 },
        { type: 'deleteCopy', target: { kind: 'tag', tag: 'чашка' } },
      ],
    });
    expect(ruleSchema.parse(r)).toEqual(r);
  });
});

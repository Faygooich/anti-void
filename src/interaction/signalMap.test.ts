import { describe, expect, it } from 'vitest';
import { createSpatialObject } from '../model/subspace';
import type { InteractionRule } from '../types/interaction';
import type { SubspaceObject } from '../types/subspace';
import { signalEdges } from './signalMap';

let n = 0;
const rule = (r: Partial<InteractionRule>): InteractionRule => ({ id: `r${++n}`, enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0, ...r });
const obj = (id: string, rules: InteractionRule[], extra: Partial<SubspaceObject> = {}): SubspaceObject => Object.assign(createSpatialObject(id, 0, 0), { id, rules, ...extra });

describe('signalEdges', () => {
  it('wires a sender to the objects it reaches that listen to the name', () => {
    const objects = [
      obj('till', [rule({ actions: [{ type: 'sendSignal', name: 'варить', target: { kind: 'object', id: 'machine' } }] })]),
      obj('machine', [rule({ trigger: { type: 'signal', name: 'варить' } })]),
      obj('deaf', []),
    ];
    expect(signalEdges(objects)).toEqual([{ from: 'till', to: 'machine', name: 'варить' }]);
  });

  it('follows tags and "all", and leaves out those who do not listen', () => {
    const objects = [
      obj('switch', [rule({ actions: [{ type: 'sendSignal', name: 'свет', target: { kind: 'tag', tag: 'лампа' } }, { type: 'sendSignal', name: 'всем' }] })]),
      obj('l1', [rule({ trigger: { type: 'signal', name: 'свет' } })], { tags: ['лампа'] }),
      obj('l2', [rule({ trigger: { type: 'signal', name: 'всем' } })], { tags: ['лампа'] }),
    ];
    expect(signalEdges(objects)).toEqual([
      { from: 'switch', to: 'l1', name: 'свет' },
      { from: 'switch', to: 'l2', name: 'всем' },
    ]);
  });

  it('a menu signals its own object, from "То" and "Иначе" alike', () => {
    const objects = [
      obj('till', [
        rule({ else: [{ type: 'showMenu', title: '', text: '', buttons: [{ label: 'Чай', price: '', image: null, signal: 'чай' }] }] }),
        rule({ trigger: { type: 'signal', name: 'чай' } }),
      ]),
    ];
    expect(signalEdges(objects)).toEqual([{ from: 'till', to: 'till', name: 'чай' }]);
  });
});

import { describe, expect, it } from 'vitest';
import { lookAssetIds, newSign, plainWindowLook } from './look';
import { objectSchema, subspaceSchema } from './schemas';
import { createEmptySubspace, createSpatialObject, objectAssetIds, subspaceAssetIds } from './subspace';
import type { ThingObject } from '../types/subspace';

const parseSign = (sign: unknown) => (objectSchema.parse({ ...createSpatialObject('Табличка', 0, 0), sign }) as ThingObject).sign!;

describe('a sign\'s look', () => {
  it('reads an old sign (a letter colour and a plate colour) as the same look', () => {
    const plate = parseSign({ text: 'Открыто', color: '#2B2B33', background: '#FFEEDD', align: 'left' });
    expect(plate.text).toBe('Открыто');
    expect(plate.align).toBe('left');
    expect(plate.size).toBe(1);
    expect(plate.look.colors).toMatchObject({ text: '#2b2b33', panel: '#ffeedd', panelOpacity: 1 });
    expect(plate.look.panels.style).toBe('modern');
    expect(plate.look.background.kind).toBe('none');
    const bare = parseSign({ text: 'Без подложки', color: '#000000', background: null, align: 'center' });
    expect(bare.look.panels.style).toBe('none');
  });

  it('draws a new sign, and a new window look, by hand («Набросок»)', () => {
    expect(newSign('Привет').look.panels.style).toBe('sketch');
    expect(parseSign(newSign('Привет')).look.panels.style).toBe('sketch');
    expect(plainWindowLook().panels.style).toBe('sketch');
  });

  it('keeps a new sign as it is and clamps the letter size', () => {
    const sign = { ...newSign('Ночь'), size: 0.05 };
    sign.look.panels.style = 'retro';
    sign.look.font = 'p:caveat';
    const back = parseSign(sign);
    expect(back.size).toBe(0.3);
    expect(back.look.panels.style).toBe('retro');
    expect(back.look.font).toBe('p:caveat');
  });

  it('keeps its pictures and font file with the room', () => {
    const sign = newSign('Картинка');
    const [a, b, c] = ['a', 'b', 'c'].map((x) => x.repeat(64));
    sign.look.background = { ...sign.look.background, kind: 'image', asset: a! };
    sign.look.panels.image.asset = b!;
    sign.look.font = `f:${c}`;
    expect(lookAssetIds(sign.look)).toEqual([a, b, c]);
    const obj = { ...createSpatialObject('Табличка', 0, 0), sign };
    expect(objectAssetIds(obj)).toEqual(expect.arrayContaining([a, b, c]));
  });
});

describe('a window look', () => {
  it('goes with the room: its pictures and font files, the room\'s and a step\'s own', () => {
    const s = createEmptySubspace('Окна');
    const [a, b] = ['d', 'e'].map((x) => x.repeat(64));
    s.windowLook = { ...plainWindowLook(), fonts: { title: `f:${a}`, text: 'default', buttons: 'p:caveat' } };
    const obj = createSpatialObject('Стойка', 0, 0);
    const own = plainWindowLook();
    own.background = { ...own.background, kind: 'image', asset: b! };
    obj.rules = [{ id: 'r', enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'always' }], actions: [{ type: 'askPlayer', text: '?', scope: 'player', name: 'x', signal: '', look: own }], cooldown: 0 }];
    s.objects.push(obj);
    const back = subspaceSchema.parse(JSON.parse(JSON.stringify(s)));
    expect(back.windowLook?.fonts.buttons).toBe('p:caveat');
    expect(subspaceAssetIds(back)).toEqual(expect.arrayContaining([a, b]));
  });
});

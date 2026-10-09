import { describe, expect, it } from 'vitest';
import { translate, type MessageKey, type Params } from '../i18n';
import { ruleSentence, type SentenceWords } from './sentence';
import type { InteractionRule } from '../types/interaction';

const words = (lang: 'ru' | 'en'): SentenceWords => ({
  lang,
  t: (key: MessageKey, params?: Params) => translate(lang, key, params),
  objectName: (id) => ({ o_machine: 'Кофемашина' })[id],
});

const rule = (r: Partial<InteractionRule>): InteractionRule => ({ id: 'r', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0.5, ...r });

describe('ruleSentence', () => {
  it('reads a cafe rule aloud, with its condition, its target and its otherwise', () => {
    const r = rule({
      trigger: { type: 'signal', name: 'капучино' },
      conditions: [{ type: 'variable', scope: 'player', name: 'монетки', op: 'gte', value: 3 }],
      actions: [
        { type: 'setVar', scope: 'player', name: 'монетки', op: 'sub', value: 3 },
        { type: 'sendSignal', name: 'варить', target: { kind: 'object', id: 'o_machine' } },
      ],
      else: [{ type: 'showText', text: 'Не хватает монеток...', seconds: 3 }],
    });
    expect(ruleSentence(r, words('ru'))).toBe(
      'Когда придёт сигнал «капучино», если «монетки» игрока ≥ 3, то «монетки» игрока -= 3, сигнал «варить» («Кофемашина»). Иначе: сказать «Не хватает монеток...».',
    );
  });

  it('drops "if" when nothing is checked, and an otherwise that can never run', () => {
    const r = rule({ conditions: [{ type: 'always' }], actions: [{ type: 'setGlow', mode: 'toggle', color: null, audience: 'all', target: { kind: 'tag', tag: 'лампа' } }], else: [] });
    expect(ruleSentence(r, words('ru'))).toBe('Когда игрок нажмёт E: переключить свет (метка «лампа»).');
    expect(ruleSentence(r, words('en'))).toBe('When the player presses E: toggle the light (tag “лампа”).');
  });

  it('joins "any" conditions with "or", marks NOT, and cuts long lists', () => {
    const r = rule({
      trigger: { type: 'every', seconds: 5 },
      match: 'any',
      conditions: [{ type: 'playerState', state: 'guest', not: true }, { type: 'chance', percent: 30 }],
      actions: Array.from({ length: 8 }, () => ({ type: 'wait' as const, seconds: 1 })),
    });
    expect(ruleSentence(r, words('ru'))).toBe('Раз в 5 с, если НЕ игрок - гость или повезёт (30%), то подождать 1 с, подождать 1 с, подождать 1 с, подождать 1 с, подождать 1 с, подождать 1 с и ещё 2.');
  });

  it('signals go to everyone when no one is named', () => {
    expect(ruleSentence(rule({ actions: [{ type: 'sendSignal', name: 'открыть' }] }), words('ru'))).toBe('Когда игрок нажмёт E: сигнал «открыть» (всем).');
  });
});

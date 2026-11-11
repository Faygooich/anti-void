import { describe, expect, it } from 'vitest';
import { parseSum, parseToken } from '../interaction/substitutions';
import { GUIDE, type GuideBlock } from './varsGuide';

const words = (b: GuideBlock): string[] => (b.kind === 'p' || b.kind === 'h' ? [b.text] : b.kind === 'list' ? b.items : b.kind === 'rows' ? b.rows.flat() : [b.title, ...b.lines]);
const all = (lang: 'ru' | 'en') => [GUIDE[lang].title, ...Object.values(GUIDE[lang].tabs), ...Object.values(GUIDE[lang].body).flat().flatMap(words)];

describe('the variables guide', () => {
  it('is built the same in both languages', () => {
    const shape = (lang: 'ru' | 'en') => Object.fromEntries(Object.entries(GUIDE[lang].body).map(([tab, blocks]) => [tab, blocks.map((b) => `${b.kind}${b.kind === 'list' ? b.items.length : b.kind === 'rows' ? b.rows.length : b.kind === 'example' ? b.lines.length : ''}`)]));
    expect(shape('en')).toEqual(shape('ru'));
  });

  it('has no long dashes', () => {
    for (const text of [...all('ru'), ...all('en')]) expect(text).not.toMatch(/[—–]/);
  });

  it('every {…} it shows is one the game fills in', () => {
    for (const text of [...all('ru'), ...all('en')]) {
      for (const m of text.matchAll(/\{([^{}…]+)\}/g)) expect(parseToken(m[1]!) ?? parseSum(m[1]!), m[0]).not.toBeNull();
    }
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NoticeText, toggleBold } from './NoticeText';

const html = (text: string) => renderToStaticMarkup(createElement(NoticeText, { text }));

describe('NoticeText', () => {
  it('makes **words** bold, links inside too, and leaves a lone ** as it is', () => {
    expect(html('**Завтра** в 18:00')).toBe('<span class="notice-par"><strong class="notice-bold">Завтра</strong> в 18:00</span>');
    expect(html('см. **t.me/antivoid_game**')).toContain('<strong class="notice-bold"><a class="at-link notice-url" href="https://t.me/antivoid_game"');
    expect(html('2 ** 3')).toBe('<span class="notice-par">2 ** 3</span>');
  });

  it('turns each line into its own paragraph', () => {
    expect(html('раз\nдва\n\nтри')).toBe(
      '<span class="notice-par">раз</span><span class="notice-par">два</span><span class="notice-par">\u00a0</span><span class="notice-par">три</span>',
    );
  });
});

describe('toggleBold', () => {
  it('wraps the chosen words and takes the stars off again', () => {
    const on = toggleBold('привет мир', 7, 10);
    expect(on).toEqual({ text: 'привет **мир**', from: 9, to: 12 });
    expect(toggleBold(on.text, on.from, on.to)).toEqual({ text: 'привет мир', from: 7, to: 10 });
    expect(toggleBold('привет **мир**', 7, 14)).toEqual({ text: 'привет мир', from: 7, to: 10 });
  });

  it('puts an empty pair with the caret inside when nothing is chosen', () => {
    expect(toggleBold('ab', 1, 1)).toEqual({ text: 'a****b', from: 3, to: 3 });
  });
});

import { describe, expect, it } from 'vitest';
import { errorPage, pickLang } from './errorPages';

describe('error pages', () => {
  it('speaks Russian unless the browser prefers another language', () => {
    expect(pickLang(undefined)).toBe('ru');
    expect(pickLang('*')).toBe('ru');
    expect(pickLang('ru-RU,ru;q=0.9,en;q=0.8')).toBe('ru');
    expect(pickLang('uk')).toBe('ru');
    expect(pickLang('en-GB,en;q=0.9')).toBe('en');
  });

  it('draws each status, and an unknown one as a server error', () => {
    expect(errorPage(404, 'ru')).toContain('Здесь пустота');
    expect(errorPage(404, 'en')).toContain('Only void here');
    expect(errorPage(400, 'ru')).toContain('Странная ссылка');
    expect(errorPage(418, 'ru')).toContain('Что-то сломалось');
    expect(errorPage(500, 'ru')).toContain('location.reload()');
  });

  it('names the missing @name of a /@name link, escaped', () => {
    expect(errorPage(404, 'ru', 'nobody')).toContain('Нет ни игрока, ни сабспейса @nobody.');
    expect(errorPage(404, 'en', 'a<b')).toContain('@a&lt;b');
  });
});

import { describe, expect, it } from 'vitest';
import { lingerMs, PACE, speak, typingMs } from './speech';

const said = (src: string, nick = 'faygooich') => speak(src, nick).pieces.map((p) => p.text).join('');

describe('speak', () => {
  it('shows the words and the player name, drops the notes', () => {
    expect(said('А вы, стало быть, @ник. Настало ваше время!')).toBe('А вы, стало быть, @faygooich. Настало ваше время!');
    expect(said('Всё вокруг - мои владения. **Анти-пустота**#Особым шрифтом')).toBe('Всё вокруг - мои владения. Анти-пустота');
  });

  it('puts the heading font only on the word with a font note, weight on the other bold ones', () => {
    const a = speak('Мои владения. **Анти-пустота**#Особым шрифтом', 'x');
    expect(a.pieces.filter((p) => p.style === 'heading').map((p) => p.text).join('')).toBe('Анти-пустота');
    const b = speak('вы повышаете **ЦЕННОСТЬ** сабспейсов', 'x');
    expect(b.pieces.filter((p) => p.style === 'em').map((p) => p.text).join('')).toBe('ЦЕННОСТЬ');
    expect(b.pieces.some((p) => p.style === 'heading')).toBe(false);
    // A note closed by a second # in the middle of the line: the rest is said.
    const c = speak('вы повышаете **ЦЕННОСТЬ**#Особым шрифтом# сабспейсов.', 'x');
    expect(c.pieces.filter((p) => p.style === 'heading').map((p) => p.text).join('')).toBe('ЦЕННОСТЬ');
    expect(c.pieces.map((p) => p.text).join('')).toBe('вы повышаете ЦЕННОСТЬ сабспейсов.');
  });

  it('says whole capital words slower', () => {
    const l = speak('Теперь самое интересное. ВАШ сон.', 'x');
    expect(l.pieces.filter((p) => p.style === 'em').map((p) => p.text).join('')).toBe('ВАШ');
  });

  it('keeps his smileys whole', () => {
    const l = speak('Ваш дорогой друг d;) и ещё dB) и d:0)', 'x');
    expect(l.pieces.filter((p) => p.style === 'quirk').map((p) => p.text)).toEqual(['d;)', 'dB)', 'd:0)']);
  });

  it('takes stage directions out and stops there for a beat', () => {
    const l = speak('Я вот один- (появляются два маленьких Церетэла) ...но меня и одного хватает.', 'x');
    expect(l.pieces.map((p) => p.text).join('')).toBe('Я вот один- ...но меня и одного хватает.');
    expect(l.cues).toHaveLength(1);
    expect(l.cues[0]!.text).toMatch(/^появляются/);
    expect(l.pieces[l.cues[0]!.at]!.wait).toBeGreaterThanOrEqual(PACE.cue);
  });

  it('breathes longer after a sentence and longer still after «...»', () => {
    const l = speak('Да, нет. Ну... вот', 'x');
    const after = (s: string) => l.pieces[l.pieces.findIndex((p, i) => p.text === s && l.pieces[i + 1]?.text === ' ') + 1]!.wait;
    expect(after(',')).toBe(PACE.comma);
    expect(after('.')).toBeGreaterThanOrEqual(PACE.stop);
    const dots = l.pieces.findIndex((p, i) => p.text === '.' && l.pieces[i - 1]?.text === '.' && l.pieces[i - 2]?.text === '.');
    expect(l.pieces[dots + 1]!.wait).toBe(PACE.ellipsis);
  });

  it('stays longer for a longer line', () => {
    const short = speak('О. Гость.', 'x');
    const long = speak('Каждый сабспейс тут - маленький мир фантазий. Чей-то сон, или чьи то воспоминания.', 'x');
    expect(lingerMs(long)).toBeGreaterThan(lingerMs(short));
    expect(typingMs(long)).toBeGreaterThan(typingMs(short));
  });
});

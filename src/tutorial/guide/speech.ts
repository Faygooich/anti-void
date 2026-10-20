/*
 * A line of Церетэл's, as the author writes it in the dialogue file, turned into what the bubble
 * types: pieces of text with the pause before each one. The author's marks:
 *   **word**                 said with weight: typed slower, each letter popping in
 *   **word**#Особым шрифтом  the same in the heading font (a `#` note naming «шрифт»)
 *   # anything               a note for the developer, never shown
 *   (ремарка)                a stage direction: not shown, the typing stops there for a beat
 *   d:)  d;)  d:0)  dB)      his smileys (his typing quirk): appear whole, after a little breath
 *   @ник                     the player's own @name
 * The rhythm is mine: a breath after commas, a longer one after a sentence, longer still after
 * «...», a beat round « - », capitals said slower.
 */

export type PieceStyle = 'plain' | 'em' | 'heading' | 'quirk';

export interface Piece {
  /** One letter, or a smiley whole. */
  text: string;
  style: PieceStyle;
  /** Wait before it shows, ms. */
  wait: number;
}

export interface SpokenLine {
  pieces: Piece[];
  /** Stage directions in the line, in order, with the index of the piece they come before. */
  cues: { at: number; text: string }[];
  /** The visible letters (for how long the bubble stays). */
  letters: number;
}

export const PACE = {
  letter: 32,
  /** A letter said with weight. */
  em: 72,
  comma: 150,
  colon: 210,
  stop: 330,
  ellipsis: 480,
  dash: 190,
  /** A stage direction in the middle of a line. */
  cue: 650,
  quirk: 170,
};

/** How long a typed-out line stays before it goes by itself, ms (the author's pick: by length). */
export function lingerMs(line: SpokenLine): number {
  return 1500 + 60 * line.letters;
}

const QUIRK = /^d[:;]?[0oOоОB]?[)(]/;

/** Splits the author's text into what is said and what is only stage direction. */
export function speak(source: string, nick: string): SpokenLine {
  // A developer's note: the rest of the line after a # that does not follow ** (that one is a style note).
  let text = source.replace(/\r/g, '');
  let headingWord: string | null = null;
  // «**ЦЕННОСТЬ**#Особым шрифтом# сабспейсов»: a note closed by a second # lets the line go on.
  text = text.replace(/\*\*([^*]+)\*\*#([^\n*#]*)#?/g, (_m, word: string, note: string) => {
    if (/шрифт|font/i.test(note)) headingWord = word;
    return `**${word}**`;
  });
  text = text.replace(/(^|\s)#.*$/m, '').trim();
  text = text.replace(/@ник/g, `@${nick}`).replace(/\{ник\}/g, nick);

  // Capitals of a whole word (ВАШ, ЦЕННОСТЬ) are said slower, like the bold ones.
  const loud = new Set<number>();
  for (const m of text.matchAll(/(?<![A-Za-zА-Яа-яЁё*])[A-ZА-ЯЁ]{2,}(?![A-Za-zА-Яа-яЁё*])/g)) for (let k = 0; k < m[0].length; k++) loud.add(m.index + k);

  const pieces: Piece[] = [];
  const cues: SpokenLine['cues'] = [];
  let wait = 0;
  let i = 0;
  const push = (t: string, s: PieceStyle, w: number) => pieces.push({ text: t, style: s, wait: w });
  while (i < text.length) {
    const rest = text.slice(i);
    if (rest.startsWith('**')) {
      const end = text.indexOf('**', i + 2);
      if (end > i) {
        const word = text.slice(i + 2, end);
        const s: PieceStyle = word === headingWord ? 'heading' : 'em';
        wait += PACE.dash * 0.5;
        for (const ch of word) {
          push(ch, s, wait);
          wait = PACE.em;
        }
        wait += PACE.comma * 0.6;
        i = end + 2;
        continue;
      }
    }
    if (rest[0] === '(') {
      const end = text.indexOf(')', i);
      if (end > i) {
        cues.push({ at: pieces.length, text: text.slice(i + 1, end).trim() });
        wait += PACE.cue;
        i = end + 1;
        // One space is enough where the direction was.
        while (text[i] === ' ' && (pieces[pieces.length - 1]?.text === ' ' || pieces.length === 0)) i++;
        continue;
      }
    }
    const quirk = (i === 0 || /\s/.test(text[i - 1]!)) && QUIRK.exec(rest);
    if (quirk) {
      push(quirk[0], 'quirk', wait + PACE.quirk);
      wait = PACE.letter;
      i += quirk[0].length;
      continue;
    }
    const ch = text[i]!;
    const caps = loud.has(i);
    push(ch, caps ? 'em' : 'plain', wait);
    i += 1;
    wait = caps ? PACE.em : PACE.letter;
    // The breath comes after the mark, before the next word.
    const next = text[i];
    const ends = next === undefined || /\s/.test(next);
    if (ch === '.' && text.slice(i - 3, i) === '...' && ends) wait = PACE.ellipsis;
    else if (ch === '.' && text[i - 2] === '.' && next !== '.') wait = PACE.ellipsis;
    else if (/[.!?]/.test(ch) && ends) wait = PACE.stop;
    else if (ch === ',' && ends) wait = PACE.comma;
    else if (/[:;]/.test(ch) && ends) wait = PACE.colon;
    else if (ch === '-' && text[i - 2] === ' ' && next === ' ') wait = PACE.dash;
    else if (ch === '-' && ends) wait = PACE.dash;
  }
  // No space at the very start or end of the bubble.
  while (pieces.length && pieces[0]!.text === ' ') pieces.shift();
  while (pieces.length && pieces[pieces.length - 1]!.text === ' ') pieces.pop();
  if (pieces[0]) pieces[0].wait = 0;
  const letters = pieces.reduce((n, p) => n + (p.text.trim() ? 1 : 0), 0);
  return { pieces, cues, letters };
}

/** The whole time the typing takes, ms. */
export function typingMs(line: SpokenLine): number {
  return line.pieces.reduce((n, p) => n + p.wait, 0);
}

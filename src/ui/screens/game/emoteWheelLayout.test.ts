import { describe, expect, it } from 'vitest';
import { EMOTE_NAMES } from '../../../model/emotes';
import { labelFits, layoutLabel, layoutTitle, mid, PLATE, ringOf } from './emoteWheelLayout';

/** A rough Inter: a little wider than the real one, so what fits here fits in the game. */
const measure = (text: string, size: number) => text.length * size * 0.6;

describe('emote wheel layout', () => {
  const names = Object.values(EMOTE_NAMES).flatMap((n) => [n.ru, n.en]);
  const longest = [...names].sort((a, b) => b.length - a.length).slice(0, 10);

  it('fits the longest names inside their sectors, 3 to 10 of them, with and without keys and the «цикл» plate', () => {
    for (let n = 3; n <= 10; n++)
      for (const withKey of [true, false])
        for (let i = 0; i < n; i++)
          for (const name of longest)
            for (const tag of [undefined, 'цикл']) {
              const l = layoutLabel(name, i, n, withKey, measure, tag);
              expect(labelFits(ringOf(n), l, mid(i, n), Math.PI / n), `${name} in ${i + 1} of ${n}${tag ? ' with a tag' : ''}`).toBe(true);
              expect(l.size).toBeGreaterThanOrEqual(10);
            }
  });

  it('keeps a short name big and on one line', () => {
    const l = layoutLabel('Кивнуть', 0, 6, true, measure);
    expect(l.size).toBe(15);
    expect(l.lines).toEqual(['Кивнуть']);
  });

  it('never leaves a short word at the end of a line', () => {
    const l = layoutLabel('Помахать с опозданием', 3, 10, true, measure);
    expect(l.lines.slice(0, -1).every((s) => !/ \S{1,2}$/.test(s))).toBe(true);
  });

  it('fits the pointed name in the centre plate', () => {
    for (const name of longest) {
      const t = layoutTitle(ringOf(6), name, true, measure);
      const w = Math.max(...t.lines.map((s) => measure(s, t.size)));
      expect(w, name).toBeLessThan(PLATE * 2 - 16);
      expect(t.y - t.size).toBeGreaterThan(ringOf(6).c - PLATE);
    }
  });
});

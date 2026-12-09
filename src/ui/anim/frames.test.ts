import { describe, expect, it } from 'vitest';
import { actedOn, densityFor, pingPonged, reversedIn } from './frames';

const list = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (l: { id: string }[]) => l.map((f) => f.id).join(' ');

describe('anim frames', () => {
  it('acts on the picked frames in strip order, or on all', () => {
    expect(actedOn(list('a', 'b', 'c'), ['c', 'a'])).toEqual(['a', 'c']);
    expect(actedOn(list('a', 'b'), [])).toEqual(['a', 'b']);
  });
  it('reverses only the picked frames, in their own places', () => {
    expect(ids(reversedIn(list('a', 'b', 'c', 'd', 'e'), ['b', 'd', 'e']))).toBe('a e c d b');
    expect(ids(reversedIn(list('a', 'b', 'c'), ['a', 'b', 'c']))).toBe('c b a');
  });
  it('runs there and back without doubling the ends', () => {
    let n = 0;
    const clone = (f: { id: string }) => ({ id: `${f.id}${++n}` });
    expect(ids(pingPonged(list('1', '2', '3', '4', 'x'), ['1', '2', '3', '4'], clone, 128))).toBe('1 2 3 4 31 22 x');
    expect(ids(pingPonged(list('1', '2'), ['1', '2'], clone, 128))).toBe('1 2');
    expect(pingPonged(list('1', '2', '3', '4'), ['1', '2', '3', '4'], clone, 5)).toHaveLength(5);
  });
  it('sizes cards by the count', () => {
    expect([densityFor(4), densityFor(20), densityFor(100)]).toEqual(['big', 'mid', 'small']);
  });
});

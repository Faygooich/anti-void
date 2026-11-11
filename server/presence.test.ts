import { describe, expect, it } from 'vitest';
import { SITE_TTL_MS, SitePresence } from './presence';

function make() {
  const seen: [string, number][] = [];
  return { seen, p: new SitePresence({ setSeen: (id, ms) => seen.push([id, ms]) }) };
}

describe('SitePresence', () => {
  it('is here after a beat and gone after the TTL, keeping the last beat', () => {
    const { seen, p } = make();
    p.beat('a', 1000);
    expect([...p.here(1000 + SITE_TTL_MS - 1)]).toEqual(['a']);
    expect([...p.here(1000 + SITE_TTL_MS)]).toEqual([]);
    expect(seen.at(-1)).toEqual(['a', 1000]);
    expect(p.lastBeat('a')).toBeUndefined();
  });

  it('writes the moment at most every 5 minutes while here', () => {
    const { seen, p } = make();
    for (let t = 0; t <= 10 * 60_000; t += 60_000) p.beat('a', t + 1);
    expect(seen.map(([, ms]) => ms)).toEqual([1, 5 * 60_000 + 1, 10 * 60_000 + 1]);
  });

  it('away drops at once and writes the moment; away when not here does nothing', () => {
    const { seen, p } = make();
    p.away('b', 5);
    expect(seen).toEqual([]);
    p.beat('b', 10);
    p.away('b', 20);
    expect([...p.here(21)]).toEqual([]);
    expect(seen).toEqual([['b', 10], ['b', 20]]);
  });
});

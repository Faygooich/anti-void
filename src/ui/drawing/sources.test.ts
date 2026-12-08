import { describe, expect, it } from 'vitest';
import { memoryKv } from '../../storage/db';
import { newLayer } from './model';
import { DrawingSources, overBudget, type DrawingSource } from './sources';

const source = (bytes: number): DrawingSource => ({
  w: 4,
  h: 4,
  unit: 1,
  start: { w: 4, h: 4, unit: 1 },
  fps: 8,
  layers: [newLayer('Слой 1')],
  frames: 1,
  cels: [new Blob([new Uint8Array(bytes)])],
});

describe('drawings kept on the device', () => {
  it('drops the least recently used past the budget, never the one just kept', () => {
    const index = { a: { at: 1, size: 50 }, b: { at: 2, size: 50 }, c: { at: 3, size: 50 } };
    expect(overBudget(index, { bytes: 100, count: 10 }, 'c')).toEqual(['a']);
    expect(overBudget(index, { bytes: 1000, count: 1 }, 'c')).toEqual(['a', 'b']);
    expect(overBudget(index, { bytes: 10, count: 10 }, 'a')).toEqual(['b', 'c']);
    expect(overBudget(index, { bytes: 1000, count: 10 }, 'c')).toEqual([]);
  });

  it('keeps, opens and forgets by the budget', async () => {
    let now = 0;
    const kv = memoryKv();
    const sources = new DrawingSources(kv, { bytes: 25, count: 10 }, () => ++now);
    await sources.save('one', source(10));
    await sources.save('two', source(10));
    // «one» opened again: now «two» is the oldest.
    expect((await sources.load('one'))?.layers[0]?.name).toBe('Слой 1');
    await sources.save('three', source(10));
    expect(await sources.load('two')).toBeNull();
    expect(await sources.load('one')).not.toBeNull();
    expect(await sources.load('three')).not.toBeNull();
    expect(await sources.load('never')).toBeNull();
  });
});

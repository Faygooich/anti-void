import { describe, expect, it } from 'vitest';
import { createEmptySubspace, createSpatialObject } from '../src/model/subspace';
import { weighRoom } from './roomWeight';

const id = (c: string) => c.repeat(64);

describe('weighRoom', () => {
  it('adds up the files of a room once each, without its music', async () => {
    const room = createEmptySubspace('heavy');
    const a = createSpatialObject('a', 0, 0);
    a.sprite.assetId = id('a');
    const b = createSpatialObject('b', 1, 0);
    b.sprite.assetId = id('a'); // the same picture again
    const c = createSpatialObject('c', 2, 0);
    c.sprite.assetId = id('b');
    room.objects.push(a, b, c);
    room.music.tracks = [{ id: 't1', name: 'song', source: { kind: 'asset', assetId: id('c') } } as never];
    const sizes: Record<string, number> = { [id('a')]: 1000, [id('b')]: 500, [id('c')]: 9_000_000 };
    const assets = { locate: async (x: string) => (sizes[x] ? { file: '', mime: '', size: sizes[x]! } : null) };
    expect(await weighRoom(room, assets)).toBe(1500);
  });
});

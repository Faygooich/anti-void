import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetStore, type CacheOptions } from './AssetStore';
import { memoryKv, type Kv } from './db';

const MIN = 60_000;

function setup(opts: Partial<CacheOptions> = {}, kv: Kv = memoryKv()) {
  let now = 1_000_000_000;
  const clock = {
    advance: (ms: number) => (now += ms),
  };
  const store = new AssetStore(kv, { budgetBytes: 1000, trimTo: 0.8, recentMs: 5 * MIN, now: () => now, ...opts });
  return { store, kv, clock };
}

const bytes = (n: number) => new Uint8Array(n).fill(7);
const onServer = (store: AssetStore, has: (id: string) => boolean = () => true) => {
  store.remoteHas = async (id) => has(id);
  store.remote = async () => null;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('AssetStore.url', () => {
  it('hands the same URL to callers asking at the same time', async () => {
    const { store } = setup();
    await store.put('a', 'audio/mpeg', bytes(10));
    const spy = vi.spyOn(URL, 'createObjectURL');
    const [u1, u2] = await Promise.all([store.url('a'), store.url('a')]);
    expect(u1).toBe(u2);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await store.url('a')).toBe(u1);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    store.release('a');
  });

  it('gives null for an unknown asset', async () => {
    const { store } = setup();
    expect(await store.url('nope')).toBeNull();
  });
});

describe('AssetStore cache trimming', () => {
  it('never evicts without a server (the Pages edition)', async () => {
    const { store, clock } = setup();
    for (const id of ['a', 'b', 'c', 'd']) await store.put(id, 'audio/mpeg', bytes(400));
    clock.advance(60 * MIN);
    await store.trim();
    for (const id of ['a', 'b', 'c', 'd']) expect(await store.has(id)).toBe(true);
  });

  it('drops the least recently used down to the target, keeping recent and handed-out ones', async () => {
    const { store, clock } = setup();
    onServer(store);
    await store.put('old', 'audio/mpeg', bytes(300));
    clock.advance(MIN);
    await store.put('shown', 'audio/mpeg', bytes(300));
    const url = await store.url('shown');
    clock.advance(MIN);
    await store.put('mid', 'audio/mpeg', bytes(300));
    clock.advance(MIN);
    await store.put('new', 'audio/mpeg', bytes(300));
    clock.advance(10 * MIN);
    await store.get('new'); // just used
    await store.trim();
    // 1200 bytes > 1000: trimmed to ≤ 800 by dropping the oldest free ones.
    expect(await store.has('old')).toBe(false);
    expect(await store.has('mid')).toBe(false);
    expect(await store.has('shown')).toBe(true);
    expect(await store.has('new')).toBe(true);
    expect(await store.url('shown')).toBe(url);
    store.release('shown');
  });

  it('keeps what the server does not have', async () => {
    const { store, clock } = setup();
    onServer(store, (id) => id !== 'draft');
    await store.put('draft', 'audio/mpeg', bytes(600));
    clock.advance(MIN);
    await store.put('cached', 'audio/mpeg', bytes(600));
    clock.advance(10 * MIN);
    await store.trim();
    expect(await store.has('draft')).toBe(true);
    expect(await store.has('cached')).toBe(false);
  });

  it('does nothing under budget and remembers use across restarts', async () => {
    const kv = memoryKv();
    const first = setup({}, kv);
    onServer(first.store);
    await first.store.put('a', 'audio/mpeg', bytes(400));
    first.clock.advance(MIN);
    await first.store.put('b', 'audio/mpeg', bytes(400));
    first.clock.advance(10 * MIN);
    await first.store.get('a'); // a is now newer than b
    await first.store.trim();
    expect(await first.store.has('a')).toBe(true);
    expect(await first.store.has('b')).toBe(true);

    // Next session: a third asset tips it over; b, the least recently used, goes.
    const second = setup({}, kv);
    second.clock.advance(20 * MIN);
    onServer(second.store);
    await second.store.put('c', 'audio/mpeg', bytes(400));
    second.clock.advance(10 * MIN);
    await second.store.trim();
    expect(await second.store.has('b')).toBe(false);
    expect(await second.store.has('a')).toBe(true);
    expect(await second.store.has('c')).toBe(true);
  });

  it('checks the size on its own after puts once a server is set', async () => {
    const { store, clock } = setup({ checkDelayMs: 5000, recentMs: 0 });
    onServer(store);
    await store.put('a', 'audio/mpeg', bytes(700));
    clock.advance(MIN);
    await store.put('b', 'audio/mpeg', bytes(700));
    clock.advance(MIN);
    const spy = vi.spyOn(store, 'trim');
    await vi.advanceTimersByTimeAsync(5000);
    expect(spy).toHaveBeenCalledTimes(1);
    await spy.mock.results[0]?.value;
    expect(await store.has('a')).toBe(false);
    expect(await store.has('b')).toBe(true);
  });
});

describe('AssetStore.importFile', () => {
  it('says which blob became which asset, new or already there', async () => {
    const { store } = setup({ budgetBytes: 1e9 });
    const seen: { source: Blob; id: string }[] = [];
    store.events.on('imported', (e) => seen.push(e));
    const first = new Blob([bytes(20)], { type: 'audio/mpeg' });
    const again = new Blob([bytes(20)], { type: 'audio/mpeg' });
    const a = await store.importFile(first, 'a.mp3', 'audio');
    const b = await store.importFile(again, 'b.mp3', 'audio');
    expect(b.id).toBe(a.id);
    expect(seen).toEqual([
      { source: first, id: a.id },
      { source: again, id: a.id },
    ]);
  });
});

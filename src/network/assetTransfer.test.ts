import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../utils/hash';
import { AssetReceiver } from './assetTransfer';
import type { ChunkHeader } from './protocol';

const header = (id: string, size: number, index: number, total: number): ChunkHeader => ({ type: 'ASSET_CHUNK', id, mime: 'image/png', size, index, total, checksum: id });

describe('Security #2: an upload never takes more memory than the file it says it is', () => {
  it('chunks past the declared size end the upload instead of piling up', async () => {
    const id = 'a'.repeat(64);
    const receiver = new AssetReceiver(() => true);
    const big = new Uint8Array(1024 * 1024);
    // "A 10-byte file in 8000 parts", each part a megabyte: before the fix every part was kept.
    const first = await receiver.accept(header(id, 10, 0, 8000), big);
    expect(first).toEqual({ done: true, ok: false, id });
    expect(receiver.buffered).toBe(0);
    // More parts than bytes is never a real file.
    expect(await receiver.accept(header(id, 4, 0, 5), new Uint8Array(1))).toEqual({ done: true, ok: false, id });
    expect(receiver.buffered).toBe(0);
  });

  it('one peer cannot keep more than its allowance in unfinished uploads', async () => {
    const receiver = new AssetReceiver(() => true, 3000);
    const part = new Uint8Array(1000);
    for (const c of ['a', 'b', 'c']) expect(await receiver.accept(header(c.repeat(64), 2000, 0, 2), part)).toEqual({ done: false });
    expect(receiver.buffered).toBe(3000);
    const over = 'd'.repeat(64);
    expect(await receiver.accept(header(over, 2000, 0, 2), part)).toEqual({ done: true, ok: false, id: over });
    expect(receiver.buffered).toBe(3000);
    // What was dropped or finished gives its room back.
    receiver.drop('a'.repeat(64));
    expect(receiver.buffered).toBe(2000);
  });

  it('an honest upload still arrives whole', async () => {
    const bytes = new Uint8Array(40_000).map((_, i) => i % 251);
    const id = await sha256Hex(bytes);
    const receiver = new AssetReceiver(() => true, 100_000);
    const chunk = 16 * 1024;
    const total = Math.ceil(bytes.length / chunk);
    let last: Awaited<ReturnType<AssetReceiver['accept']>> = { done: false };
    for (let i = 0; i < total; i++) last = await receiver.accept(header(id, bytes.length, i, total), bytes.subarray(i * chunk, (i + 1) * chunk));
    expect(last.done && last.ok && last.bytes.length).toBe(bytes.length);
    expect(receiver.buffered).toBe(0);
  });
});

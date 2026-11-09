import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type MigrationDeps, runMusicMigration, targetKbps } from './musicMigration';

const OLD = 'a'.repeat(64);
const room = (id: string) => JSON.stringify({ music: { tracks: [{ source: { kind: 'asset', assetId: id } }] }, note: id });

let dir = '';
afterEach(() => rm(dir, { recursive: true, force: true }));

async function setup(live: Set<string>, output: Uint8Array | null = new Uint8Array(10)) {
  dir = await mkdtemp(path.join(tmpdir(), 'music-'));
  await writeFile(path.join(dir, OLD), new Uint8Array(100));
  const meta = new Map<string, string>();
  const rows = [{ id: 'r1', data: room(OLD) }];
  const put: string[] = [];
  const touched: string[] = [];
  let encodes = 0;
  const deps: MigrationDeps = {
    db: {
      subspaceDataRows: () => rows.map((r) => ({ ...r })),
      getMeta: (k) => meta.get(k) ?? null,
      setMeta: (k, v) => void meta.set(k, v),
      setSubspaceJson: (id, data) => void (rows.find((r) => r.id === id)!.data = data),
    },
    assets: {
      dir,
      has: async (id) => (touched.push(id), true),
      put: async (id) => void put.push(id),
    },
    liveIds: () => live,
    compress: async () => (encodes++, output),
  };
  return { deps, rows, put, touched, encodes: () => encodes };
}

describe('music migration', () => {
  it('picks the bitrate by file size', () => {
    expect([1, 5, 5.1, 10, 18].map((m) => targetKbps(m * 1024 * 1024))).toEqual([96, 96, 80, 80, 64]);
  });

  it('switches the room everywhere, keeps the original alive and runs once', async () => {
    const s = await setup(new Set());
    await runMusicMigration(s.deps);
    expect(s.put).toHaveLength(1);
    expect(s.rows[0]!.data).not.toContain(OLD);
    expect(s.rows[0]!.data.split(s.put[0]!).length).toBe(3);
    expect(s.touched).toEqual([OLD]);
    await runMusicMigration(s.deps);
    expect(s.encodes()).toBe(1);
  });

  it('leaves an open room for a later pass', async () => {
    const live = new Set(['r1']);
    const s = await setup(live);
    expect((await runMusicMigration(s.deps)).waiting).toBe(1);
    expect(s.rows[0]!.data).toContain(OLD);
    live.clear();
    expect((await runMusicMigration(s.deps)).waiting).toBe(0);
    expect(s.rows[0]!.data).not.toContain(OLD);
    expect(s.encodes()).toBe(1);
  });

  it('keeps a track that would not shrink enough', async () => {
    const s = await setup(new Set(), new Uint8Array(95));
    await runMusicMigration(s.deps);
    expect(s.put).toHaveLength(0);
    expect(s.rows[0]!.data).toContain(OLD);
  });
});

import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../src/model/character';
import { createEmptySubspace } from '../src/model/subspace';
import type { SubspaceData } from '../src/types/subspace';
import { ASSET_GC_GRACE_MS, collectAssetRefs, runAssetGc, sweepAssets, type AssetRefSource } from './assetGc';

const id = (c: string) => c.repeat(64);
const DAY = 24 * 3600_000;

function world(assetId: string): SubspaceData {
  const s = createEmptySubspace('test');
  s.music.tracks.push({ id: 't1', name: 'song', source: { kind: 'asset', assetId } });
  return s;
}

function source(over: Partial<{ subspaces: { id: string; data: string }[]; matias: { userId: string; id: string; data: string }[]; guestbook: string[] }> = {}): AssetRefSource {
  const matia = createDefaultCharacter('Мотя');
  matia.parts.head.sprite.assetId = id('b');
  return {
    subspaceDataRows: () => over.subspaces ?? [{ id: 's_1', data: JSON.stringify(world(id('a'))) }],
    matiaDataRows: () => over.matias ?? [{ userId: 'u_1', id: matia.id, data: JSON.stringify(matia) }],
    guestbookAssetIds: () => over.guestbook ?? [id('c')],
    profileAssetIds: () => [id('f')],
    achievementAssetIds: () => [],
    badgeAssetIds: () => [],
    groupPhotoRows: () => ({ subspaces: [], characters: [], images: [] }),
    coverAssetIds: () => [id('9')],
    stickerAssetIds: () => [id('8')],
  };
}

describe('collectAssetRefs', () => {
  it('gathers subspaces, Матии, guestbooks, profiles and live rooms', () => {
    const refs = collectAssetRefs(source(), [world(id('d'))]);
    expect([...refs].sort()).toEqual([id('8'), id('9'), id('a'), id('b'), id('c'), id('d'), id('f')]);
  });

  it('throws when any row does not parse', () => {
    expect(() => collectAssetRefs(source({ subspaces: [{ id: 's_bad', data: '{"objects": 5}' }] }), [])).toThrow(/s_bad/);
    expect(() => collectAssetRefs(source({ subspaces: [{ id: 's_bad', data: 'not json' }] }), [])).toThrow();
    expect(() => collectAssetRefs(source({ matias: [{ userId: 'u_1', id: 'm', data: '{}' }] }), [])).toThrow(/u_1/);
  });
});

describe('sweepAssets', () => {
  let dir: string;
  const now = Date.now();

  async function asset(assetId: string, ageMs: number) {
    const t = new Date(now - ageMs);
    for (const [f, body] of [[assetId, 'xxxx'], [assetId + '.mime', 'image/png']] as const) {
      await writeFile(path.join(dir, f), body);
      await utimes(path.join(dir, f), t, t);
    }
  }

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'anti-void-gc-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('removes only old unreferenced assets, with their .mime', async () => {
    await asset(id('a'), 30 * DAY); // referenced
    await asset(id('e'), 30 * DAY); // orphan, old → removed
    await asset(id('f'), DAY); // orphan, fresh upload → kept
    await writeFile(path.join(dir, 'notes.txt'), 'not an asset');
    const result = await sweepAssets(dir, new Set([id('a')]), ASSET_GC_GRACE_MS, now);
    expect(result).toEqual({ files: 2, bytes: 4 + 'image/png'.length });
    expect((await readdir(dir)).sort()).toEqual([id('a'), id('a') + '.mime', id('f'), id('f') + '.mime', 'notes.txt'].sort());
  });

  it('skips the whole run when references cannot be read', async () => {
    await asset(id('e'), 30 * DAY);
    const broken = source({ subspaces: [{ id: 's_bad', data: '{' }] });
    expect(await runAssetGc(broken, () => [], dir)).toBeNull();
    expect(await readdir(dir)).toHaveLength(2);
  });

  it('keeps what a live room uses even if the database does not have it yet', async () => {
    await asset(id('d'), 30 * DAY);
    await asset(id('e'), 30 * DAY);
    expect(await runAssetGc(source(), () => [world(id('d'))], dir)).toEqual({ files: 2, bytes: 4 + 'image/png'.length });
    expect((await readdir(dir)).sort()).toEqual([id('d'), id('d') + '.mime']);
  });
});

/**
 * Turns the PNGs already on the server into WebP, once, in the background: files first, then the
 * references. Works like the music migration (musicMigration.ts), but a picture can be referenced
 * from any table, so every text cell of the database is looked through. A room somebody has open
 * waits for the next pass; originals stay for the orphan GC's week.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { KISS_DRAWING } from '../src/tutorial/kiss';
import type { AppDatabase } from './db';
import type { FsAssetRepository } from './fsAssets';
import { oneAtATime } from './musicMigration';

const META_KEY = 'image.compress';
const START_AFTER_MS = 45_000;
const RETRY_EVERY_MS = 60_000;
const MIN_GAIN = 0.9;
const ASSET_ID = /[0-9a-f]{64}/g;
/** Ids the code itself knows the file by. */
const KEEP = new Set([KISS_DRAWING]);

interface Progress {
  map: Record<string, string | null>;
  done: boolean;
}

export type CompressImage = (file: string) => Promise<Uint8Array | null>;

export interface ImageMigrationDeps {
  db: Pick<AppDatabase, 'assetTextCells' | 'setTextCell' | 'getMeta' | 'setMeta'>;
  assets: Pick<FsAssetRepository, 'dir' | 'has' | 'put'>;
  liveIds: () => ReadonlySet<string>;
  compress: CompressImage;
}

function readProgress(db: ImageMigrationDeps['db']): Progress {
  try {
    return (JSON.parse(db.getMeta(META_KEY) ?? 'null') as Progress | null) ?? { map: {}, done: false };
  } catch {
    return { map: {}, done: false };
  }
}

async function isPng(file: string): Promise<boolean> {
  const handle = await open(file, 'r');
  try {
    const { buffer } = await handle.read(Buffer.alloc(4), 0, 4, 0);
    return buffer[0] === 0x89 && buffer.toString('latin1', 1, 4) === 'PNG';
  } finally {
    await handle.close();
  }
}

export async function compressImages(deps: ImageMigrationDeps, progress: Progress): Promise<number> {
  const ids = new Set(deps.db.assetTextCells().flatMap((c) => c.text.match(ASSET_ID) ?? []));
  let saved = 0;
  for (const id of ids) {
    if (id in progress.map || KEEP.has(id)) continue;
    const file = path.join(deps.assets.dir, id);
    if (!existsSync(file) || !(await isPng(file))) continue;
    const size = (await stat(file)).size;
    const bytes = await deps.compress(file).catch(() => null);
    let result: string | null = null;
    if (bytes && bytes.length < size * MIN_GAIN) {
      result = createHash('sha256').update(bytes).digest('hex');
      await deps.assets.put(result, 'image/webp', bytes);
      saved += size - bytes.length;
    }
    progress.map[id] = result;
    deps.db.setMeta(META_KEY, JSON.stringify(progress));
  }
  return saved;
}

export async function switchReferences(deps: ImageMigrationDeps, progress: Progress): Promise<number> {
  const swap = (text: string) => text.replace(ASSET_ID, (id) => progress.map[id] ?? id);
  const olds = new Set(deps.db.assetTextCells().flatMap((c) => (c.text.match(ASSET_ID) ?? []).filter((id) => progress.map[id])));
  // Before anything changes: at no moment may an original look orphaned and old to the GC.
  for (const id of olds) await deps.assets.has(id);
  const live = deps.liveIds();
  let waiting = 0;
  for (const cell of deps.db.assetTextCells()) {
    const text = swap(cell.text);
    if (text === cell.text) continue;
    if (cell.subspaceId && live.has(cell.subspaceId)) {
      waiting++;
      continue;
    }
    deps.db.setTextCell(cell.table, cell.column, cell.rowid, text);
  }
  return waiting;
}

export async function runImageMigration(deps: ImageMigrationDeps): Promise<{ saved: number; waiting: number }> {
  const progress = readProgress(deps.db);
  if (progress.done) return { saved: 0, waiting: 0 };
  const saved = await compressImages(deps, progress);
  const waiting = await switchReferences(deps, progress);
  if (!waiting) {
    progress.done = true;
    deps.db.setMeta(META_KEY, JSON.stringify(progress));
  }
  return { saved, waiting };
}

const compressInWorker: CompressImage = oneAtATime(
  (file) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./imageCompress.worker.mjs', import.meta.url), { workerData: file });
      worker.once('message', (bytes: Uint8Array | null) => {
        resolve(bytes);
        void worker.terminate();
      });
      worker.once('error', reject);
    }),
);

export function startImageMigration(db: ImageMigrationDeps['db'], assets: ImageMigrationDeps['assets'], liveIds: ImageMigrationDeps['liveIds']): void {
  if (readProgress(db).done) return;
  const deps: ImageMigrationDeps = { db, assets, liveIds, compress: compressInWorker };
  let total = 0;
  const pass = () => {
    runImageMigration(deps).then(
      ({ saved, waiting }) => {
        total += saved;
        if (waiting) setTimeout(pass, RETRY_EVERY_MS).unref();
        else console.log(`Images compressed: ${(total / 1024 / 1024).toFixed(1)} MB saved`);
      },
      (err: unknown) => {
        console.error('Image migration failed, retrying:', err);
        setTimeout(pass, RETRY_EVERY_MS).unref();
      },
    );
  };
  setTimeout(pass, START_AFTER_MS).unref();
}

/**
 * Compresses the music already on the server, once, in the background after a start. Files come
 * first: each track is encoded and stored under its new id while everything keeps using the old
 * one. Then rooms are switched to the new ids, a room only while nobody has it open (its running
 * copy would write the old ids back); open rooms wait for the next pass.
 *
 * The originals stay: when a room stops using one, its grace period restarts, so the orphan GC
 * removes it only a week later. A restart continues from the progress kept in `meta`.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { musicKbps } from '../src/config/character';
import type { AppDatabase } from './db';
import type { FsAssetRepository } from './fsAssets';

const META_KEY = 'music.compress';
const MB = 1024 * 1024;
const START_AFTER_MS = 30_000;
const RETRY_EVERY_MS = 60_000;
/** A smaller gain isn't worth a generation of lossy encoding. */
const MIN_GAIN = 0.9;

export { musicKbps as targetKbps } from '../src/config/character';

interface Progress {
  /** Old id -> new id; null when the track stays as it is. */
  map: Record<string, string | null>;
  done: boolean;
}

export type Compress = (file: string, kbps: number) => Promise<Uint8Array | null>;

export interface MigrationDeps {
  db: Pick<AppDatabase, 'subspaceDataRows' | 'getMeta' | 'setMeta' | 'setSubspaceJson'>;
  assets: Pick<FsAssetRepository, 'dir' | 'has' | 'put'>;
  /** Ids of the rooms loaded right now. */
  liveIds: () => ReadonlySet<string>;
  compress: Compress;
}

function musicIds(json: string): string[] {
  const tracks = (JSON.parse(json) as { music?: { tracks?: { source?: { kind?: string; assetId?: string } }[] } }).music?.tracks ?? [];
  return tracks.flatMap((t) => (t.source?.kind === 'asset' && t.source.assetId ? [t.source.assetId] : []));
}

function readProgress(db: MigrationDeps['db']): Progress {
  try {
    return (JSON.parse(db.getMeta(META_KEY) ?? 'null') as Progress | null) ?? { map: {}, done: false };
  } catch {
    return { map: {}, done: false };
  }
}

/** Encodes every track not handled yet. Returns how many bytes the new files save. */
export async function compressTracks(deps: MigrationDeps, progress: Progress): Promise<number> {
  const ids = new Set(deps.db.subspaceDataRows().flatMap((r) => musicIds(r.data)));
  let saved = 0;
  for (const id of ids) {
    if (id in progress.map) continue;
    const file = path.join(deps.assets.dir, id);
    let result: string | null = null;
    if (existsSync(file)) {
      const size = (await stat(file)).size;
      const bytes = await deps.compress(file, musicKbps(size)).catch(() => null);
      if (bytes && bytes.length < size * MIN_GAIN) {
        result = createHash('sha256').update(bytes).digest('hex');
        await deps.assets.put(result, 'audio/webm', bytes);
        progress.map[result] = null;
        saved += size - bytes.length;
      }
    }
    progress.map[id] = result;
    deps.db.setMeta(META_KEY, JSON.stringify(progress));
  }
  return saved;
}

/** Switches every room nobody has open to the new ids. Returns how many rooms still wait. */
export async function switchRooms(deps: MigrationDeps, progress: Progress): Promise<number> {
  const replaced = Object.entries(progress.map).filter((e): e is [string, string] => e[1] !== null);
  const uses = (data: string) => replaced.filter(([from]) => data.includes(from));
  const olds = new Set(deps.db.subspaceDataRows().flatMap((r) => uses(r.data).map(([from]) => from)));
  // Before the rooms change: at no moment may an original look orphaned and old to the GC.
  for (const id of olds) await deps.assets.has(id);
  let waiting = 0;
  const live = deps.liveIds();
  for (const row of deps.db.subspaceDataRows()) {
    const found = uses(row.data);
    if (!found.length) continue;
    if (live.has(row.id)) {
      waiting++;
      continue;
    }
    deps.db.setSubspaceJson(row.id, found.reduce((data, [from, to]) => data.split(from).join(to), row.data));
  }
  return waiting;
}

export async function runMusicMigration(deps: MigrationDeps): Promise<{ saved: number; waiting: number }> {
  const progress = readProgress(deps.db);
  const saved = progress.done ? 0 : await compressTracks(deps, progress);
  const waiting = progress.done ? 0 : await switchRooms(deps, progress);
  if (!waiting && !progress.done) {
    progress.done = true;
    deps.db.setMeta(META_KEY, JSON.stringify(progress));
  }
  return { saved, waiting };
}

/** Jobs of both migrations queue up: never two encoders at once, and a rest after each as long as it took (up to 5 s). */
let queue: Promise<unknown> = Promise.resolve();
const MAX_REST_MS = 5000;
export function oneAtATime<A extends unknown[], R>(job: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return (...args) => {
    let startedAt = 0;
    const run = queue.then(() => {
      startedAt = Date.now();
      return job(...args);
    });
    queue = run.catch(() => undefined).then(() => new Promise((rest) => setTimeout(rest, Math.min(MAX_REST_MS, Date.now() - startedAt))));
    return run;
  };
}

const compressInWorker: Compress = oneAtATime((file, kbps) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./musicCompress.worker.mjs', import.meta.url), { workerData: { file, kbps } });
    worker.once('message', (bytes: Uint8Array | null) => {
      resolve(bytes);
      void worker.terminate();
    });
    worker.once('error', reject);
  }),
);

export function startMusicMigration(db: MigrationDeps['db'], assets: MigrationDeps['assets'], liveIds: MigrationDeps['liveIds']): void {
  if (readProgress(db).done) return;
  const deps: MigrationDeps = { db, assets, liveIds, compress: compressInWorker };
  let total = 0;
  const pass = () => {
    runMusicMigration(deps).then(
      ({ saved, waiting }) => {
        total += saved;
        if (waiting) setTimeout(pass, RETRY_EVERY_MS).unref();
        else console.log(`Music compressed: ${(total / MB).toFixed(1)} MB saved`);
      },
      (err: unknown) => {
        console.error('Music migration failed, retrying:', err);
        setTimeout(pass, RETRY_EVERY_MS).unref();
      },
    );
  };
  setTimeout(pass, START_AFTER_MS).unref();
}

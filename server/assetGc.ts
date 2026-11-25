/**
 * Orphan asset GC. Uploaded images and music (`<dataDir>/assets/<sha256>` + `.mime`) are shared
 * by content, so nothing deletes them when a subspace, a Матия or a guestbook entry goes away.
 * Once a day every asset still referenced anywhere is collected, and files nobody references are
 * removed — but only after a grace period, because a fresh upload is referenced by nothing until
 * the world or Матия that uses it is saved.
 *
 * Deleting on partial knowledge would destroy someone's world, so any doubt (a row that doesn't
 * parse, a failed query) skips the whole run.
 */
import { readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { characterAssetIds } from '../src/model/character';
import { characterSchema, repairSubspace, subspaceSchema } from '../src/model/schemas';
import { subspaceAssetIds } from '../src/model/subspace';
import type { SubspaceData } from '../src/types/subspace';
import type { AppDatabase } from './db';

/** Unreferenced files younger than this stay: they may belong to something not saved yet. */
export const ASSET_GC_GRACE_MS = 7 * 24 * 3600_000;
const GC_EVERY_MS = 24 * 3600_000;
const FIRST_GC_AFTER_MS = 60_000;
const ASSET_FILE = /^([0-9a-f]{64})(\.mime)?$/;

export type AssetRefSource = Pick<AppDatabase, 'subspaceDataRows' | 'matiaDataRows' | 'guestbookAssetIds' | 'profileAssetIds' | 'coverAssetIds' | 'stickerAssetIds' | 'achievementAssetIds' | 'badgeAssetIds' | 'groupPhotoRows'>;

/** Every asset id referenced by the database and by the rooms running right now. Throws on any row it can't read. */
export function collectAssetRefs(db: AssetRefSource, live: readonly Readonly<SubspaceData>[]): Set<string> {
  const refs = new Set<string>();
  const add = (ids: readonly string[]) => {
    for (const id of ids) refs.add(id);
  };
  for (const row of db.subspaceDataRows()) {
    const raw: unknown = JSON.parse(row.data);
    const parsed = subspaceSchema.safeParse(raw);
    const subspace = parsed.success ? parsed.data : repairSubspace(raw)?.subspace;
    if (!subspace) throw new Error(`subspace ${row.id} does not parse`);
    add(subspaceAssetIds(subspace));
  }
  for (const row of db.matiaDataRows()) {
    const parsed = characterSchema.safeParse(JSON.parse(row.data));
    if (!parsed.success) throw new Error(`Матия ${row.userId}/${row.id} does not parse`);
    add(characterAssetIds(parsed.data));
  }
  add(db.guestbookAssetIds());
  add(db.profileAssetIds());
  add(db.coverAssetIds());
  add(db.stickerAssetIds());
  add(db.achievementAssetIds());
  add(db.badgeAssetIds());
  // The New Year group photo keeps its copy of the room and the Матии on it for good.
  const photo = db.groupPhotoRows();
  for (const data of photo.subspaces) {
    const raw: unknown = JSON.parse(data);
    const parsed = subspaceSchema.safeParse(raw);
    const subspace = parsed.success ? parsed.data : repairSubspace(raw)?.subspace;
    if (!subspace) throw new Error('the group photo room does not parse');
    add(subspaceAssetIds(subspace));
  }
  for (const data of photo.characters) {
    const parsed = characterSchema.safeParse(JSON.parse(data));
    if (!parsed.success) throw new Error('a Матия on the group photo does not parse');
    add(characterAssetIds(parsed.data));
  }
  add(photo.images);
  for (const subspace of live) add(subspaceAssetIds(subspace as SubspaceData));
  return refs;
}

export interface SweepResult {
  files: number;
  bytes: number;
}

/** Deletes assets (the file and its `.mime`) that are not in `referenced` and were last touched before the grace period. */
export async function sweepAssets(dir: string, referenced: ReadonlySet<string>, graceMs = ASSET_GC_GRACE_MS, now = Date.now()): Promise<SweepResult> {
  const out: SweepResult = { files: 0, bytes: 0 };
  const orphans = new Set<string>();
  for (const name of await readdir(dir)) {
    const id = ASSET_FILE.exec(name)?.[1];
    if (id && !referenced.has(id)) orphans.add(id);
  }
  for (const id of orphans) {
    const file = path.join(dir, id);
    const [main, mime] = await Promise.all([stat(file).catch(() => null), stat(file + '.mime').catch(() => null)]);
    // The later of the two: FsAssetRepository.has() refreshes the .mime, a fresh upload writes both.
    const touched = Math.max(main?.mtimeMs ?? 0, mime?.mtimeMs ?? 0) || now;
    if (now - touched < graceMs) continue;
    for (const [f, st] of [[file, main], [file + '.mime', mime]] as const) {
      if (!st?.isFile()) continue;
      try {
        await unlink(f);
        out.files++;
        out.bytes += st.size;
      } catch {
        // Gone already or locked: the next run gets it.
      }
    }
  }
  return out;
}

/** One GC run; never throws. Skipped entirely when the references can't all be read. */
export async function runAssetGc(db: AssetRefSource, live: () => readonly Readonly<SubspaceData>[], dir: string, graceMs = ASSET_GC_GRACE_MS): Promise<SweepResult | null> {
  let refs: Set<string>;
  try {
    refs = collectAssetRefs(db, live());
  } catch (err) {
    console.error('Asset GC skipped, could not collect references:', err instanceof Error ? err.message : err);
    return null;
  }
  try {
    const result = await sweepAssets(dir, refs, graceMs);
    console.log(`Asset GC: ${refs.size} referenced, removed ${result.files} file(s), ${(result.bytes / 1024 / 1024).toFixed(1)} MB`);
    return result;
  } catch (err) {
    console.error('Asset GC failed:', err);
    return null;
  }
}

/** A minute after start, then daily. The timers never keep the process alive. */
export function startAssetGc(db: AssetRefSource, live: () => readonly Readonly<SubspaceData>[], dir: string): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runAssetGc(db, live, dir);
    } finally {
      running = false;
    }
  };
  setTimeout(() => void tick(), FIRST_GC_AFTER_MS).unref();
  setInterval(() => void tick(), GC_EVERY_MS).unref();
}

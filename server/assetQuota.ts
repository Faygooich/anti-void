/**
 * What an account may upload. Assets belong to nobody (they are shared by content), so an account's
 * share is the size of everything its rooms, Матии and profile reference.
 */
import { MAX_GIF_BYTES, MAX_MUSIC_BYTES, STORAGE_QUOTA_BYTES } from '../src/config/character';
import type { UploadRefusal } from '../src/network/protocol';
import type { AppDatabase, User } from './db';
import type { FsAssetRepository } from './fsAssets';

const MB = 1024 * 1024;
const DAY_MS = 24 * 3600_000;

/**
 * New bytes one account may put on the server in a day. The storage limit counts only what the
 * account's rooms, Матии and profile reference, and a file nothing references yet (every fresh
 * upload) stays for the orphan GC's grace period: without this, one player could fill the disk.
 * Twice the storage limit: enough to rebuild everything one has from scratch, twice.
 */
export const UPLOAD_DAY_BYTES = 2 * STORAGE_QUOTA_BYTES;
/** With less than this free on the data volume, players' uploads wait: the database must keep writing (DISK_RESERVE_MB). */
export const DISK_RESERVE_BYTES = Math.max(0, Number(process.env.DISK_RESERVE_MB ?? 256) || 0) * MB;

/** What each account uploaded lately; kept in memory (a restart forgives the day, the disk reserve still holds). */
export class UploadBudget {
  private readonly spent = new Map<string, { at: number; size: number }[]>();

  used(userId: string, now = Date.now()): number {
    const list = (this.spent.get(userId) ?? []).filter((x) => now - x.at < DAY_MS);
    if (list.length) this.spent.set(userId, list);
    else this.spent.delete(userId);
    return list.reduce((sum, x) => sum + x.size, 0);
  }

  add(userId: string, size: number, now = Date.now()): void {
    this.spent.set(userId, [...(this.spent.get(userId) ?? []), { at: now, size }]);
  }
}

/** The server's one tally: the HTTP upload and the rooms' uploads count together. */
const sharedBudget = new UploadBudget();

/** The account's limit; the staff has none. A subscription's bigger limit will be decided here. */
export function storageQuota(user: Pick<User, 'role'>): number {
  return user.role === 'user' ? STORAGE_QUOTA_BYTES : Infinity;
}

/** Bytes the account's rooms, Матии and profile reference: what its limit counts (Аккаунт shows it). */
export async function storageUsed(db: Pick<AppDatabase, 'userAssetIds'>, assets: Pick<FsAssetRepository, 'locate'>, userId: string): Promise<number> {
  let used = 0;
  for (const id of db.userAssetIds(userId)) used += (await assets.locate(id))?.size ?? 0;
  return used;
}

/**
 * Why this account may not keep this file, or null: then the file counts against the account's day
 * (so call it once per file, right before storing it).
 */
export async function uploadProblem(
  db: Pick<AppDatabase, 'userAssetIds'>,
  assets: Pick<FsAssetRepository, 'locate'> & Partial<Pick<FsAssetRepository, 'freeBytes'>>,
  user: Pick<User, 'id' | 'role'>,
  mime: string,
  size: number,
  budget: UploadBudget = sharedBudget,
  now = Date.now(),
): Promise<UploadRefusal | null> {
  const quota = storageQuota(user);
  if (quota === Infinity) return null;
  if (mime === 'image/gif' && size > MAX_GIF_BYTES) return { code: 'fileTooBig', mb: MAX_GIF_BYTES / MB };
  if (mime.startsWith('audio/') && size > MAX_MUSIC_BYTES) return { code: 'fileTooBig', mb: MAX_MUSIC_BYTES / MB };
  const used = await storageUsed(db, assets, user.id);
  if (used + size > quota) return { code: 'storageFull', used: Math.ceil(used / MB), limit: quota / MB };
  if (budget.used(user.id, now) + size > UPLOAD_DAY_BYTES) return { code: 'uploadLimit' };
  const free = await assets.freeBytes?.();
  if (free !== null && free !== undefined && free - size < DISK_RESERVE_BYTES) return { code: 'uploadLimit' };
  budget.add(user.id, size, now);
  return null;
}

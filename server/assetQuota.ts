/**
 * What an account may upload. Assets belong to nobody (they are shared by content), so an account's
 * share is the size of everything its rooms, Матии and profile reference.
 */
import { MAX_GIF_BYTES, MAX_MUSIC_BYTES, STORAGE_QUOTA_BYTES } from '../src/config/character';
import type { UploadRefusal } from '../src/network/protocol';
import type { AppDatabase, User } from './db';
import type { FsAssetRepository } from './fsAssets';

const MB = 1024 * 1024;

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

export async function uploadProblem(
  db: Pick<AppDatabase, 'userAssetIds'>,
  assets: Pick<FsAssetRepository, 'locate'>,
  user: Pick<User, 'id' | 'role'>,
  mime: string,
  size: number,
): Promise<UploadRefusal | null> {
  const quota = storageQuota(user);
  if (quota === Infinity) return null;
  if (mime === 'image/gif' && size > MAX_GIF_BYTES) return { code: 'fileTooBig', mb: MAX_GIF_BYTES / MB };
  if (mime.startsWith('audio/') && size > MAX_MUSIC_BYTES) return { code: 'fileTooBig', mb: MAX_MUSIC_BYTES / MB };
  const used = await storageUsed(db, assets, user.id);
  return used + size > quota ? { code: 'storageFull', used: Math.ceil(used / MB), limit: quota / MB } : null;
}

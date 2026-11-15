import { describe, expect, it } from 'vitest';
import { DISK_RESERVE_BYTES, UPLOAD_DAY_BYTES, UploadBudget, uploadProblem } from './assetQuota';

const MB = 1024 * 1024;
const db = { userAssetIds: () => new Set(['a', 'b']) };
const assets = (mb: number) => ({ locate: async () => ({ file: '', mime: '', size: mb * MB }) });
const user = { id: 'u', role: 'user' } as const;

describe('upload limits', () => {
  it('counts what the account references', async () => {
    expect(await uploadProblem(db, assets(100), user, 'image/png', MB)).toBeNull();
    expect(await uploadProblem(db, assets(150), user, 'image/png', MB)).toEqual({ code: 'storageFull', used: 300, limit: 300 });
  });

  it('limits a GIF and a track', async () => {
    expect(await uploadProblem(db, assets(1), user, 'image/gif', 6 * MB)).toEqual({ code: 'fileTooBig', mb: 5 });
    expect(await uploadProblem(db, assets(1), user, 'audio/webm', 17 * MB)).toEqual({ code: 'fileTooBig', mb: 16 });
  });

  it('lets the staff through', async () => {
    expect(await uploadProblem(db, assets(999), { id: 'm', role: 'moderator' }, 'image/gif', 20 * MB)).toBeNull();
  });
});

describe('Security #3: uploads nothing references cannot fill the disk', () => {
  it("an account's new files of one day stop at the day's allowance, whatever references them", async () => {
    const budget = new UploadBudget();
    // Nothing references these files, so the storage limit alone never refuses them.
    const empty = { userAssetIds: () => new Set<string>() };
    const chunk = 20 * MB;
    let stored = 0;
    for (let i = 0; i < 100; i++) {
      if (await uploadProblem(empty, assets(0), user, 'image/png', chunk, budget)) break;
      stored += chunk;
    }
    expect(stored).toBe(UPLOAD_DAY_BYTES);
    expect(await uploadProblem(empty, assets(0), user, 'image/png', chunk, budget)).toEqual({ code: 'uploadLimit' });
    // Another account has its own, and a day later it is free again.
    expect(await uploadProblem(empty, assets(0), { id: 'other', role: 'user' }, 'image/png', chunk, budget)).toBeNull();
    expect(await uploadProblem(empty, assets(0), user, 'image/png', chunk, budget, Date.now() + 25 * 3600_000)).toBeNull();
  });

  it('nothing new is taken while the disk is nearly full (the database needs the rest)', async () => {
    const budget = new UploadBudget();
    const empty = { userAssetIds: () => new Set<string>() };
    const full = { locate: async () => null, freeBytes: async () => DISK_RESERVE_BYTES - 1 };
    const roomy = { locate: async () => null, freeBytes: async () => DISK_RESERVE_BYTES + 100 * MB };
    expect(await uploadProblem(empty, full, user, 'image/png', MB, budget)).toEqual({ code: 'uploadLimit' });
    expect(await uploadProblem(empty, roomy, user, 'image/png', MB, budget)).toBeNull();
  });
});

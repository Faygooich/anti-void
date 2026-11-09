import { describe, expect, it } from 'vitest';
import { uploadProblem } from './assetQuota';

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

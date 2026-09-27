import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AppDatabase, SESSION_TTL_MS } from './db';

describe('sessions', () => {
  it('expire after SESSION_TTL_MS without use', async () => {
    const db = new AppDatabase(':memory:');
    const user = await db.createUser('tester', 'secret-pass');
    const fresh = db.createSession(user!.id);
    const stale = db.createSession(user!.id);
    expect(db.sessionUser(stale)?.id).toBe(user!.id);

    // Pretend the stale one was last used just over the TTL ago.
    const old = new Date(Date.now() - SESSION_TTL_MS - 60_000).toISOString();
    (db as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): unknown } } }).db
      .prepare('UPDATE sessions SET last_seen = ? WHERE token_hash <> ?')
      .run(old, (await import('node:crypto')).createHash('sha256').update(fresh).digest('hex'));

    expect(db.sessionUser(stale)).toBeNull();
    expect(db.sessionUser(fresh)?.id).toBe(user!.id);
    db.close();
  });

  it('are pruned in bulk', async () => {
    const db = new AppDatabase(':memory:');
    const user = await db.createUser('tester', 'secret-pass');
    db.createSession(user!.id);
    db.createSession(user!.id);
    expect(db.pruneSessions()).toBe(0);
    expect(db.pruneSessions(Date.now() + SESSION_TTL_MS + 60_000)).toBe(2);
    db.close();
  });
});

describe('snapshotTo', () => {
  it('writes a consistent copy that opens as a database', { timeout: 30_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'anti-void-db-'));
    try {
      const db = new AppDatabase(path.join(dir, 'live.db'));
      await db.createUser('tester', 'secret-pass');
      await db.snapshotTo(path.join(dir, 'copy.db'));
      db.close();
      const copy = new AppDatabase(path.join(dir, 'copy.db'));
      expect(copy.stats().users).toBe(1);
      copy.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

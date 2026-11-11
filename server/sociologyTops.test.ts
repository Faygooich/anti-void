import { describe, expect, it } from 'vitest';
import { createEmptySubspace } from '../src/model/subspace';
import { AppDatabase } from './db';
import { dayStartMs, HOUR_MS, Sociology } from './sociology';
import { topsReport } from './sociologyReport';

const run = (db: AppDatabase, sql: string, ...args: unknown[]) => (db as unknown as { db: { prepare(s: string): { run(...a: unknown[]): void } } }).db.prepare(sql).run(...args);

describe('topsReport', () => {
  it('ranks players; admins and the guide take no place; own guestbook and own room do not count', async () => {
    const db = new AppDatabase(':memory:', ['boss']);
    const boss = (await db.createUser('boss', 'secret-pass-123'))!;
    const guide = (await db.createUser('cereteel', 'secret-pass-123'))!;
    const a = (await db.createUser('top_a', 'secret-pass-123'))!;
    const b = (await db.createUser('top_b', 'secret-pass-123'))!;
    const now = dayStartMs('2026-11-12') + 20 * HOUR_MS;
    const at = dayStartMs('2026-11-11') + HOUR_MS;
    for (const u of [boss, guide, a, b]) run(db, 'UPDATE users SET created_at = ? WHERE id = ?', new Date(at).toISOString(), u.id);
    const room = db.createSubspace(a.id, 'top_room', { ...createEmptySubspace('Комната'), id: 's_top' })!;
    run(db, 'UPDATE subspaces SET created_at = ? WHERE id = ?', new Date(at).toISOString(), room.id);
    const stay = (id: string, min: number) => db.playEnd(db.playStart(id, room.id, at), at + min * 60_000);
    stay(b.id, 30);
    stay(boss.id, 90);
    stay(guide.id, 60);
    stay(a.id, 10);
    new Sociology(db, { playingIds: () => [], hereIds: () => [] }, now).backfill(now);
    run(db, "INSERT INTO guestbook_entries(id, book_id, author_id, username, matia_name, text, created_at, created_ms) VALUES ('e1', ?, ?, 'x', 'x', 'hi', '', ?), ('e2', ?, ?, 'x', 'x', 'mine', '', ?)", room.id, b.id, at, room.id, a.id, at);

    const r = topsReport(db, 'week', '2026-11-12', now);
    expect(r.tops.game).toEqual([
      { username: 'top_b', n: 30 * 60_000 },
      { username: 'top_a', n: 10 * 60_000 },
    ]);
    expect(r.tops.subspaces).toEqual([{ username: 'top_a', n: 1 }]);
    // The guide and the admin were guests too, but only b counts as a ranked player; the owner's guests are everyone else.
    expect(r.tops.guests).toEqual([{ username: 'top_a', n: 3 }]);
    expect(r.tops.visited).toEqual([{ username: 'top_b', n: 1 }]);
    expect(r.tops.entries).toEqual([{ username: 'top_b', n: 1 }]);
    expect(r.tops.badges).toEqual([]);
  });
});

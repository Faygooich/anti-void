import { describe, expect, it } from 'vitest';
import { AppDatabase } from './db';
import { createEmptySubspace } from '../src/model/subspace';
import { SitePresence } from './presence';
import { DAY_MS, dayStartMs, HOUR_MS, mskDay, rebuildHours, Sociology } from './sociology';

type Row = Record<string, unknown>;
// The tables are private to the database class: read them the way an admin query would.
const all = (db: AppDatabase, sql: string, ...args: unknown[]): Row[] => (db as unknown as { db: { prepare(s: string): { all(...a: unknown[]): Row[] } } }).db.prepare(sql).all(...args);

describe('Moscow days', () => {
  it('a day begins at 00:00 MSK = 21:00 UTC the evening before', () => {
    expect(mskDay(Date.parse('2026-11-10T20:59:59Z'))).toBe('2026-11-10');
    expect(mskDay(Date.parse('2026-11-10T21:00:00Z'))).toBe('2026-11-11');
    expect(dayStartMs('2026-11-11')).toBe(Date.parse('2026-11-10T21:00:00Z'));
  });
});

describe('rebuildHours', () => {
  it('peak and average per hour; a rejoin at the same moment is not two', () => {
    const h = 10 * HOUR_MS;
    const out = rebuildHours(
      [
        { userId: 'a', startedMs: h, endedMs: h + HOUR_MS / 2 },
        { userId: 'a', startedMs: h + HOUR_MS / 2, endedMs: h + HOUR_MS },
        { userId: 'b', startedMs: h + HOUR_MS / 4, endedMs: h + 2 * HOUR_MS },
      ],
      h,
      h + 2 * HOUR_MS,
    );
    expect(out.get(h)).toEqual({ max: 2, avg: 1.75 });
    expect(out.get(h + HOUR_MS)).toEqual({ max: 1, avg: 1 });
  });
});

describe('Sociology', () => {
  const setup = async () => {
    const db = new AppDatabase(':memory:');
    const u = (await db.createUser('soc_a', 'secret-pass-123'))!;
    const v = (await db.createUser('soc_b', 'secret-pass-123'))!;
    return { db, u, v };
  };

  it('site time from beats goes to the account and the Moscow day', async () => {
    const { db, u } = await setup();
    let soc: Sociology | null = null;
    const presence = new SitePresence(db, (id, ms, at) => soc!.addSite(id, ms, at));
    soc = new Sociology(db, { playingIds: () => [], hereIds: (now) => presence.here(now) });
    const t0 = Date.parse('2026-11-11T09:00:00Z');
    for (let i = 0; i <= 5; i++) presence.beat(u.id, t0 + i * 60_000);
    presence.away(u.id, t0 + 5 * 60_000 + 30_000);
    // A beat after a silence longer than the TTL counts nothing for the gap.
    presence.beat(u.id, t0 + 20 * 60_000);
    soc.flush();
    expect(all(db, 'SELECT day, site_ms FROM stat_user_day WHERE user_id = ?', u.id)).toEqual([{ day: '2026-11-11', site_ms: 5.5 * 60_000 }]);
  });

  it('game time per day and per room, split at Moscow midnight; guests without the owner', async () => {
    const { db, u, v } = await setup();
    const room = db.createSubspace(u.id, 'soc_room', { ...createEmptySubspace('Комната'), id: 's_soc' })!;
    const midnight = dayStartMs('2026-11-11');
    // The owner: 30 min across midnight. The guest: two stays the same evening.
    const s1 = db.playStart(u.id, room.id, midnight - 10 * 60_000);
    db.playEnd(s1, midnight + 20 * 60_000);
    const s2 = db.playStart(v.id, room.id, midnight - 60 * 60_000);
    db.playEnd(s2, midnight - 50 * 60_000);
    const s3 = db.playStart(v.id, room.id, midnight - 30 * 60_000);
    db.playEnd(s3, midnight - 25 * 60_000);
    const soc = new Sociology(db, { playingIds: () => [], hereIds: () => [] });
    soc.backfill(midnight + 2 * HOUR_MS);
    expect(all(db, 'SELECT day, user_id, game_ms FROM stat_user_day ORDER BY day, user_id').map((r) => [r.day, r.user_id === u.id ? 'owner' : 'guest', Number(r.game_ms) / 60_000]).sort()).toEqual(
      [
        ['2026-11-10', 'guest', 15],
        ['2026-11-10', 'owner', 10],
        ['2026-11-11', 'owner', 20],
      ].sort(),
    );
    expect(all(db, 'SELECT day, game_ms, stays, visitors FROM stat_room_day ORDER BY day')).toEqual([
      { day: '2026-11-10', game_ms: 25 * 60_000, stays: 2, visitors: 1 },
      { day: '2026-11-11', game_ms: 20 * 60_000, stays: 0, visitors: 0 },
    ]);
    // The hours the history covers got a count from it, marked as rebuilt.
    const hours = all(db, 'SELECT hour_ms, game_max, rebuilt FROM stat_online ORDER BY hour_ms');
    expect(hours.length).toBeGreaterThan(0);
    expect(hours.every((h) => h.rebuilt === 1)).toBe(true);
    expect(Math.max(...hours.map((h) => Number(h.game_max)))).toBe(1);
    // Rebuilding again changes nothing.
    soc.backfill(midnight + 2 * HOUR_MS);
    expect(all(db, 'SELECT COUNT(*) AS n FROM stat_room_day')[0]!.n).toBe(2);
  });

  it('samples count playing and all here (no one twice) into the hour, peak and sum', async () => {
    const { db } = await setup();
    let playing = ['a'];
    let here = ['a', 'b', 'c'];
    const soc = new Sociology(db, { playingIds: () => playing, hereIds: () => here });
    const h = Math.floor(Date.now() / HOUR_MS) * HOUR_MS - DAY_MS;
    soc.sample(h + 60_000);
    playing = ['a', 'b'];
    here = [];
    soc.sample(h + 6 * 60_000);
    expect(all(db, 'SELECT samples, game_sum, game_max, all_sum, all_max, rebuilt FROM stat_online WHERE hour_ms = ?', h)).toEqual([
      { samples: 2, game_sum: 3, game_max: 2, all_sum: 5, all_max: 3, rebuilt: 0 },
    ]);
  });
});

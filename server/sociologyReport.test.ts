import { describe, expect, it } from 'vitest';
import { AppDatabase } from './db';
import { dayStartMs, HOUR_MS } from './sociology';
import { activityReport, addDays, monday, roomsReport, socialReport } from './sociologyReport';

const run = (db: AppDatabase, sql: string, ...args: unknown[]) => (db as unknown as { db: { prepare(s: string): { run(...a: unknown[]): void } } }).db.prepare(sql).run(...args);

describe('days', () => {
  it('weeks begin on Monday', () => {
    expect(monday('2026-11-11')).toBe('2026-11-09'); // a Wednesday
    expect(monday('2026-11-09')).toBe('2026-11-09');
    expect(monday('2026-11-15')).toBe('2026-11-09'); // Sunday
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
  });
});

describe('activityReport', () => {
  it('totals, the period before, newcomers coming back, the week by days', async () => {
    const db = new AppDatabase(':memory:');
    const a = (await db.createUser('rep_a', 'secret-pass-123'))!;
    const b = (await db.createUser('rep_b', 'secret-pass-123'))!;
    const c = (await db.createUser('rep_c', 'secret-pass-123'))!;
    // a made on Mon 9th, back on the 10th; b made on the 10th, back on the 14th; c made on the 3rd.
    const at = (day: string, h = 12) => new Date(dayStartMs(day) + h * HOUR_MS).toISOString();
    run(db, 'UPDATE users SET created_at = ? WHERE id = ?', at('2026-11-09'), a.id);
    run(db, 'UPDATE users SET created_at = ? WHERE id = ?', at('2026-11-10'), b.id);
    run(db, 'UPDATE users SET created_at = ? WHERE id = ?', at('2026-11-03'), c.id);
    const day = (d: string, id: string, game: number, site: number) => run(db, 'INSERT INTO stat_user_day(day, user_id, game_ms, site_ms) VALUES (?, ?, ?, ?)', d, id, game, site);
    day('2026-11-09', a.id, 60_000, 120_000);
    day('2026-11-10', a.id, 0, 30_000);
    day('2026-11-10', b.id, 600_000, 600_000);
    day('2026-11-14', b.id, 60_000, 0);
    day('2026-11-04', c.id, 60_000, 60_000);
    run(db, 'INSERT INTO tutorial_done(user_id, done_ms) VALUES (?, 1)', a.id);
    run(db, 'INSERT INTO stat_online(hour_ms, samples, game_sum, game_max, all_sum, all_max) VALUES (?, 12, 12, 2, 24, 3)', dayStartMs('2026-11-10') + 15 * HOUR_MS);

    const now = dayStartMs('2026-11-15') + 20 * HOUR_MS;
    const week = activityReport(db, 'week', '2026-11-11', now);
    expect([week.from, week.to, week.prev]).toEqual(['2026-11-09', '2026-11-15', { from: '2026-11-02', to: '2026-11-08' }]);
    expect(week.now).toEqual({ players: 2, siteUsers: 2, peakGame: 2, peakAll: 3, gameMs: 720_000, siteMs: 750_000, registered: 2, tutorial: 1, entered: 2, back1: 1, back7: 2 });
    expect(week.before).toMatchObject({ players: 1, registered: 1, back1: 1 });
    expect(week.days.map((d) => d.players)).toEqual([1, 1, 0, 0, 0, 1, 0]);
    expect(week.days[1]).toMatchObject({ siteUsers: 2, registered: 1, totalUsers: 3, peakAll: 3, avgAll: 2 });
    expect(week.firstDay).toBe('2026-11-03');

    const one = activityReport(db, 'day', '2026-11-10', now);
    expect(one.days).toHaveLength(14);
    expect(one.days.at(-1)!.from).toBe('2026-11-10');
    expect(one.hours![15]).toMatchObject({ peakGame: 2, peakAll: 3, avgGame: 1, avgAll: 2 });
    expect(one.hours![14]!.peakAll).toBeNull();

    // A day before anything is moved to the first one; a future day to today.
    expect(activityReport(db, 'day', '2020-01-01', now).from).toBe('2026-11-03');
    expect(activityReport(db, 'day', '2030-01-01', now).from).toBe('2026-11-15');
    const all = activityReport(db, 'all', null, now);
    expect([all.from, all.to, all.prev, all.bucket, all.days.length]).toEqual(['2026-11-03', '2026-11-15', null, 'day', 13]);
  });
});

describe('roomsReport and socialReport', () => {
  it('guests counted once over the week, the owner never; made things by day; temperaments', async () => {
    const { createEmptySubspace } = await import('../src/model/subspace');
    const { Sociology } = await import('./sociology');
    const db = new AppDatabase(':memory:');
    const owner = (await db.createUser('rr_owner', 'secret-pass-123'))!;
    const guest = (await db.createUser('rr_guest', 'secret-pass-123'))!;
    const room = db.createSubspace(owner.id, 'rr_room', { ...createEmptySubspace('Комната'), id: 's_rr' })!;
    const now = dayStartMs('2026-11-12') + 20 * HOUR_MS;
    const stay = (id: string, day: string, h: number, min: number) => db.playEnd(db.playStart(id, room.id, dayStartMs(day) + h * HOUR_MS), dayStartMs(day) + h * HOUR_MS + min * 60_000);
    stay(guest.id, '2026-11-10', 10, 30);
    stay(guest.id, '2026-11-11', 10, 20); // the same guest the next day
    stay(owner.id, '2026-11-11', 12, 60);
    new Sociology(db, { playingIds: () => [], hereIds: () => [] }, now).backfill(now);

    const rooms = roomsReport(db, 'week', '2026-11-12', now);
    expect(rooms.now).toMatchObject({ stays: 2, visited: 1, guests: 1 });
    expect(rooms.top).toEqual([{ id: room.id, handle: 'rr_room', name: 'Комната', owner: 'rr_owner', guests: 1, gameMs: 110 * 60_000, stays: 2 }]);
    expect(rooms.days.map((d) => d.guests)).toEqual([0, 1, 1, 0, 0, 0, 0]);
    expect(rooms.access.link + rooms.access.public + rooms.access.private + rooms.access.whitelist).toBe(1);

    const at = dayStartMs('2026-11-11') + HOUR_MS;
    run(db, "INSERT INTO guestbook_entries(id, book_id, author_id, username, matia_name, text, drawing, created_at, created_ms) VALUES ('g1', 'b', ?, 'x', 'x', 'hi', 'd', '', ?)", guest.id, at);
    run(db, "INSERT INTO guestbook_entries(id, book_id, author_id, username, matia_name, text, created_at, created_ms) VALUES ('g2', 'b', ?, 'x', 'x', 'hi', '', ?)", guest.id, at);
    run(db, "INSERT INTO user_badges(user_id, badge_id, got_at, got_ms, source) VALUES (?, 'b1', '', ?, 'admin'), (?, 'b1', '', ?, 'admin')", guest.id, at, owner.id, at);
    const matia = (id: string, data: object) => run(db, "INSERT INTO matias(user_id, id, name, data, created_at, modified_at) VALUES (?, ?, 'm', ?, ?, ?)", guest.id, id, JSON.stringify(data), new Date(at).toISOString(), new Date(at).toISOString());
    matia('m1', { profileId: 'calm', customProfile: null });
    matia('m2', { profileId: 'calm', customProfile: null });
    matia('m3', { profileId: 'own1', customProfile: { id: 'own1' } });
    const social = socialReport(db, 'week', '2026-11-12', now);
    expect(social.now).toEqual({ entries: 2, drawn: 1, stickers: 0, achievements: 0, badges: 2, matias: 3 });
    expect(social.days[2]).toMatchObject({ entries: 2, badges: 2, matias: 3 });
    expect(social.badges).toEqual([{ id: 'b1', name: { ru: 'b1', en: 'b1' }, count: 2 }]);
    expect(social.temperaments).toEqual([{ id: 'calm', count: 2 }, { id: '_custom', count: 1 }]);
  });
});

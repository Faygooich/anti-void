import { describe, expect, it } from 'vitest';
import { AppDatabase } from './db';

describe('the admin timed notifications', () => {
  it('reach everyone, by time played, one player or those through the tutorial, until their time', async () => {
    const db = new AppDatabase(':memory:');
    const admin = (await db.createUser('boss', 'secret-pass'))!;
    const fresh = (await db.createUser('fresh', 'secret-pass'))!;
    const old = (await db.createUser('old', 'secret-pass'))!;
    // @old played 5 hours and went through the tutorial.
    const stay = db.playStart(old.id, 's1', Date.now() - 5 * 3_600_000);
    db.playEnd(stay);
    db.tutorialBadge(old.id);

    const base = { minHours: null, targetId: null, hours: 24, dismissOnRead: false };
    const all = db.postNotice(admin.id, { ...base, text: 'всем', audience: 'all' });
    const played = db.postNotice(admin.id, { ...base, text: 'от 3 ч', audience: 'played', minHours: 3 });
    const one = db.postNotice(admin.id, { ...base, text: 'тебе', audience: 'user', targetId: fresh.id, dismissOnRead: true });
    const tut = db.postNotice(admin.id, { ...base, text: 'прошли', audience: 'tutorial' });

    const ids = (u: string) => db.noticesFor(u).map((n) => n.id);
    expect(ids(fresh.id).sort()).toEqual([all, one].sort());
    expect(ids(old.id).sort()).toEqual([all, played, tut].sort());
    expect(db.noticesFor(fresh.id).find((n) => n.id === one)?.dismissOnRead).toBe(true);

    const view = db.liveNotices().find((n) => n.id === one);
    expect(view?.target).toBe('fresh');
    expect(view?.author).toBe('boss');

    expect(db.endNotice(all)).toBe(true);
    expect(db.endNotice(all)).toBe(false);
    expect(ids(fresh.id)).toEqual([one]);
    expect(db.liveNotices()).toHaveLength(3);
    db.close();
  });
});

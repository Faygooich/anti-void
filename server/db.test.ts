import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../src/model/character';
import { createEmptySubspace, createSpatialObject } from '../src/model/subspace';
import { badgeDataSchema } from '../src/model/badges';
import { emptyProfile } from '../src/model/profile';
import { MODERATOR_PERMS, STAFF_PERMS } from '../src/model/staffPerms';
import { AppDatabase, AUDIT_KEEP_MS, DELETE_AFTER_MS, DELETED_AUTHOR, IP_KEEP_MS, SESSION_TTL_MS } from './db';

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

describe('play history', () => {
  it('records stays, joins a quick reconnect, closes what a crash left and sums the week', async () => {
    const db = new AppDatabase(':memory:');
    const user = (await db.createUser('player', 'secret-pass'))!;
    const t0 = Date.now() - 3600_000;
    const a = db.playStart(user.id, 's_room1', t0);
    db.playEnd(a, t0 + 10 * 60_000);
    // Back within two minutes: the same stay goes on.
    expect(db.playStart(user.id, 's_room1', t0 + 11 * 60_000)).toBe(a);
    db.playEnd(a, t0 + 20 * 60_000);
    // Much later, elsewhere, and the server dies mid-stay.
    const b = db.playStart(user.id, 's_room2', t0 + 40 * 60_000);
    db.playTouchOpen(t0 + 45 * 60_000);
    expect(db.playCloseDangling()).toBe(1);

    const history = db.playHistory(user.id);
    expect(history.map((p) => [p.subspaceId, p.startedAt, p.endedAt])).toEqual([
      ['s_room2', t0 + 40 * 60_000, t0 + 45 * 60_000],
      ['s_room1', t0, t0 + 20 * 60_000],
    ]);
    expect(history[0]!.handle).toBeNull(); // no such subspace: shown as deleted
    expect(b).not.toBe(a);

    const row = db.listUsers('player', 10, t0 + 50 * 60_000)[0]!;
    expect(row.lastPlayedAt).toBe(t0 + 45 * 60_000);
    expect(row.weekMs).toBe(25 * 60_000);
    expect(db.weekStats(t0 + 50 * 60_000)).toEqual({ newUsers: 1, activeUsers: 1 });

    expect(db.prunePlays(t0 + 31 * 24 * 3600_000)).toBe(2);
    expect(db.playHistory(user.id)).toEqual([]);
    db.close();
  });

  it('counts the time played up to now, past the history it no longer keeps', async () => {
    const db = new AppDatabase(':memory:');
    const user = (await db.createUser('player', 'secret-pass'))!;
    const now = Date.parse('2026-12-18T12:00:00Z');
    // A stay of 30 min, pruned long ago: only its day total is left.
    (db as unknown as { db: { prepare(s: string): { run(...a: unknown[]): void } } }).db
      .prepare('INSERT INTO stat_user_day(day, user_id, game_ms) VALUES (?, ?, ?)')
      .run('2026-10-01', user.id, 30 * 60_000);
    // A stay still going, begun 20 min ago, last confirmed 15 min ago.
    db.playStart(user.id, 's_room', now - 20 * 60_000);
    db.playTouchOpen(now - 15 * 60_000);
    expect(db.playedMs(user.id, now)).toBe(50 * 60_000);
    expect(db.profileStats(user.id).playedSeconds).toBeGreaterThanOrEqual(50 * 60);
    db.close();
  });
});

describe('one @name space for players and subspaces', () => {
  const room = (name: string) => ({ ...createEmptySubspace(name), id: `s_${name}` });

  it('a subspace @id cannot be a login or a reserved name, and back', async () => {
    const db = new AppDatabase(':memory:');
    const alice = (await db.createUser('alice_p', 'secret-pass'))!;
    const bob = (await db.createUser('bob_p', 'secret-pass'))!;
    expect(db.handleTaken('alice_p')).toBe(true);
    expect(db.createSubspace(bob.id, 'alice_p', room('a'))).toBeNull();
    expect(db.handleTaken('support')).toBe(true);
    expect(db.createSubspace(bob.id, 'support', room('b'))).toBeNull();

    const garden = db.createSubspace(bob.id, 'garden', room('garden'))!;
    expect(db.renameHandle(garden.id, 'alice_p')).toBe(false);
    expect(db.renameHandle(garden.id, 'garden_2')).toBe(true);

    expect(await db.createUser('garden_2', 'secret-pass')).toBeNull();
    expect(await db.createUser('admin', 'secret-pass')).toBeNull();
    expect(db.renameUser(alice.id, 'garden_2')).toBe(false);
    expect(db.renameUser(alice.id, 'bob_p')).toBe(false);
    expect(db.renameUser(alice.id, 'alice_new')).toBe(true);
    // The old login is free again, for a subspace too.
    expect(db.renameHandle(garden.id, 'alice_p')).toBe(true);
    db.close();
  });
});

describe('separateRoomsFromLogins', () => {
  it('moves a subspace off a login, retargets portals and links, tells the owner once', async () => {
    const db = new AppDatabase(':memory:');
    const raw = (db as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): unknown } } }).db;
    const fay = (await db.createUser('fay', 'secret-pass'))!;
    const home = db.createSubspace(fay.id, 'fay_home', { ...createEmptySubspace('Home'), id: 's_home' })!;
    const portal = { ...createEmptySubspace('Hall'), id: 's_hall' };
    portal.objects = [{ ...(await import('../src/model/subspace')).createBlinkieObject('door', 0, 0) }];
    (portal.objects[0]!.rules[0]!.actions[0] as { handle: string }).handle = '@Fay';
    db.createSubspace(fay.id, 'hall', portal);
    db.createSubspace(fay.id, 'fay_space', { ...createEmptySubspace('Taken'), id: 's_taken' });
    // Before the rule: a subspace with a player's login.
    raw.prepare('UPDATE subspaces SET handle = ? WHERE id = ?').run('fay', home.id);
    raw.prepare(`INSERT INTO guestbook_entries(id, book_id, author_id, username, matia_name, text, portrait, drawing, link, created_at, created_ms)
      VALUES ('g1', 's_hall', ?, 'fay', 'F', 'hi', NULL, NULL, 'fay', '2026-01-01', 0)`).run(fay.id);

    expect(db.separateRoomsFromLogins()).toEqual([{ id: 's_home', from: 'fay', to: 'fay_space_2' }]);
    expect(db.subspaceRow('s_home')!.handle).toBe('fay_space_2');
    const hall = JSON.parse((raw.prepare("SELECT data FROM subspaces WHERE id = 's_hall'") as unknown as { get(): { data: string } }).get().data);
    expect(hall.objects[0].rules[0].actions[0].handle).toBe('fay_space_2');
    expect(db.guestbookGet('s_hall', 'g1')?.link).toBe('fay_space_2');
    expect(db.separateRoomsFromLogins()).toEqual([]);
    expect(db.takeRenameNotices(fay.id)).toEqual([{ from: 'fay', to: 'fay_space_2', name: 'Home' }]);
    expect(db.takeRenameNotices(fay.id)).toEqual([]);
    db.close();
  });
});

describe('profiles', () => {
  it('read as empty until saved, and keep what was saved', async () => {
    const db = new AppDatabase(':memory:');
    const u = (await db.createUser('prof_user', 'secret-pass'))!;
    expect(db.profile(u.id)).toEqual(emptyProfile());
    db.saveProfile(u.id, { ...emptyProfile(), displayName: 'Фай', status: 'сад', about: 'раз\nдва' });
    expect(db.profile(u.id).about).toBe('раз\nдва');
    expect(db.activeMatia(u.id)).toBeNull();
    db.close();
  });
});

describe('stickers', () => {
  it('past 20 the oldest not pinned go to the archive; names follow a rename', async () => {
    const db = new AppDatabase(':memory:');
    const ann = (await db.createUser('ann_stick', 'secret-pass'))!;
    const bob = (await db.createUser('bob_stick', 'secret-pass'))!;
    const at = Date.parse('2026-09-01T00:00:00Z');
    const sticker = (n: number, pinned = false) => ({
      id: `st_${n}`,
      authorId: bob.id,
      username: 'bob_stick',
      matiaName: 'Боб',
      drawing: 'd'.repeat(64),
      caption: `#${n}`,
      style: 'cut' as const,
      place: { anchor: 'head', x: 0.5, y: 0.5, rot: 0, scale: 1 },
      pinned,
      createdAt: new Date(at + n * 1000).toISOString(),
    });
    for (let n = 0; n < 20; n++) expect(db.addSticker(ann.id, sticker(n, n === 0))).toEqual([]);
    // The first is pinned: the second oldest goes.
    expect(db.addSticker(ann.id, sticker(20))).toEqual(['st_1']);
    const hanging = db.stickers(ann.id);
    expect(hanging).toHaveLength(20);
    expect(hanging[0]).toMatchObject({ id: 'st_0', pinned: true });
    expect(hanging.some((s) => s.id === 'st_1')).toBe(false);
    expect(db.stickerLastPost(ann.id, bob.id)).toBe(at + 20_000);
    expect(db.stickerAssetIds()).toEqual(['d'.repeat(64)]);

    // The owner's changes: one moved and pinned, one back from the archive, one off; 21 hanging is refused.
    expect(db.stickerArchive(ann.id).map((s) => s.id)).toEqual(['st_1']);
    const moved = { anchor: 'about', x: 0.2, y: 0.3, rot: -10, scale: 0.8 };
    expect(
      db.applyStickerChanges(ann.id, {
        changed: [
          { id: 'st_2', place: moved, pinned: true, hanging: true },
          { id: 'st_1', place: sticker(1).place, pinned: false, hanging: true },
          { id: 'st_3', place: sticker(3).place, pinned: false, hanging: false },
        ],
        removed: ['st_4'],
      }),
    ).toBe(true);
    expect(db.sticker(ann.id, 'st_2')).toMatchObject({ place: moved, pinned: true });
    expect(db.stickerArchive(ann.id).map((s) => s.id)).toEqual(['st_3']);
    expect(db.stickers(ann.id)).toHaveLength(19);
    expect(db.applyStickerChanges(ann.id, { changed: [{ id: 'st_3', place: sticker(3).place, pinned: false, hanging: true }], removed: [] })).toBe(true);
    db.addSticker(ann.id, sticker(21));
    // st_1 went to the archive again; hanging it back would make 21 — nothing changes at all.
    expect(db.stickerArchive(ann.id).map((s) => s.id)).toEqual(['st_1']);
    const back = { id: 'st_1', place: sticker(1).place, pinned: false, hanging: true };
    expect(db.applyStickerChanges(ann.id, { changed: [back, { id: 'st_2', place: moved, pinned: false, hanging: true }], removed: [] })).toBe(false);
    expect(db.sticker(ann.id, 'st_2')?.pinned).toBe(true);
    expect(db.stickers(ann.id)).toHaveLength(20);

    db.renameUser(bob.id, 'bobby_stick');
    expect(db.sticker(ann.id, 'st_5')?.username).toBe('bobby_stick');
    db.removeSticker(ann.id, 'st_5');
    expect(db.sticker(ann.id, 'st_5')).toBeNull();
    db.close();
  });
});

describe('showcases', () => {
  it('only owners and co-editors may show a subspace; closed ones stay hidden from strangers', async () => {
    const db = new AppDatabase(':memory:');
    const raw = (db as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): unknown } } }).db;
    const ann = (await db.createUser('ann_show', 'secret-pass'))!;
    const bob = (await db.createUser('bob_show', 'secret-pass'))!;
    const eve = (await db.createUser('eve_show', 'secret-pass'))!;
    db.createSubspace(ann.id, 'ann_open', { ...createEmptySubspace('Open'), id: 's_open' });
    db.createSubspace(ann.id, 'ann_shut', { ...createEmptySubspace('Shut'), id: 's_shut' });
    raw.prepare("UPDATE subspaces SET access = 'private' WHERE id = 's_shut'").run();
    raw.prepare("INSERT INTO subspace_members(subspace_id, user_id, username, kind) VALUES ('s_shut', ?, 'bob_show', 'editor')").run(bob.id);

    expect(db.canShowcase(ann.id, 's_open')).toBe(true);
    expect(db.canShowcase(bob.id, 's_shut')).toBe(true);
    expect(db.canShowcase(bob.id, 's_open')).toBe(false);
    expect(db.showcaseRows(['s_open', 's_shut', 's_gone'], eve.id).map((r) => r.id)).toEqual(['s_open']);
    expect(db.showcaseRows(['s_open', 's_shut'], bob.id).map((r) => r.id)).toEqual(['s_open', 's_shut']);

    db.setCover('s_open', 'c'.repeat(64));
    expect(db.subspaceRow('s_open')!.cover).toBe('c'.repeat(64));
    expect(db.coverAssetIds()).toEqual(['c'.repeat(64)]);
    db.close();
  });
});

describe('leaderboards and achievements', () => {
  it('the top of a variable with the Матия each player came as; numbers only', async () => {
    const db = new AppDatabase(':memory:');
    const a = (await db.createUser('masha', 'secret-pass'))!;
    const b = (await db.createUser('petya', 'secret-pass'))!;
    const c = (await db.createUser('lisa', 'secret-pass'))!;
    db.playerVarSave('s_1', a.id, 'кофе', 12);
    db.playerVarSave('s_1', b.id, 'кофе', 30);
    db.playerVarSave('s_1', c.id, 'кофе', 'много');
    db.playerVarSave('s_2', c.id, 'кофе', 99);
    db.playerNameSeen('s_1', a.id, 'Фейга');
    expect(db.playerVarTop('s_1', 'кофе', 5, 'desc')).toEqual([
      { playerId: b.id, username: 'petya', name: 'petya', value: 30 },
      { playerId: a.id, username: 'masha', name: 'Фейга', value: 12 },
    ]);
    expect(db.playerVarTop('s_1', 'кофе', 1, 'asc').map((r) => r.value)).toEqual([12]);
    // A rename moves everyone's kept value in that room only; an old value under the new name gives way.
    db.playerVarSave('s_1', a.id, 'coffee', 1);
    db.playerVarRename('s_1', 'кофе', 'coffee');
    expect(db.playerVarsLoad('s_1', a.id)).toEqual({ coffee: 12 });
    expect(db.playerVarTop('s_1', 'coffee', 5, 'desc').map((r) => r.value)).toEqual([30, 12]);
    expect(db.playerVarsLoad('s_2', c.id)).toEqual({ кофе: 99 });
    db.close();
  });

  it('a new room opens with the guestbook on, a room saved with it off keeps it off', async () => {
    const db = new AppDatabase(':memory:');
    const owner = (await db.createUser('owner', 'secret-pass'))!;
    const fresh = db.createSubspace(owner.id, 'fresh', createEmptySubspace('Новая'))!;
    expect(db.loadSubspace(fresh.id)!.accessRecord.guestbookEnabled).toBe(true);
    const access = db.loadSubspace(fresh.id)!.accessRecord;
    db.saveAccess(fresh.id, 'Новая', { ...access, guestbookEnabled: false });
    expect(db.loadSubspace(fresh.id)!.accessRecord.guestbookEnabled).toBe(false);
    db.close();
  });

  it('an achievement is kept once, survives its room, and its badge is kept from the clean-up', async () => {
    const db = new AppDatabase(':memory:');
    const u = (await db.createUser('masha', 'secret-pass'))!;
    const owner = (await db.createUser('owner', 'secret-pass'))!;
    const room = db.createSubspace(owner.id, 'cafe', createEmptySubspace('Кафе'))!;
    const badge = 'a'.repeat(64);
    db.achievementGrant(room.id, u.id, { id: 'a_1', name: 'Выпил 10 капучино', description: 'Десять', image: badge }, { handle: 'cafe', name: 'Кафе' });
    db.achievementGrant(room.id, u.id, { id: 'a_1', name: 'Другое имя', description: '', image: null }, { handle: 'cafe', name: 'Кафе' });
    expect(db.achievementsLoad(room.id, u.id)).toEqual(['a_1']);
    expect(db.playerAchievements(u.id)).toMatchObject([{ roomId: room.id, handle: 'cafe', roomName: 'Кафе', id: 'a_1', name: 'Выпил 10 капучино', image: badge }]);
    expect(db.achievementAssetIds()).toEqual([badge]);
    db.deleteSubspace(room.id);
    expect(db.playerAchievements(u.id)).toMatchObject([{ handle: 'cafe', roomName: 'Кафе', name: 'Выпил 10 капучино' }]);
    db.close();
  });
});

describe('loadSubspace', () => {
  it('opens a stored room a rule turned past the rotation limit, repaired, instead of "room not found"', async () => {
    const db = new AppDatabase(':memory:');
    const user = await db.createUser('tester', 'secret-pass');
    const s = createEmptySubspace('4444');
    s.objects.push({ ...createSpatialObject('Вертушка', 0, 0), rotation: 0 });
    const row = db.createSubspace(user!.id, 'four4444', s)!;
    const raw = JSON.parse(JSON.stringify(s));
    raw.objects[0].rotation = 360 * 10_000 + 90;
    (db as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): unknown } } }).db.prepare('UPDATE subspaces SET data = ? WHERE id = ?').run(JSON.stringify(raw), row.id);
    const loaded = db.loadSubspace('@four4444');
    expect(loaded?.subspace.objects[0]!.rotation).toBe(90);
    db.close();
  });
});

describe('password hint', () => {
  it('is kept by name, cleared with an empty one, and never holds the password', async () => {
    const db = new AppDatabase(':memory:');
    const user = await db.createUser('hinter', 'kotik-24');
    expect(db.passwordHint('hinter')).toBeNull();
    db.setPasswordHint(user!.id, 'кот и год');
    expect(db.passwordHint('hinter')).toBe('кот и год');
    expect(db.passwordHint('nobody')).toBeNull();
    expect(await db.hintHoldsPassword(user!.id, 'мой пароль: «kotik-24»!')).toBe(true);
    expect(await db.hintHoldsPassword(user!.id, 'kotik-24')).toBe(true);
    expect(await db.hintHoldsPassword(user!.id, 'кот и год')).toBe(false);
    db.setPasswordHint(user!.id, '');
    expect(db.passwordHint('hinter')).toBeNull();
    db.close();
  });
});

describe('reports', () => {
  it('keep notes and complaints on two shelves, count what waits, file one complaint once and remember who dealt with it', async () => {
    const db = new AppDatabase(':memory:');
    const a = (await db.createUser('asker', 'secret-pass'))!;
    const b = (await db.createUser('author', 'secret-pass'))!;
    const target = { kind: 'matia' as const, userId: b.id, username: b.username, matiaId: null, matiaName: '' };

    expect(db.reportAdd(a, 'support', 'не грузится', { kind: 'support' }, 'support')).toBe(true);
    expect(db.reportAdd(a, 'matia', 'плохая картинка', target, `matia:${b.id}`)).toBe(true);
    // The same complaint while the first one waits is not filed twice; a second note is.
    expect(db.reportAdd(a, 'matia', 'ещё раз', target, `matia:${b.id}`)).toBe(false);
    expect(db.reportAdd(a, 'support', 'и ещё', { kind: 'support' }, 'support')).toBe(true);

    expect(db.reportCounts()).toEqual({ support: 2, complaints: 1 });
    expect(db.reportsSentSince(a.id, 'support', 0)).toBe(2);
    expect(db.reportsSentSince(a.id, 'complaints', 0)).toBe(1);
    expect(db.reportsSentSince(a.id, 'complaints', Date.now() + 1000)).toBe(0);
    expect(db.reportList('support', false, 10).map((r) => r.text)).toEqual(['не грузится', 'и ещё']);

    const complaint = db.reportList('complaints', false, 10)[0]!;
    expect(complaint.target).toEqual(target);
    db.reportSetDone(complaint.id, 'moder');
    expect(db.reportList('complaints', false, 10)).toHaveLength(0);
    expect(db.reportList('complaints', true, 10)[0]?.done?.by).toBe('moder');
    expect(db.reportCounts().complaints).toBe(0);
    // Once dealt with, the same thing can be complained about again.
    expect(db.reportAdd(a, 'matia', 'опять', target, `matia:${b.id}`)).toBe(true);
    db.reportSetDone(complaint.id, null);
    expect(db.reportGet(complaint.id)?.done).toBeNull();
    db.close();
  });
});

describe('staff rights and the action log', () => {
  it('gives the admin everything, a moderator the ready set until it is changed, a player nothing', async () => {
    const db = new AppDatabase(':memory:');
    const mod = (await db.createUser('helper', 'secret-pass'))!;
    expect(db.staffPerms({ id: mod.id, role: 'user' })).toEqual([]);
    expect(db.staffPerms({ id: mod.id, role: 'admin' })).toEqual([...STAFF_PERMS]);
    db.setModerator(mod.id, true);
    expect(db.staffPerms({ id: mod.id, role: 'moderator' })).toEqual([...MODERATOR_PERMS]);
    db.setStaffPerms(mod.id, ['reportsView', 'nope', 'ban']);
    expect(db.staffPerms({ id: mod.id, role: 'moderator' })).toEqual(['ban', 'reportsView']);
    // A new appointment starts from the ready set again.
    db.setModerator(mod.id, false);
    db.setModerator(mod.id, true);
    expect(db.staffPerms({ id: mod.id, role: 'moderator' })).toEqual([...MODERATOR_PERMS]);
    db.close();
  });

  it('keeps the log for two weeks and takes an undo only once', async () => {
    const db = new AppDatabase(':memory:');
    const staff = { id: 'u_1', username: 'boss' };
    const t0 = Date.now() - AUDIT_KEEP_MS - 1000;
    db.auditAdd(staff, 'kick', '@a', '1', null, t0);
    db.auditAdd(staff, 'ban', '@b', 'why', { kind: 'unban', userId: 'u_2' });
    expect(db.auditList().map((e) => e.action)).toEqual(['ban', 'kick']);
    expect(db.pruneAudit()).toBe(1);
    const [ban] = db.auditList();
    expect(ban?.undoable).toBe(true);
    expect(db.auditUndoOf(ban!.id)?.undo).toEqual({ kind: 'unban', userId: 'u_2' });
    db.auditMarkUndone(ban!.id);
    expect(db.auditUndoOf(ban!.id)).toBeNull();
    expect(db.auditList()[0]?.undoable).toBe(false);
    db.close();
  });
});

describe('sanctions and notices', () => {
  it('runs a sanction until its time, replaces one of a kind, and lets notices be read once', async () => {
    const db = new AppDatabase(':memory:');
    const u = (await db.createUser('player', 'secret-pass'))!;
    db.sanctionAdd(u.id, 'mute', 'спам', Date.now() + 60_000, 'boss');
    expect(db.sanctionActive(u.id, 'mute')?.reason).toBe('спам');
    expect(db.sanctionActive(u.id, 'guestbook')).toBeNull();
    db.sanctionAdd(u.id, 'mute', 'снова', Date.now() + 60_000, 'boss');
    expect(db.sanctionsOf(u.id)).toHaveLength(1);
    expect(db.sanctionsOf(u.id)[0]?.reason).toBe('снова');
    expect(db.sanctionActive(u.id, 'mute', Date.now() + 120_000)).toBeNull();
    db.sanctionLift(u.id, 'mute');
    expect(db.sanctionActive(u.id, 'mute')).toBeNull();

    db.noticeAdd(u.id, 'warning', 'не груби');
    const [n] = db.noticesPending(u.id);
    expect(n?.reason).toBe('не груби');
    db.noticeSeen(u.id, n!.id);
    expect(db.noticesPending(u.id)).toEqual([]);
    db.close();
  });

  it('takes a name away for a stand-in and demands a new one; a ban is appealed once', async () => {
    const db = new AppDatabase(':memory:');
    const u = (await db.createUser('rude', 'secret-pass'))!;
    const stand = db.renameToStandIn(u.id);
    expect(db.user(u.id)?.username).toBe(stand);
    db.setMustRename(u.id, true);
    expect(db.mustRename(u.id)).toBe(true);
    db.banUser(u.id, 'boss', 'why', null, false);
    expect(db.banAppealed(u.id)).toBe(false);
    db.markBanAppealed(u.id);
    expect(db.banAppealed(u.id)).toBe(true);
    db.banUser(u.id, 'boss', 'again', null, false);
    expect(db.banAppealed(u.id)).toBe(false);
    db.close();
  });
});

describe('Security #5: the admin is an account, not whoever holds its name', () => {
  it('a name in ADMINS that got free does not make its next holder an admin', async () => {
    const db = new AppDatabase(':memory:', ['boss']);
    const boss = (await db.createUser('boss', 'secret-pass'))!;
    expect(db.user(boss.id)?.role).toBe('admin');
    // The name gets free (the admin renamed the account).
    expect(db.renameUser(boss.id, 'boss_old')).toBe(true);
    const intruder = (await db.createUser('boss', 'secret-pass'))!;
    expect(intruder.role).toBe('user');
    expect(db.user(intruder.id)?.role).toBe('user');
    expect(db.listUsers('boss').find((u) => u.id === intruder.id)?.role).toBe('user');
    // Back under its name, the first account is the admin again; nobody else ever was.
    expect(db.renameUser(intruder.id, 'someone')).toBe(true);
    expect(db.renameUser(boss.id, 'boss')).toBe(true);
    expect(db.user(boss.id)?.role).toBe('admin');
    db.close();
  });

  it('an account renamed into a name in ADMINS is not an admin either', async () => {
    const db = new AppDatabase(':memory:', ['boss']);
    const boss = (await db.createUser('boss', 'secret-pass'))!;
    expect(db.user(boss.id)?.role).toBe('admin');
    const other = (await db.createUser('other', 'secret-pass'))!;
    db.renameUser(boss.id, 'boss_old');
    expect(db.renameUser(other.id, 'boss')).toBe(true);
    expect(db.user(other.id)?.role).toBe('user');
    db.close();
  });
});

describe('the staff signs in again, once', () => {
  it('admins and moderators lose their sessions the first time, players never', async () => {
    const db = new AppDatabase(':memory:', ['boss']);
    const boss = (await db.createUser('boss', 'secret-pass'))!;
    const mod = (await db.createUser('helper', 'secret-pass'))!;
    const player = (await db.createUser('player', 'secret-pass'))!;
    db.setModerator(mod.id, true);
    const tokens = { boss: db.createSession(boss.id), mod: db.createSession(mod.id), player: db.createSession(player.id) };
    expect(db.resetStaffSessionsOnce('test')).toBe(2);
    expect(db.sessionUser(tokens.boss)).toBeNull();
    expect(db.sessionUser(tokens.mod)).toBeNull();
    expect(db.sessionUser(tokens.player)?.id).toBe(player.id);
    // A second start changes nothing: the staff's new sessions stay.
    const again = db.createSession(boss.id);
    expect(db.resetStaffSessionsOnce('test')).toBe(0);
    expect(db.sessionUser(again)?.id).toBe(boss.id);
    db.close();
  });
});

describe('addresses are kept 90 days', () => {
  it('an account not signed in for IP_KEEP_MS loses its address; an old one starts counting now', async () => {
    const db = new AppDatabase(':memory:');
    const a = (await db.createUser('alpha', 'secret-pass'))!;
    const b = (await db.createUser('beta', 'secret-pass'))!;
    const raw = (db as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): unknown; get(...a: unknown[]): unknown } } }).db;
    const ipOf = (id: string) => (raw.prepare('SELECT last_ip FROM users WHERE id = ?').get(id) as { last_ip: string | null }).last_ip;
    const t0 = 1_800_000_000_000;
    db.recordIp(a.id, '203.0.113.5', t0);
    // As kept before the date was written.
    raw.prepare('UPDATE users SET last_ip = ? WHERE id = ?').run('198.51.100.9', b.id);
    expect(db.pruneIps(t0 + 1000)).toBe(0);
    expect(db.pruneIps(t0 + IP_KEEP_MS - 1000)).toBe(0);
    expect(db.pruneIps(t0 + IP_KEEP_MS + 500)).toBe(1);
    expect(ipOf(a.id)).toBeNull();
    expect(ipOf(b.id)).toBe('198.51.100.9');
    expect(db.pruneIps(t0 + IP_KEEP_MS + 2000)).toBe(1);
    expect(ipOf(b.id)).toBeNull();
    db.close();
  });
});

describe("deleting an account at its owner's wish", () => {
  const setup = async () => {
    const db = new AppDatabase(':memory:', ['boss']);
    const boss = (await db.createUser('boss', 'secret-pass'))!;
    const leaver = (await db.createUser('leaver', 'secret-pass'))!;
    const friend = (await db.createUser('friend', 'secret-pass'))!;
    return { db, boss, leaver, friend };
  };

  it('signs the account out at once, and signing in again in time keeps it', async () => {
    const { db, leaver } = await setup();
    const token = db.createSession(leaver.id);
    const at = db.requestDeletion(leaver.id, 1_000);
    expect(at).toBe(1_000 + DELETE_AFTER_MS);
    expect(db.sessionUser(token)).toBeNull();
    expect(db.user(leaver.id)?.deleteAt).toBe(at);
    expect(db.purgeDeleted(at - 1)).toEqual([]);
    expect(db.cancelDeletion(leaver.id)).toBe(true);
    expect(db.purgeDeleted(at + 1)).toEqual([]);
    expect(db.user(leaver.id)?.deleteAt).toBeNull();
    db.close();
  });

  it('after 30 days: the subspaces go to the admin and are private, what was left with others stays nameless, the name is held', async () => {
    const { db, boss, leaver, friend } = await setup();
    const world = { ...createEmptySubspace('Дом'), id: 's_leaverhome' };
    db.createSubspace(leaver.id, 'leaver_home', world);
    const stored = db.loadSubspace('leaver_home')!;
    db.saveAccess(stored.id, 'Дом', { ...stored.accessRecord, access: 'public', passwordHash: 'x', editors: [{ id: friend.id, username: 'friend' }] });
    db.guestbookAdd('home', { id: 'g_1', authorId: leaver.id, username: 'leaver', matiaName: 'Лея', text: 'я тут был', portrait: null, drawing: null, link: null, createdAt: new Date().toISOString() });
    db.saveMatia(leaver.id, { ...createDefaultCharacter('Лея'), id: 'm_1' });
    const shut: string[] = [];
    db.requestDeletion(leaver.id, Date.now() - DELETE_AFTER_MS - 1000);
    expect(db.purgeDeleted(Date.now(), (id) => shut.push(id))).toEqual(['leaver']);

    expect(db.user(leaver.id)).toBeNull();
    expect(db.listMatias(leaver.id)).toEqual([]);
    expect(shut).toEqual(['s_leaverhome']);
    const row = db.subspaceRow('s_leaverhome')!;
    expect(row.ownerId).toBe(boss.id);
    expect(row.access).toBe('private');
    expect(row.hasPassword).toBe(false);
    expect(db.loadSubspace('leaver_home')!.accessRecord.editors).toEqual([]);
    const entry = db.guestbookGet('home', 'g_1')!;
    expect(entry.text).toBe('я тут был');
    expect([entry.authorId, entry.username, entry.matiaName]).toEqual([DELETED_AUTHOR, '', '']);
    // Nobody takes the name for 90 days; after that it is free.
    expect(db.usernameTaken('leaver')).toBe(true);
    expect(await db.createUser('leaver', 'secret-pass')).toBeNull();
    db.close();
  });

  it('the admin and a banned account are never erased', async () => {
    const { db, boss, leaver } = await setup();
    db.requestDeletion(boss.id, 1_000);
    db.requestDeletion(leaver.id, 1_000);
    db.banUser(leaver.id, boss.id, 'spam', null, false);
    expect(db.purgeDeleted(1_000 + DELETE_AFTER_MS + 1)).toEqual([]);
    expect(db.user(boss.id)).not.toBeNull();
    expect(db.user(leaver.id)).not.toBeNull();
    db.close();
  });
});

describe('«how many badges» badges', () => {
  it('count the badges had, archived ones left out, and one given counts for the next in the same pass', async () => {
    const db = new AppDatabase(':memory:');
    const user = (await db.createUser('collector', 'secret-pass'))!;
    const def = (id: string, rule: object, archived = false) => db.saveBadgeDef(id, badgeDataSchema.parse({ rule }), archived);
    def('gift', { kind: 'manual' });
    def('old', { kind: 'manual' }, true);
    db.grantBadge(user.id, 'gift', 'admin', true);
    db.grantBadge(user.id, 'old', 'admin', true);
    expect(db.profileStats(user.id).badges).toBe(1);
    def('two', { kind: 'stat', stat: 'badges', min: 2 });
    def('three', { kind: 'stat', stat: 'badges', min: 3 });
    def('four', { kind: 'stat', stat: 'badges', min: 4 });
    db.syncBadges(user);
    expect(db.profileStats(user.id).badges).toBe(1);
    def('one', { kind: 'stat', stat: 'badges', min: 1 });
    db.syncBadges(user);
    const have = db.badgeViews(user.id).map((b) => b.id).sort();
    expect(have).toEqual(['four', 'gift', 'one', 'three', 'two']);
    db.close();
  });
});

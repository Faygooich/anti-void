import { describe, expect, it } from 'vitest';
import { moscowMidnight, NY2027_PHOTO, seasonAt } from '../src/model/season';
import { AppDatabase } from './db';
import { catchAtHome, catchInRoom, GiftError, GiftEvent, rollRoomGift, ROOM_CHANCE, view, type GiftProgress } from './ny2027';

const OPEN = moscowMidnight('2027-01-01') + 3600_000;
const none: GiftProgress = { home: 0, room: 0 };

const refused = (fn: () => unknown): string => {
  try {
    fn();
  } catch (err) {
    if (err instanceof GiftError) return err.code;
    throw err;
  }
  return 'ok';
};

describe('the gift event rules', () => {
  it('three gifts at home, each caught once', () => {
    let p = none;
    expect(view(p, true).homeLeft).toEqual([1, 2, 3]);
    p = catchAtHome(p, 2, true);
    expect(view(p, true)).toMatchObject({ homeLeft: [1, 3], waiting: [2], roomCaught: 0 });
    expect(refused(() => catchAtHome(p, 2, true))).toBe('already');
    expect(refused(() => catchAtHome(none, 1, false))).toBe('closed');
  });

  it('a gift caught at home turns up in a subspace with a 25% chance', () => {
    const p = catchAtHome(catchAtHome(none, 1, true), 3, true);
    expect(rollRoomGift(none, true, 0)).toBeNull();
    expect(rollRoomGift(p, true, ROOM_CHANCE)).toBeNull();
    expect(rollRoomGift(p, true, 0.99)).toBeNull();
    expect(rollRoomGift(p, false, 0)).toBeNull();
    // the roll picks among the waiting ones
    expect(rollRoomGift(p, true, 0)).toBe(1);
    expect(rollRoomGift(p, true, ROOM_CHANCE * 0.99)).toBe(3);
  });

  it('the first two caught in subspaces are empty, the third holds the badge', () => {
    let p = none;
    for (const g of [3, 1, 2] as const) p = catchAtHome(p, g, true);
    const a = catchInRoom(p, 2, true);
    expect(a.badge).toBe(false);
    expect(refused(() => catchInRoom(a.progress, 2, true))).toBe('notWaiting');
    const b = catchInRoom(a.progress, 3, true);
    expect(b.badge).toBe(false);
    const c = catchInRoom(b.progress, 1, true);
    expect(c.badge).toBe(true);
    expect(view(c.progress, true)).toMatchObject({ homeLeft: [], waiting: [], roomCaught: 3 });
    // a gift never caught at home can't be caught in a room
    expect(refused(() => catchInRoom(catchAtHome(none, 1, true), 2, true))).toBe('notWaiting');
  });
});

describe('the gift event with the database', () => {
  async function setup(now = OPEN) {
    const db = new AppDatabase(':memory:');
    const clock = { t: now };
    const user = (await db.createUser('ivan', 'secret-pass'))!;
    return { db, clock, user, ev: new GiftEvent(db, () => clock.t) };
  }

  it('gives the badge «2027» on the third gift caught in a subspace, once', async () => {
    const { db, ev, user } = await setup();
    for (const g of [1, 2, 3] as const) ev.catchAtHome(user.id, g);
    expect(ev.state(user.id).waiting).toEqual([1, 2, 3]);
    expect(ev.rollRoom(user.id, 0.1)).not.toBeNull();
    // The first puts the колпак on (model/kolpak.ts).
    expect(ev.ownsKolpak(user.id)).toBe(false);
    expect(ev.catchInRoom(user.id, 1)).toEqual({ count: 1, badge: null, kolpak: true });
    expect(ev.ownsKolpak(user.id)).toBe(true);
    // The second gift holds «Хлопушка», for good (the event's own table is wiped later, this stays).
    expect(db.earnedEmotes(user.id)).toEqual([]);
    expect(ev.catchInRoom(user.id, 2)).toEqual({ count: 2, badge: null, emote: 'popper' });
    expect(db.earnedEmotes(user.id)).toEqual(['popper']);
    expect(db.hasEventBadge(user.id, 'ny2027')).toBe(false);
    const third = ev.catchInRoom(user.id, 3);
    expect(third.count).toBe(3);
    expect(third.badge?.id).toBe('ny2027');
    expect(db.hasEventBadge(user.id, 'ny2027')).toBe(true);
    expect(ev.roomCount(user.id)).toBe(3);
    expect(ev.rollRoom(user.id, 0)).toBeNull();
  });

  it('the колпак is worn until 5.01 00:00, then comes off', async () => {
    const { ev, user, clock } = await setup();
    ev.catchAtHome(user.id, 1);
    ev.catchInRoom(user.id, 1);
    expect(ev.ownsKolpak(user.id)).toBe(true);
    clock.t = NY2027_PHOTO.to - 1;
    expect(ev.ownsKolpak(user.id)).toBe(true);
    clock.t = NY2027_PHOTO.to;
    expect(ev.ownsKolpak(user.id)).toBe(false);
  });

  it('is closed before 31.12 and from 5.01, when the progress is wiped (the badge stays)', async () => {
    const { db, ev, user, clock } = await setup(NY2027_PHOTO.from - 1);
    expect(ev.state(user.id)).toMatchObject({ open: false, homeLeft: [] });
    expect(refused(() => ev.catchAtHome(user.id, 1))).toBe('closed');
    clock.t = NY2027_PHOTO.from;
    ev.catchAtHome(user.id, 1);
    db.grantBadge(user.id, 'ny2027', 'event', true);
    clock.t = NY2027_PHOTO.to - 1;
    expect(ev.state(user.id)).toMatchObject({ open: true, waiting: [1] });
    expect(ev.rollRoom(user.id, 0)).toBe(1);
    clock.t = NY2027_PHOTO.to;
    expect(ev.rollRoom(user.id, 0)).toBeNull();
    expect(refused(() => ev.catchInRoom(user.id, 1))).toBe('closed');
    // a chase begun before the end still ends in a catch
    expect(ev.catchInRoom(user.id, 1, true).count).toBe(1);
    ev.tick();
    expect(db.ny2027Progress(user.id)).toEqual({ home: 1, room: 1 });
    clock.t = NY2027_PHOTO.to + 24 * 3600_000;
    expect(refused(() => ev.catchInRoom(user.id, 1, true))).toBe('closed');
    ev.tick();
    expect(db.ny2027Progress(user.id)).toEqual({ home: 0, room: 0 });
    expect(db.hasEventBadge(user.id, 'ny2027')).toBe(true);
  });

  it('the decorations come off together with the event (5.01 00:00)', () => {
    expect(seasonAt(NY2027_PHOTO.to - 1).stage).toBe(12);
    expect(seasonAt(NY2027_PHOTO.to)).toMatchObject({ stage: 0, event: false, photo: false });
  });
});

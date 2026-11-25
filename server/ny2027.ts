import { existsSync } from 'node:fs';
import type { BadgeView } from '../src/model/badges';
import { NY2027_PHOTO, photoOpenAt } from '../src/model/season';
import type { AppDatabase } from './db';
import { seasonNow } from './season';

/**
 * The New Year 2027 gift event, all rules on the server (the client only shows what it is told).
 * The author's flow (2026-11-19):
 *
 * - On the home screen three gifts run about at once (gift 1, 2, 3: their colours). A click on one
 *   catches it: it jumps into the «Серфинг сабспейсов» button.
 * - Each gift caught at home then waits to turn up in a subspace: on entering any subspace there is
 *   a 25% chance one of them is there, seen and caught by this player only (the room part:
 *   RoomAuthority, step 11; the ≤ 1.6 m check is there).
 * - Caught in a subspace, the first two open empty; the third holds the badge «2027».
 * - Open from 31.12 00:00 to 5.01 00:00 Moscow (NY2027_PHOTO); afterwards the progress is wiped
 *   (the badges stay).
 *
 * The progress is two bitmasks per player (event_ny2027): which gifts were caught at home and which
 * of those were caught in a subspace.
 */

export const GIFTS = [1, 2, 3] as const;
export type GiftId = (typeof GIFTS)[number];

/** The chance that a gift waiting for the player is in a subspace they enter. */
export const ROOM_CHANCE = 0.25;

/**
 * A local test server only (never on Amvera, never in production): GIFT_ROOM_CHANCE=1 makes every
 * subspace hold a waiting gift, for checking the room part.
 */
function roomChance(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number(env.GIFT_ROOM_CHANCE);
  if (!env.GIFT_ROOM_CHANCE || !Number.isFinite(v) || env.NODE_ENV === 'production' || existsSync('/data')) return ROOM_CHANCE;
  return Math.max(0, Math.min(1, v));
}
const CHANCE = roomChance();

const bit = (g: GiftId) => 1 << (g - 1);
/** The progress is wiped this long after the event's end. */
const WIPE_AFTER_MS = 24 * 3600_000;
const count = (mask: number) => GIFTS.filter((g) => mask & bit(g)).length;

export interface GiftProgress {
  /** Gifts caught on the home screen. */
  home: number;
  /** Of those, caught again in a subspace. */
  room: number;
}

/** What the client is told. */
export interface GiftStateView {
  open: boolean;
  /** Gifts still running on the home screen. */
  homeLeft: GiftId[];
  /** Gifts waiting to turn up in a subspace. */
  waiting: GiftId[];
  /** Caught in subspaces so far (0..3; at 3 the badge is given). */
  roomCaught: number;
}

export type GiftRefusal = 'closed' | 'already' | 'notWaiting';

export class GiftError extends Error {
  constructor(readonly code: GiftRefusal) {
    super(code);
  }
}

// ── pure rules (tested without a database)

export function view(p: GiftProgress, open: boolean): GiftStateView {
  return {
    open,
    homeLeft: open ? GIFTS.filter((g) => !(p.home & bit(g))) : [],
    waiting: open ? GIFTS.filter((g) => p.home & bit(g) && !(p.room & bit(g))) : [],
    roomCaught: count(p.room),
  };
}

export function catchAtHome(p: GiftProgress, gift: GiftId, open: boolean): GiftProgress {
  if (!open) throw new GiftError('closed');
  if (p.home & bit(gift)) throw new GiftError('already');
  return { ...p, home: p.home | bit(gift) };
}

/**
 * Entering a subspace: the gift that turns up there for this player, or null. `rand` is 0..1; one of
 * the waiting gifts is picked by the same roll.
 */
export function rollRoomGift(p: GiftProgress, open: boolean, rand: number, chance: number = ROOM_CHANCE): GiftId | null {
  const waiting = view(p, open).waiting;
  if (!waiting.length || rand >= chance) return null;
  return waiting[Math.min(waiting.length - 1, Math.floor((rand / chance) * waiting.length))]!;
}

/**
 * Caught in a subspace: the new progress and whether this was the third (the one with the badge).
 * `chased`: the chase began while the event was open (the author: a gift whose chase has begun
 * doesn't go away at the event's end), so it may be caught a little after it.
 */
export function catchInRoom(p: GiftProgress, gift: GiftId, open: boolean, chased = false): { progress: GiftProgress; badge: boolean } {
  if (!open && !chased) throw new GiftError('closed');
  if (!(p.home & bit(gift)) || p.room & bit(gift)) throw new GiftError('notWaiting');
  const progress = { ...p, room: p.room | bit(gift) };
  return { progress, badge: count(progress.room) === GIFTS.length };
}

/** The gift (its colours: pink box, green ribbon, like the popper) that holds the emote «Хлопушка». */
export const POPPER_GIFT: GiftId = 2;
/** The gift that puts the колпак on (model/kolpak.ts). */
export const KOLPAK_GIFT: GiftId = 1;

export const isGiftId = (v: unknown): v is GiftId => v === 1 || v === 2 || v === 3;

// ── with the database

export class GiftEvent {
  constructor(
    private readonly db: AppDatabase,
    private readonly now: () => number = seasonNow,
  ) {}

  open(): boolean {
    return photoOpenAt(this.now());
  }

  /**
   * After the event the progress is wiped (the author's choice); run every minute and at start. A day
   * later than the end, so a chase begun before it can still end in a catch.
   */
  tick(): void {
    if (this.now() >= NY2027_PHOTO.to + WIPE_AFTER_MS && this.db.ny2027Clear() > 0) console.log('[ny2027] the gift event is over: progress wiped');
  }

  state(userId: string): GiftStateView {
    this.tick();
    return view(this.db.ny2027Progress(userId), this.open());
  }

  catchAtHome(userId: string, gift: GiftId): GiftStateView {
    const p = catchAtHome(this.db.ny2027Progress(userId), gift, this.open());
    this.db.setNy2027Progress(userId, p, this.now());
    return view(p, true);
  }

  /**
   * Whether the account wears the New Year колпак (model/kolpak.ts): it caught the first gift in a
   * subspace, and the gifts' window is still open (it comes off at 5.01 00:00).
   */
  ownsKolpak(userId: string): boolean {
    return this.open() && (this.db.ny2027Progress(userId).room & bit(KOLPAK_GIFT)) !== 0;
  }

  /** Entering a subspace (RoomAuthority asks): the gift there for this player, or null. */
  rollRoom(userId: string, rand = Math.random()): GiftId | null {
    return rollRoomGift(this.db.ny2027Progress(userId), this.open(), rand, CHANCE);
  }

  /**
   * Caught in a subspace (RoomAuthority has checked the distance): how many are open now and the badge
   * «2027» when it was given now. `chased`: its chase began (a catch just after the event's end counts).
   */
  catchInRoom(userId: string, gift: GiftId, chased = false): { count: number; badge: BadgeView | null; emote?: string; kolpak?: true } {
    const { progress, badge } = catchInRoom(this.db.ny2027Progress(userId), gift, this.open(), chased && this.now() < NY2027_PHOTO.to + WIPE_AFTER_MS);
    this.db.setNy2027Progress(userId, progress, this.now());
    // seen = false: the scene is played by the gift's finale; if the tab is gone first, the home screen plays it
    // The second gift holds «Хлопушка», an emote for good (any temperament, key 5).
    const emote = gift === POPPER_GIFT && this.db.grantEmote(userId, 'popper', 'ny2027', this.now()) ? 'popper' : undefined;
    // The first holds the колпак (model/kolpak.ts): worn from now until 5.01, so only while that lasts.
    const kolpak = gift === KOLPAK_GIFT && this.open();
    return { count: count(progress.room), badge: badge ? this.db.ny2027Badge(userId) : null, ...(emote ? { emote } : {}), ...(kolpak ? { kolpak: true as const } : {}) };
  }

  /** How many of this player's gifts are open in subspaces so far. */
  roomCount(userId: string): number {
    return count(this.db.ny2027Progress(userId).room);
  }

  /** Local test server only: start the event over for a player. */
  reset(userId: string): void {
    this.db.setNy2027Progress(userId, { home: 0, room: 0 }, this.now());
  }
}

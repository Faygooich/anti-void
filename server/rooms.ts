import { LOWERSPACE } from '../src/config/lowerspace';
import { uploadProblem } from './assetQuota';
import { normalizeHandle } from '../src/model/handle';
import { drawnByOwner } from '../src/model/lowerspace';
import { RoomAuthority } from '../src/network/authority/RoomAuthority';
import type { Link } from '../src/network/link';
import type { Announcement } from '../src/network/protocol';
import type { RoomMember } from '../src/types/room';
import type { SubspaceData } from '../src/types/subspace';
import { debounce, type Debounced } from '../src/utils/timing';
import { hashPassword, verifyPassword, type AppDatabase, type SubspaceRow } from './db';
import type { FsAssetRepository } from './fsAssets';
import type { VisitRoom } from './cereteelVisits';
import { LowerspaceAuthority } from './lowerspace';
import { GiftError, GiftEvent } from './ny2027';

interface LiveRoom {
  authority: RoomAuthority;
  saveWorld: Debounced<[]>;
  idleTimer: ReturnType<typeof setTimeout> | null;
  /** Account id → its open play_sessions row, for everyone inside now. */
  stays: Map<string, number>;
  /**
   * The one player alone in the room and since when (for the «alone» badges). `gone`: when the room
   * went empty; the same player back within ALONE_GRACE_MS (a lost link, a reload) goes on counting.
   */
  alone: { userId: string; since: number; gone: number | null } | null;
}

/** A room changing without a pause is saved at least this often (the save waits for a pause otherwise). */
const SAVE_MAX_WAIT_MS = 15_000;

/** How long a player alone in a room can be away and still be counted as never having left. */
const ALONE_GRACE_MS = 2 * 60_000;

/** Where an account is playing right now. */
export interface LivePlace {
  id: string;
  handle: string;
  name: string;
  access: SubspaceRow['access'];
  hasPassword: boolean;
  /** Down in Lowerspace, not in a subspace. */
  lower?: boolean;
}

/**
 * Running subspaces. A room is loaded from the database when the first person enters, keeps
 * its RoomAuthority while anyone is inside (and a little longer), and writes every change back.
 * The @handle only finds the room — the room itself is always the same row, same id.
 */
export class RoomRegistry {
  private rooms = new Map<string, LiveRoom>();
  /** The one Lowerspace under every subspace (never loaded or unloaded: it holds nothing). */
  readonly lower: LowerspaceAuthority;
  /** The room-cache epoch (server/roomEpoch.ts) the rooms hand to browsers; unset: they keep no copies. */
  cacheEpoch: string | null = null;

  /** The New Year 2027 gift event's rules (its progress is in the database). */
  private readonly gifts: GiftEvent;

  constructor(
    private readonly db: AppDatabase,
    private readonly assets: FsAssetRepository,
    private readonly saveDebounceMs: number,
    private readonly idleUnloadMs: number,
    lowerWalkMs?: number,
  ) {
    this.gifts = new GiftEvent(db);
    this.lower = new LowerspaceAuthority({
      walkMs: lowerWalkMs,
      hooks: {
        staffMute: (userId) => {
          const m = this.db.sanctionActive(userId, 'mute');
          return m ? { until: m.until, reason: m.reason } : null;
        },
        entered: (userId) => this.leaveOtherRooms(userId, ''),
        finished: (userId) => void this.db.darknessBadge(userId),
        shades: (userId) => this.db.randomMatias(userId, LOWERSPACE.shades, drawnByOwner),
        onPlayersChanged: (n) => console.log(`[Lowerspace] ${n} online`),
        log: (m) => console.log(`[Lowerspace] ${m}`),
      },
    });
  }

  get size(): number {
    return this.rooms.size;
  }

  /** How many people the room lists show inside (an invisible admin isn't counted). */
  online(id: string): number {
    return this.rooms.get(id)?.authority.visibleCount ?? 0;
  }

  /** A subspace that is running now, by id or @handle; never loads one. */
  live(idOrHandle: string): RoomAuthority | null {
    const key = idOrHandle.replace(/^@+/, '');
    for (const r of this.rooms.values()) {
      if (r.authority.info.id === key || r.authority.info.handle === key.toLowerCase()) return r.authority;
    }
    return null;
  }

  /** Finds (and if needed loads) a subspace by id or @handle. */
  open(idOrHandle: string): RoomAuthority | null {
    const running = this.live(idOrHandle);
    if (running) return running;
    const key = idOrHandle.replace(/^@+/, '');
    if (!/^s_[a-z0-9_-]{4,40}$/i.test(key) && !normalizeHandle(key)) return null;
    const stored = this.db.loadSubspace(key);
    if (!stored) return null;
    const id = stored.id;
    // Saving reads the authority lazily: it runs only after the room exists.
    // A room that never stands still (a box pushed on and on, a crowd of rules) is still saved this often.
    const saveWorld = debounce(() => this.db.saveWorld(id, authority.state.subspace, authority.state.version), this.saveDebounceMs, SAVE_MAX_WAIT_MS);
    const authority = new RoomAuthority({
      room: { id, handle: stored.handle, name: stored.name },
      subspace: { ...stored.subspace, id },
      version: stored.version,
      assets: this.assets,
      access: stored.accessRecord,
      ...(this.cacheEpoch ? { cacheEpoch: this.cacheEpoch } : {}),
      hooks: {
        verifyPassword,
        hashPassword,
        resolveMembers: async (names) => this.db.usersByName(names),
        staffMute: (userId) => {
          const m = this.db.sanctionActive(userId, 'mute');
          return m ? { until: m.until, reason: m.reason } : null;
        },
        restricted: (userId, kind) => !!this.db.sanctionActive(userId, kind),
        uploadProblem: async (userId, mime, size) => {
          const user = this.db.user(userId);
          return user ? uploadProblem(this.db, this.assets, user, mime, size) : null;
        },
        claimHandle: async (handle) => !this.db.handleTaken(handle, id) && this.db.renameHandle(id, handle),
        onAccessChanged: (access, room) => this.db.saveAccess(id, room.name, access),
        onMemberSeen: (m) => this.db.recordVisit(id, m.id),
        onWorldChanged: () => saveWorld(),
        onPlayersChanged: (n) => {
          console.log(`[@${authority.info.handle}] ${n} online`);
          this.syncStays(id);
          this.scheduleUnload(id, n);
        },
        log: (m) => console.log(`[@${authority.info.handle}] ${m}`),
        announceAll: (a) => this.announceAll(a),
        findPlayer: (username) => {
          for (const live of this.rooms.values()) {
            const found = live.authority.locate(username);
            if (found) return found;
          }
          return null;
        },
        summon: (target, dest, by) => {
          this.rooms.get(dest.roomId)?.authority.grantPass(target.id);
          this.rooms.get(target.roomId)?.authority.summonPlayer(target.id, { handle: dest.handle, arrival: dest.arrival }, by);
        },
        playerVars: {
          load: async (userId) => this.db.playerVarsLoad(id, userId),
          save: (userId, name, value) => this.db.playerVarSave(id, userId, name, value),
          reset: (name) => this.db.playerVarReset(id, name),
          rename: (from, to) => this.db.playerVarRename(id, from, to),
          top: async (name, limit, order) => this.db.playerVarTop(id, name, limit, order),
          seen: (userId, matiaName) => this.db.playerNameSeen(id, userId, matiaName),
        },
        // A click on the visiting Церетэл hands out his badge.
        cereteelCatch: (userId) => this.db.catchCereteel(userId),
        // Out in the void far enough: down to Lowerspace.
        lowerPass: (userId) => this.lower.grantPass(userId, id),
        earnedEmotes: (userId) => this.db.earnedEmotes(userId),
        // The New Year колпак: on whom caught the first gift, until 5.01.
        ownsKolpak: (userId) => this.gifts.ownsKolpak(userId),
        // The New Year 2027 gifts waiting in subspaces.
        gifts: {
          roll: (userId) => this.gifts.rollRoom(userId),
          catch: (userId, gift, chased) => {
            try {
              return this.gifts.catchInRoom(userId, gift, chased);
            } catch (err) {
              if (err instanceof GiftError) return null;
              throw err;
            }
          },
          count: (userId) => this.gifts.roomCount(userId),
        },
        achievements: {
          load: async (userId) => this.db.achievementsLoad(id, userId),
          grant: (userId, achievement) => this.db.achievementGrant(id, userId, achievement, { handle: authority.info.handle, name: authority.state.subspace.name }),
        },
        guestbook: {
          list: async (limit) => this.db.guestbookList(id, limit),
          get: async (entryId) => this.db.guestbookGet(id, entryId),
          add: async (entry) => this.db.guestbookAdd(id, entry),
          remove: async (entryId) => this.db.guestbookRemove(id, entryId),
          lastPostAt: async (authorId) => this.db.guestbookLastPost(id, authorId),
        },
      },
    });
    this.rooms.set(id, { authority, saveWorld, idleTimer: null, stays: new Map(), alone: null });
    this.scheduleUnload(id, 0);
    return authority;
  }

  /** Hands a connection to its room. The account was verified by the caller. */
  join(idOrHandle: string, link: Link, member: RoomMember): boolean {
    const authority = this.open(idOrHandle);
    if (!authority) return false;
    authority.addPeer(link, member);
    return true;
  }

  /** Hands a connection to Lowerspace, only with a pass from the room the account has just left. */
  joinLower(link: Link, member: RoomMember): boolean {
    if (!this.lower.hasPass(member.id)) return false;
    this.lower.addPeer(link, member);
    return true;
  }

  /** Opens a stay for everyone who came in and closes it for everyone who left. */
  private syncStays(id: string): void {
    const live = this.rooms.get(id);
    if (!live) return;
    this.trackAlone(live);
    const inside = new Set(live.authority.playerIds());
    for (const [userId, stay] of live.stays) {
      if (inside.has(userId)) continue;
      this.db.playEnd(stay);
      live.stays.delete(userId);
    }
    for (const userId of inside) {
      if (live.stays.has(userId)) continue;
      live.stays.set(userId, this.db.playStart(userId, id));
      this.leaveOtherRooms(userId, id);
    }
  }

  /** Who is alone in the room now: starts, keeps or ends its count (an invisible admin is not counted). */
  private trackAlone(live: LiveRoom, nowMs = Date.now()): void {
    const seen = live.authority.visiblePlayerIds();
    const a = live.alone;
    if (seen.length === 1) {
      const [userId] = seen as [string];
      const goesOn = a && a.userId === userId && (a.gone === null || nowMs - a.gone <= ALONE_GRACE_MS);
      live.alone = goesOn ? { ...a, gone: null } : { userId, since: nowMs, gone: null };
    } else if (seen.length === 0 && a) {
      if (a.gone === null) a.gone = nowMs;
      else if (nowMs - a.gone > ALONE_GRACE_MS) live.alone = null;
    } else live.alone = null;
  }

  /** Every minute: the «alone» badges for whoever has been alone in a subspace long enough (the tab is told to show them). */
  checkAlone(nowMs = Date.now()): void {
    for (const live of this.rooms.values()) this.trackAlone(live, nowMs);
    const counting = [...this.rooms.values()].flatMap((live) => (live.alone && live.alone.gone === null ? [live.alone] : []));
    if (!counting.length) return;
    const defs = this.db.badgeDefs();
    const least = this.db.aloneBadgeHours(defs);
    if (least === null) return;
    for (const a of counting) {
      const hours = (nowMs - a.since) / 3_600_000;
      if (hours >= least && this.db.aloneBadges(a.userId, hours, defs)) this.notifyUser(a.userId);
    }
  }

  /**
   * One account is in one subspace on the whole server. A Blinkie connects the next room before
   * the old link closes, and a lost close frame would keep the account counted there until the
   * silence sweep: so entering a room shows it out of every other one at once (another tab too).
   */
  private leaveOtherRooms(userId: string, id: string): void {
    for (const [otherId, other] of this.rooms) {
      if (otherId !== id && other.authority.hasPlayer(userId)) other.authority.kick(userId, 'elsewhere');
    }
    if (id && this.lower.hasPlayer(userId)) this.lower.kick(userId, 'elsewhere');
  }

  private endStays(live: LiveRoom): void {
    for (const stay of live.stays.values()) this.db.playEnd(stay);
    live.stays.clear();
  }

  /** The subspace each account is inside right now (one at most: see leaveOtherRooms). */
  whereIsEveryone(): Map<string, LivePlace[]> {
    const out = new Map<string, LivePlace[]>();
    for (const live of this.rooms.values()) {
      const a = live.authority;
      const place: LivePlace = { id: a.info.id, handle: a.info.handle, name: a.info.name, access: a.accessRecord.access, hasPassword: !!a.accessRecord.passwordHash };
      for (const userId of live.stays.keys()) out.set(userId, [...(out.get(userId) ?? []), place]);
    }
    const down: LivePlace = { id: '', handle: '', name: 'Lowerspace', access: 'public', hasPassword: false, lower: true };
    for (const userId of this.lower.playerIds()) out.set(userId, [...(out.get(userId) ?? []), down]);
    return out;
  }

  /** Whether a running subspace heard this account say exactly this lately (a complaint's quote is real). */
  chatSaid(authorId: string, text: string): boolean {
    for (const live of this.rooms.values()) if (live.authority.saidLately(authorId, text)) return true;
    return false;
  }

  /** Tells the account's open tabs that a message from the staff waits for them. */
  notifyUser(userId: string): void {
    for (const live of this.rooms.values()) live.authority.notifyPlayer(userId);
    this.lower.notifyPlayer(userId);
  }

  /** An admin's announcement in every running subspace and in the Lowerspace (the console's sayall, a room's /sayall, a deploy's warning). */
  announceAll(announcement: Announcement): void {
    for (const live of this.rooms.values()) live.authority.announce(announcement);
    this.lower.announce(announcement);
  }

  /** Staff sent an account out of every subspace it is in; returns how many. */
  kickEverywhere(userId: string): number {
    let n = 0;
    for (const live of this.rooms.values()) {
      if (!live.authority.hasPlayer(userId)) continue;
      live.authority.kick(userId, 'staff');
      n++;
    }
    if (this.lower.hasPlayer(userId)) {
      this.lower.kick(userId, 'staff');
      n++;
    }
    return n;
  }

  /** Account ids inside a subspace right now. */
  playerIdsIn(id: string): string[] {
    return [...(this.rooms.get(id)?.stays.keys() ?? [])];
  }

  /** Running subspaces as Церетэл's half-hourly roll sees them (an invisible admin isn't someone inside). */
  visitRooms(): VisitRoom[] {
    return [...this.rooms.values()].map(({ authority }) => ({
      objects: authority.state.subspace.objects.length,
      players: authority.visibleCount,
      value: () => this.db.subspaceRow(authority.info.id)?.drawings ?? 0,
      visit: () => authority.cereteelVisit(),
    }));
  }

  /** Subspaces loaded right now. */
  get liveRooms(): number {
    return this.rooms.size;
  }

  /** Accounts inside any subspace right now. */
  get playersOnline(): number {
    return new Set([...[...this.rooms.values()].flatMap((r) => [...r.stays.keys()]), ...this.lower.playerIds()]).size;
  }

  private scheduleUnload(id: string, players: number): void {
    const live = this.rooms.get(id);
    if (!live) return;
    if (live.idleTimer) clearTimeout(live.idleTimer);
    live.idleTimer = null;
    if (players > 0) return;
    live.idleTimer = setTimeout(() => this.unload(id), this.idleUnloadMs);
  }

  private unload(id: string): void {
    const live = this.rooms.get(id);
    if (!live || live.authority.playerCount > 0) return;
    live.authority.suspend();
    live.saveWorld.flush();
    this.endStays(live);
    live.authority.close();
    this.rooms.delete(id);
  }

  /** Is the owner inside right now (for "open only while I'm home" subspaces)? */
  ownerOnline(id: string): boolean {
    const live = this.rooms.get(id);
    return !!live && live.authority.hasPlayer(live.authority.accessRecord.ownerId);
  }

  /** An account was banned server-wide: it leaves every room, and its own rooms close. */
  accountBanned(userId: string): void {
    this.lower.kick(userId, 'account');
    for (const [id, live] of [...this.rooms]) {
      live.authority.kick(userId, 'account');
      if (live.authority.accessRecord.ownerId === userId) {
        for (const p of live.authority.playerIds()) live.authority.kick(p, 'access');
        this.remove(id);
      }
    }
  }

  /** Deleting a subspace: everyone inside is shown out, nothing is saved afterwards. */
  remove(id: string): void {
    const live = this.rooms.get(id);
    if (!live) return;
    live.saveWorld.cancel();
    if (live.idleTimer) clearTimeout(live.idleTimer);
    this.endStays(live);
    live.authority.close();
    this.rooms.delete(id);
  }

  /** The running copy of every loaded subspace — newer than the database until the debounced save. */
  liveSubspaces(): Readonly<SubspaceData>[] {
    return [...this.rooms.values()].map((r) => r.authority.state.subspace);
  }

  flushAll(): void {
    // Shutting down (a deploy, a restart): what the rules wait for is kept, and goes on after.
    for (const live of this.rooms.values()) {
      live.authority.suspend();
      live.saveWorld.flush();
    }
  }

  /** Shutting down: every stay ends now. */
  endAllStays(): void {
    for (const live of this.rooms.values()) this.endStays(live);
  }
}

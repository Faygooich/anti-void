import { normalizeHandle } from '../src/model/handle';
import { RoomAuthority } from '../src/network/authority/RoomAuthority';
import type { Link } from '../src/network/link';
import type { RoomMember } from '../src/types/room';
import type { SubspaceData } from '../src/types/subspace';
import { debounce, type Debounced } from '../src/utils/timing';
import { hashPassword, verifyPassword, type AppDatabase } from './db';
import type { FsAssetRepository } from './fsAssets';

interface LiveRoom {
  authority: RoomAuthority;
  saveWorld: Debounced<[]>;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * Running subspaces. A room is loaded from the database when the first person enters, keeps
 * its RoomAuthority while anyone is inside (and a little longer), and writes every change back.
 * The @handle only finds the room — the room itself is always the same row, same id.
 */
export class RoomRegistry {
  private rooms = new Map<string, LiveRoom>();

  constructor(
    private readonly db: AppDatabase,
    private readonly assets: FsAssetRepository,
    private readonly saveDebounceMs: number,
    private readonly idleUnloadMs: number,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  online(id: string): number {
    return this.rooms.get(id)?.authority.playerCount ?? 0;
  }

  /** Finds (and if needed loads) a subspace by id or @handle. */
  open(idOrHandle: string): RoomAuthority | null {
    const key = idOrHandle.replace(/^@+/, '');
    for (const r of this.rooms.values()) {
      if (r.authority.info.id === key || r.authority.info.handle === key.toLowerCase()) return r.authority;
    }
    if (!/^s_[a-z0-9_-]{4,40}$/i.test(key) && !normalizeHandle(key)) return null;
    const stored = this.db.loadSubspace(key);
    if (!stored) return null;
    const id = stored.id;
    // Saving reads the authority lazily: it runs only after the room exists.
    const saveWorld = debounce(() => this.db.saveWorld(id, authority.state.subspace, authority.state.version), this.saveDebounceMs);
    const authority = new RoomAuthority({
      room: { id, handle: stored.handle, name: stored.name },
      subspace: { ...stored.subspace, id },
      version: stored.version,
      assets: this.assets,
      access: stored.accessRecord,
      hooks: {
        verifyPassword,
        hashPassword,
        resolveMembers: async (names) => this.db.usersByName(names),
        claimHandle: async (handle) => !this.db.handleTaken(handle, id) && this.db.renameHandle(id, handle),
        onAccessChanged: (access, room) => this.db.saveAccess(id, room.name, access),
        onMemberSeen: (m) => this.db.recordVisit(id, m.id),
        onWorldChanged: () => saveWorld(),
        onPlayersChanged: (n) => {
          console.log(`[@${authority.info.handle}] ${n} online`);
          this.scheduleUnload(id, n);
        },
        log: (m) => console.log(`[@${authority.info.handle}] ${m}`),
        guestbook: {
          list: async (limit) => this.db.guestbookList(id, limit),
          get: async (entryId) => this.db.guestbookGet(id, entryId),
          add: async (entry) => this.db.guestbookAdd(id, entry),
          remove: async (entryId) => this.db.guestbookRemove(id, entryId),
          lastPostAt: async (authorId) => this.db.guestbookLastPost(id, authorId),
        },
      },
    });
    this.rooms.set(id, { authority, saveWorld, idleTimer: null });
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
    live.saveWorld.flush();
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
    live.authority.close();
    this.rooms.delete(id);
  }

  /** The running copy of every loaded subspace — newer than the database until the debounced save. */
  liveSubspaces(): Readonly<SubspaceData>[] {
    return [...this.rooms.values()].map((r) => r.authority.state.subspace);
  }

  flushAll(): void {
    for (const live of this.rooms.values()) live.saveWorld.flush();
  }
}

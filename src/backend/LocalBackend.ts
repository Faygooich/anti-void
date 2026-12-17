import { STORAGE } from '../config/storage';
import { normalizeHandle } from '../model/handle';
import { drawingAuthors, sortSubspaces, type SubspaceSort } from '../model/ranking';
import { roomScheme, type RoomSchemeAnswer } from '../model/roomScheme';
import { animationProfileSchema, characterSchema, subspaceSchema } from '../model/schemas';
import { defaultAccess, normalizeAccess, type AccessRecord } from '../network/authority/access';
import { RoomAuthority } from '../network/authority/RoomAuthority';
import { createLoopbackPair, type Link } from '../network/link';
import { joinOverLink, RoomJoinError, type NetworkSession } from '../network/RoomManager';
import { createManualInvite } from '../network/signaling/ManualSignaling';
import { JoinError, type HostHandle, type SignalingProvider } from '../network/signaling/SignalingProvider';
import type { AssetStore } from '../storage/AssetStore';
import type { Kv } from '../storage/db';
import type { AnimationProfile, CharacterData } from '../types/character';
import { TEMPER_LIBRARY_MAX } from '../config/character';
import type { GuestbookEntry, RoomMember } from '../types/room';
import type { VarValue } from '../types/interaction';
import type { SubspaceData } from '../types/subspace';
import { sha256Hex } from '../utils/hash';
import { newId } from '../utils/random';
import { debounce, nowIso } from '../utils/timing';
import { BackendError, type Account, type Backend, type SubspaceLists, type SubspaceSummary } from './types';

/** A subspace this browser owns (GitHub Pages build). */
interface LocalSubspaceRecord {
  subspace: SubspaceData;
  handle: string;
  version: number;
  access: AccessRecord;
  /** People who have been inside — the owner picks editors / whitelist from them. */
  visitors: RoomMember[];
  /** Everyone who has ever been inside (the visit count; `visitors` keeps only the latest). Absent in older rows. */
  seenIds?: string[];
  /** Newest first. Absent in rows saved before guestbooks existed. */
  guestbook?: GuestbookEntry[];
  /** Players' remembered variables, by player id. Absent in older rows. */
  playerVars?: Record<string, Record<string, VarValue>>;
  /** The Матия each player last came in as (a leaderboard shows it). Absent in older rows. */
  playerNames?: Record<string, string>;
  /** The achievements each player earned here, by player id. Absent in older rows. */
  achievements?: Record<string, string[]>;
  savedAt: string;
}

const META_ACTIVE = 'activeMatia';
const META_TEMPERS = 'tempers';

async function hashLocalPassword(password: string): Promise<string> {
  const salt = newId();
  return `${salt}$${await sha256Hex(new TextEncoder().encode(salt + password))}`;
}

async function checkLocalPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split('$');
  return !!salt && !!hash && (await sha256Hex(new TextEncoder().encode(salt + password))) === hash;
}

/** The id others see for this browser: a hash of its secret, exactly as a room authority derives it. */
export async function localAccountId(secret: string): Promise<string> {
  return `p_${(await sha256Hex(new TextEncoder().encode(secret))).slice(0, 24)}`;
}

/**
 * GitHub Pages build: no server at all. Матии and subspaces are kept in this browser; your
 * subspace runs in your tab and announces itself at the signaling broker under its @id, which is
 * stable — the same @id reaches the same subspace every time you host it. Guests connect
 * directly over WebRTC.
 */
export class LocalBackend implements Backend {
  readonly kind = 'local';

  constructor(
    readonly account: Account,
    private readonly secret: string,
    private readonly kv: Kv,
    private readonly assets: AssetStore,
    private readonly signaling: SignalingProvider,
  ) {}

  // ── Матии ───────────────────────────────────────────────────
  async listMatias(): Promise<CharacterData[]> {
    const out: CharacterData[] = [];
    for (const key of await this.kv.keys('matias')) {
      const parsed = characterSchema.safeParse(await this.kv.get('matias', key));
      if (parsed.success) out.push(parsed.data);
    }
    return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  async saveMatia(character: CharacterData): Promise<void> {
    await this.kv.put('matias', character.id, character);
  }

  async deleteMatia(id: string): Promise<void> {
    await this.kv.delete('matias', id);
    if ((await this.activeMatiaId()) === id) await this.setActiveMatia(null);
  }

  // ── own temperaments: one list in `meta` (a new store would need a database upgrade) ──
  async listTempers(): Promise<AnimationProfile[]> {
    const raw = (await this.kv.get<unknown[]>('meta', META_TEMPERS)) ?? [];
    return raw.flatMap((r) => {
      const p = animationProfileSchema.safeParse(r);
      return p.success ? [p.data] : [];
    });
  }

  async saveTemper(temper: AnimationProfile): Promise<void> {
    const list = await this.listTempers();
    const rest = list.filter((t) => t.id !== temper.id);
    if (rest.length === list.length && list.length >= TEMPER_LIBRARY_MAX) throw new Error('tooManyTempers');
    await this.kv.put('meta', META_TEMPERS, [temper, ...rest]);
  }

  async deleteTemper(id: string): Promise<void> {
    await this.kv.put('meta', META_TEMPERS, (await this.listTempers()).filter((t) => t.id !== id));
  }

  async activeMatiaId(): Promise<string | null> {
    return (await this.kv.get<string | null>('meta', META_ACTIVE)) ?? null;
  }

  async setActiveMatia(id: string | null): Promise<void> {
    await this.kv.put('meta', META_ACTIVE, id);
  }

  // ── subspaces ───────────────────────────────────────────────
  private async records(): Promise<LocalSubspaceRecord[]> {
    const out: LocalSubspaceRecord[] = [];
    for (const key of await this.kv.keys('subspaces')) {
      const rec = await this.kv.get<LocalSubspaceRecord>('subspaces', key);
      // Rows from the previous build (no @handle) are simply not part of the new list.
      if (!rec?.handle || !rec.access) continue;
      const parsed = subspaceSchema.safeParse(rec.subspace);
      if (parsed.success) out.push({ ...rec, access: normalizeAccess(rec.access), subspace: parsed.data });
    }
    return out;
  }

  private async record(target: string): Promise<LocalSubspaceRecord | null> {
    const handle = normalizeHandle(target);
    return (await this.records()).find((r) => r.subspace.id === target || r.handle === handle) ?? null;
  }

  private summary(r: LocalSubspaceRecord): SubspaceSummary {
    return {
      id: r.subspace.id,
      handle: r.handle,
      name: r.subspace.name,
      owner: '',
      access: r.access.access,
      hasPassword: r.access.passwordHash !== null,
      openWhenAway: true,
      ownerOnline: false,
      objectCount: r.subspace.objects.length,
      drawings: drawingAuthors(r.guestbook ?? [], this.account.id),
      visits: new Set([...(r.seenIds ?? []), ...r.visitors.map((v) => v.id)]).size,
      modifiedAt: r.subspace.modifiedAt,
      online: 0,
      role: 'owner',
    };
  }

  async listSubspaces(sort: SubspaceSort): Promise<SubspaceLists> {
    const mine = sortSubspaces((await this.records()).map((r) => this.summary(r)), sort);
    return { mine, shared: [], public: [] };
  }

  /** Local worlds are not downloaded: nothing to warn about. */
  async roomWeight(): Promise<number | null> {
    return null;
  }

  /** Only local uniqueness can be checked up front; the broker tells when the room goes live. */
  async isHandleFree(handle: string): Promise<boolean> {
    return !(await this.records()).some((r) => r.handle === handle);
  }

  async createSubspace(name: string, handle: string, data: SubspaceData | null): Promise<SubspaceSummary> {
    const h = normalizeHandle(handle);
    if (!h) throw new BackendError('badHandle');
    if (!(await this.isHandleFree(h))) throw new BackendError('handleTaken');
    const now = nowIso();
    const base = data ?? (await import('../model/subspace')).createEmptySubspace(name);
    const subspace: SubspaceData = { ...base, id: newId('s_'), name, createdAt: data?.createdAt ?? now, modifiedAt: now };
    const rec: LocalSubspaceRecord = { subspace, handle: h, version: 0, access: defaultAccess(this.account.id), visitors: [], savedAt: now };
    await this.kv.put('subspaces', subspace.id, rec);
    return this.summary(rec);
  }

  async deleteSubspace(id: string): Promise<void> {
    await this.kv.delete('subspaces', id);
  }

  async roomScheme(handle: string): Promise<RoomSchemeAnswer> {
    const rec = await this.record(handle);
    return rec ? roomScheme(rec.subspace) : null;
  }

  async subspaceData(id: string): Promise<SubspaceData> {
    const rec = await this.record(id);
    if (!rec) throw new BackendError('roomNotFound');
    return rec.subspace;
  }

  // ── rooms ───────────────────────────────────────────────────
  async enter(target: string, character: CharacterData, password: string | null): Promise<NetworkSession> {
    const own = await this.record(target);
    if (own) return this.host(own, character);
    const handle = normalizeHandle(target);
    if (!handle) throw new RoomJoinError('roomNotFound');
    let link;
    try {
      link = await this.signaling.join(handle);
    } catch (err) {
      throw new RoomJoinError(err instanceof JoinError ? err.code : 'signalingFailed');
    }
    return joinOverLink(link, this.assets, { playerId: this.secret, token: null, room: handle, password, character }, 'p2p', null);
  }

  /** Guest side of manual (copy-paste) signaling: the link is already open. */
  enterOverLink(link: Link, character: CharacterData): Promise<NetworkSession> {
    return joinOverLink(link, this.assets, { playerId: this.secret, token: null, room: 'manual', password: null, character }, 'p2p', null);
  }

  /** Runs one of your subspaces in this tab and announces it under its @id. */
  private async host(rec: LocalSubspaceRecord, character: CharacterData): Promise<NetworkSession> {
    let current = rec;
    const persist = () => void this.kv.put('subspaces', current.subspace.id, { ...current, savedAt: nowIso() });
    const saveWorld = debounce(persist, STORAGE.subspaceDebounceMs);
    const authority = new RoomAuthority({
      room: { id: rec.subspace.id, handle: rec.handle, name: rec.subspace.name },
      subspace: rec.subspace,
      version: rec.version,
      assets: this.assets,
      access: rec.access,
      hooks: {
        verifyPassword: checkLocalPassword,
        hashPassword: hashLocalPassword,
        resolveMembers: async (names) => {
          const wanted = names.map((n) => n.trim().replace(/^@+/, '').toLowerCase());
          return current.visitors.filter((v) => wanted.includes(v.id.toLowerCase()) || wanted.includes(v.username.toLowerCase()));
        },
        claimHandle: async (handle) => (await this.records()).every((r) => r.subspace.id === current.subspace.id || r.handle !== handle),
        onAccessChanged: (access, room) => {
          current = { ...current, access: structuredClone(access), handle: room.handle, subspace: { ...current.subspace, name: room.name } };
          persist();
        },
        onMemberSeen: (m) => {
          if (m.id === this.account.id) return;
          const seen = current.seenIds ?? current.visitors.map((v) => v.id);
          current = {
            ...current,
            visitors: [m, ...current.visitors.filter((v) => v.id !== m.id)].slice(0, 200),
            seenIds: seen.includes(m.id) ? seen : [...seen, m.id],
          };
          saveWorld();
        },
        onWorldChanged: (subspace, version) => {
          current = { ...current, subspace: { ...(subspace as SubspaceData), name: current.subspace.name }, version };
          saveWorld();
        },
        // Kept in this tab's storage: remembered only while the owner hosts (the editor says so).
        playerVars: {
          load: async (playerId) => ({ ...(current.playerVars?.[playerId] ?? {}) }),
          save: (playerId, name, value) => {
            const mine = { ...(current.playerVars?.[playerId] ?? {}) };
            if (value === null) delete mine[name];
            else mine[name] = value;
            current = { ...current, playerVars: { ...current.playerVars, [playerId]: mine } };
            saveWorld();
          },
          reset: (name) => {
            const all: Record<string, Record<string, VarValue>> = {};
            for (const [id, vars] of Object.entries(current.playerVars ?? {})) {
              const next = { ...vars };
              delete next[name];
              all[id] = next;
            }
            current = { ...current, playerVars: all };
            saveWorld();
          },
          rename: (from, to) => {
            const all: Record<string, Record<string, VarValue>> = {};
            for (const [id, vars] of Object.entries(current.playerVars ?? {})) {
              const { [from]: value, ...rest } = vars;
              all[id] = value === undefined ? vars : { ...rest, [to]: value };
            }
            current = { ...current, playerVars: all };
            saveWorld();
          },
          top: async (name, limit, order) => {
            const sign = order === 'asc' ? 1 : -1;
            return Object.entries(current.playerVars ?? {})
              .flatMap(([playerId, vars]) => {
                const value = vars[name];
                const member = current.visitors.find((v) => v.id === playerId);
                return typeof value === 'number' ? [{ playerId, username: member?.username ?? '', name: current.playerNames?.[playerId] ?? member?.username ?? '?', value }] : [];
              })
              .sort((a, b) => sign * (a.value - b.value))
              .slice(0, limit);
          },
          seen: (playerId, matiaName) => {
            current = { ...current, playerNames: { ...current.playerNames, [playerId]: matiaName } };
            saveWorld();
          },
        },
        // In the host tab, like the variables: the profile shows the server's only.
        achievements: {
          load: async (playerId) => [...(current.achievements?.[playerId] ?? [])],
          grant: (playerId, a) => {
            const mine = current.achievements?.[playerId] ?? [];
            if (mine.includes(a.id)) return;
            current = { ...current, achievements: { ...current.achievements, [playerId]: [...mine, a.id] } };
            saveWorld();
          },
        },
        guestbook: {
          list: async (limit) => (current.guestbook ?? []).slice(0, limit),
          get: async (id) => (current.guestbook ?? []).find((e) => e.id === id) ?? null,
          add: async (entry) => {
            current = { ...current, guestbook: [entry, ...(current.guestbook ?? [])].slice(0, 500) };
            persist();
          },
          remove: async (id) => {
            current = { ...current, guestbook: (current.guestbook ?? []).filter((e) => e.id !== id) };
            persist();
          },
          lastPostAt: async (authorId) => {
            const e = (current.guestbook ?? []).find((x) => x.authorId === authorId);
            return e ? Date.parse(e.createdAt) : null;
          },
        },
      },
    });

    const [authoritySide, clientSide] = createLoopbackPair();
    authority.addPeer(authoritySide, { id: this.account.id, username: '' });
    const session = await joinOverLink(clientSide, this.assets, { playerId: this.secret, token: null, room: rec.handle, password: null, character }, 'p2p', null);

    let hostHandle: HostHandle | null = null;
    let announced = '';
    let closed = false;
    const announce = async (handle: string) => {
      if (closed || handle === announced) return;
      announced = handle;
      hostHandle?.close();
      hostHandle = null;
      try {
        const h = await this.signaling.host(handle, (link) => authority.addPeer(link, null), (s) => session.signaling.set(s));
        if (closed || announced !== handle) h.close();
        else hostHandle = h;
      } catch {
        // Taken by someone else on the broker, or the broker is down: the room still runs, and
        // guests can be let in manually.
        if (announced === handle) session.signaling.set('offline');
      }
    };
    void announce(rec.handle);
    const offRoom = session.client.room.subscribe(() => void announce(session.client.room.get().handle));

    session.createManualInvite = async () => {
      const invite = await createManualInvite();
      return { text: invite.text, accept: async (answer) => authority.addPeer(await invite.accept(answer), null), cancel: invite.cancel };
    };
    session.onClose(() => {
      closed = true;
      offRoom();
      hostHandle?.close();
      // The tab stops hosting: the rules' pauses wait in the saved world for the next time.
      authority.suspend();
      authority.close();
      saveWorld.flush();
    });
    return session;
  }

  async logout(): Promise<void> {
    /* nothing to sign out of */
  }
}

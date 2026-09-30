import { NET, PROTOCOL_VERSION } from '../../config/net';
import { configureMusic, controlMusic, endedAgreed, voteEnded, type EndedVotes } from '../../core/music';
import { fxTarget, type Fx, type WorldOp } from '../../core/ops';
import { SharedSubspaceState } from '../../core/SharedSubspaceState';
import type { InteractionPlayer } from '../../interaction/context';
import { continueInteraction, runInteraction, type InteractionResult, type PausedChain } from '../../interaction/engine';
import { ambienceAssetIds } from '../../model/ambience';
import { characterAssetIds } from '../../model/character';
import { normalizeHandle } from '../../model/handle';
import { allowedCharacter, isAdminEmote } from '../../model/profiles';
import { LIMITS } from '../../model/schemas';
import { musicAssetIds, objectAssetIds, subspaceAssetIds, surfaceAssetIds } from '../../model/subspace';
import type { CharacterData } from '../../types/character';
import type { TriggerType } from '../../types/interaction';
import { canManage, type PlayerInfo, type PlayerRole, type PlayerState } from '../../types/player';
import type { GuestbookDraft, GuestbookEntry, KickReason, ModerationAction, MusicControl, RoomInfo, RoomMember, SettingsPatch } from '../../types/room';
import type { SubspaceData, SubspaceObject } from '../../types/subspace';
import { sha256Hex } from '../../utils/hash';
import { AssetReceiver, sendAsset, type AssetRepository } from '../assetTransfer';
import type { Link } from '../link';
import { decodeChunk, opMessage, parseClientMessage, type AdminDestination, type AdminRequest, type Announcement, type ClientMessage, type ErrorCode, type ServerMessage } from '../protocol';
import { addMember, admit, isMuted, mayStay, normalizeAccess, removeMember, roleOf, toSettings, type AccessRecord } from './access';
import { RateLimits, type RateKind } from './rateLimit';

const KICK_CLOSE_DELAY_MS = 300;
/** One guestbook entry per person per this long. */
export const GUESTBOOK_COOLDOWN_MS = 10 * 60_000;

/** Where a subspace's guestbook entries are kept (database table, or the host tab's IndexedDB). */
export interface GuestbookStore {
  /** Newest first. */
  list(limit: number): Promise<GuestbookEntry[]>;
  get(id: string): Promise<GuestbookEntry | null>;
  add(entry: GuestbookEntry): Promise<void>;
  remove(id: string): Promise<void>;
  /** When this author last wrote here (ms since epoch), or null. */
  lastPostAt(authorId: string): Promise<number | null>;
}

/** Host-specific persistence and identity services (server database, or the host tab's IndexedDB). */
/** Someone found by @username for /goto and /pull: where they are and whether they are staff. */
export interface FoundPlayer {
  roomId: string;
  handle: string;
  id: string;
  x: number;
  z: number;
  staff: boolean;
}

/** How long a /pull pass lets its player in (the trip takes a second or two). */
const PASS_MS = 30_000;

export interface AuthorityHooks {
  verifyPassword(password: string, hash: string): Promise<boolean>;
  hashPassword(password: string): Promise<string>;
  /** Turns usernames (or ids) typed by the owner into known people; unknown names are dropped. */
  resolveMembers(names: string[]): Promise<RoomMember[]>;
  /** Claims a new @handle for this room. False when someone else has it. */
  claimHandle(handle: string): Promise<boolean>;
  onAccessChanged?(access: AccessRecord, room: RoomInfo): void;
  /** Someone entered (P2P hosts remember visitors so the owner can pick them for lists). */
  onMemberSeen?(member: RoomMember): void;
  onWorldChanged?(subspace: Readonly<SubspaceData>, version: number): void;
  onPlayersChanged?(count: number): void;
  /** The admin's /sayall: hand it to every running subspace (without it, only this one hears). */
  announceAll?(announcement: Announcement): void;
  /** The admin's /goto and /pull: find a player in any running subspace (without it, only here). */
  findPlayer?(username: string): FoundPlayer | null;
  /** /pull: let them into the admin's subspace once, and send them there. */
  summon?(target: FoundPlayer, dest: AdminDestination & { roomId: string }, by: string): void;
  log?(message: string): void;
  guestbook?: GuestbookStore;
}

export interface AuthorityOptions {
  room: RoomInfo;
  subspace: SubspaceData;
  version?: number;
  assets: AssetRepository;
  access: AccessRecord;
  hooks: AuthorityHooks;
  now?: () => number;
}

interface Session {
  link: Link;
  /** Identity vouched for by the host (server account, or the host's own tab). */
  trusted: RoomMember | null;
  /** Who this is, once HELLO is accepted (with the server's staff flag). */
  member: RoomMember | null;
  /** Flood guards (chat, interactions, moves, snapshots…), see RATE_RULES. */
  limits: RateLimits;
  /** When the link opened, and when anything last came from it (authority clock). */
  openedAt: number;
  lastSeen: number;
  /** A character update held back by the flood guard, sent when it allows. */
  characterTimer: ReturnType<typeof setTimeout> | null;
  /** Set once HELLO is accepted. */
  info: PlayerInfo | null;
  character: CharacterData | null;
  state: PlayerState | null;
  strikes: number;
  /** Assets this peer was asked to upload (it owns them). */
  expectedUploads: Set<string>;
  /** Assets already streamed to this peer — never sent twice. */
  sentAssets: Set<string>;
  receiver: AssetReceiver;
  /** The round trip this peer last measured (it says so in PING), ms. */
  rtt: number | null;
  /** The admin's /hide: only staff are told this player is here at all. */
  hidden: boolean;
}

/**
 * The authoritative room: the single source of truth for objects, variables, music and who is
 * inside. It runs inside the Node server (and, in the GitHub Pages build, in the host's tab) — it
 * only talks to `Link`s, an `AssetRepository` and its hooks, never to the DOM.
 *
 * Players own their own movement; the authority relays it. World changes arrive as requests,
 * are checked against the sender's role, committed with a new version and broadcast as deltas.
 */
export class RoomAuthority {
  readonly state: SharedSubspaceState;
  private room: RoomInfo;
  private access: AccessRecord;
  private readonly sessions = new Set<Session>();
  private readonly players = new Map<string, Session>();
  /** Which peers can provide an asset the authority does not have yet. */
  private readonly assetSources = new Map<string, Set<Session>>();
  /** Peers waiting for an asset that is still being uploaded to the authority. */
  private readonly assetWaiters = new Map<string, Set<Session>>();
  private readonly requested = new Set<string>();
  private readonly cooldowns = new Map<string, number>();
  /** Rules waiting on a pause, by `ruleId:playerId`. */
  private readonly pauses = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly startTime = Date.now();
  private readonly hooks: AuthorityHooks;
  private readonly assets: AssetRepository;
  private readonly now: () => number;
  private queue: Promise<void> = Promise.resolve();
  /** Looks for silent connections while anyone is connected. */
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  /** Players the admin pulled in: they get in once, whatever the rules, until the time runs out. */
  private readonly passes = new Map<string, number>();
  /** Guests' reports that the playing track ended. */
  private endedVotes: EndedVotes | null = null;

  constructor(opts: AuthorityOptions) {
    this.room = { ...opts.room };
    this.access = normalizeAccess(structuredClone(opts.access));
    this.hooks = opts.hooks;
    this.assets = opts.assets;
    this.now = opts.now ?? Date.now;
    this.state = new SharedSubspaceState(opts.subspace, opts.version ?? 0);
  }

  get info(): RoomInfo {
    return this.room;
  }

  get accessRecord(): Readonly<AccessRecord> {
    return this.access;
  }

  get playerCount(): number {
    return this.players.size;
  }

  /** Who the room lists and counts show: an invisible admin is left out. */
  get visibleCount(): number {
    return [...this.players.values()].filter((s) => !s.hidden).length;
  }

  hasPlayer(id: string): boolean {
    return this.players.has(id);
  }

  playerIds(): string[] {
    return [...this.players.keys()];
  }

  /**
   * Adopt a new connection. `trusted` is the identity the host already verified (a server
   * account, or the host's own loopback link); without it the peer's id is derived from the
   * secret it sends in HELLO, so nobody can pose as someone else.
   */
  addPeer(link: Link, trusted: RoomMember | null = null): void {
    const session: Session = {
      link,
      trusted,
      member: null,
      limits: new RateLimits(),
      openedAt: this.now(),
      lastSeen: this.now(),
      characterTimer: null,
      info: null,
      character: null,
      state: null,
      strikes: 0,
      rtt: null,
      hidden: false,
      expectedUploads: new Set(),
      sentAssets: new Set(),
      receiver: new AssetReceiver((id) => session.expectedUploads.has(id)),
    };
    this.sessions.add(session);
    this.sweepTimer ??= setInterval(() => this.sweep(), NET.idleSweepMs);
    this.pingTimer ??= setInterval(() => this.sharePings(), NET.pingIntervalMs);
    link.onMessage = (data) => {
      session.lastSeen = this.now();
      if (typeof data === 'string') {
        if (data.length > NET.maxMessageBytes) return this.strike(session);
        const msg = parseClientMessage(data);
        if (!msg) return this.strike(session);
        this.handle(session, msg);
      } else {
        this.detach(this.handleChunk(session, data), 'asset upload');
      }
    };
    link.onClose = () => this.drop(session);
  }

  close(): void {
    for (const timer of this.pauses.values()) clearTimeout(timer);
    this.pauses.clear();
    this.stopSweep();
    for (const s of [...this.sessions]) s.link.close();
    this.sessions.clear();
    this.players.clear();
  }

  /**
   * Nothing tells us about a half-open connection (a phone that lost the network): it would stay
   * "online", hold a place and keep the room loaded. Clients PING every few seconds, so a silent
   * one is gone; so is a connection that never introduces itself.
   */
  private sweep(): void {
    const now = this.now();
    for (const s of [...this.sessions]) {
      const silent = now - s.lastSeen > NET.peerTimeoutMs;
      const nameless = !s.info && now - s.openedAt > NET.helloTimeoutMs;
      if (!silent && !nameless) continue;
      this.hooks.log?.(`dropping peer ${s.info?.id ?? '?'}: ${silent ? 'silent' : 'no HELLO'}`);
      // Leave at once: closing a dead socket may take long to be reported.
      this.drop(s);
      s.link.close();
    }
  }

  private stopSweep(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = null;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  /** Everyone's connection, for the Tab list: each peer's own last round trip. */
  private sharePings(): void {
    const pings: Record<string, number> = {};
    const open: Record<string, number> = {};
    for (const s of this.sessions) {
      if (!s.info || s.rtt === null) continue;
      const rtt = Math.round(s.rtt);
      pings[s.info.id] = rtt;
      if (!s.hidden) open[s.info.id] = rtt;
    }
    if (!Object.keys(pings).length) return;
    // An invisible admin's connection is shown to staff only, like the admin.
    const all = JSON.stringify({ type: 'PLAYERS_PING', pings } satisfies ServerMessage);
    const seen = JSON.stringify({ type: 'PLAYERS_PING', pings: open } satisfies ServerMessage);
    for (const s of this.players.values()) s.link.send(this.seesHidden(s) ? all : seen);
  }

  /** Runs an async task nobody waits for: a failure (disk, database) is logged, never thrown at the process. */
  private detach(task: Promise<unknown>, what: string): void {
    task.catch((err: unknown) => this.hooks.log?.(`${what} failed: ${String(err)}`));
  }

  /** Applies a flood guard: false when the message should be dropped (gross abuse is a strike). */
  private allow(session: Session, kind: RateKind): boolean {
    const verdict = session.limits.check(kind, this.now());
    if (verdict === 'abuse') this.strike(session);
    return verdict === 'ok';
  }

  /** Commits an op from the authority's own side. */
  commit(op: WorldOp): void {
    const v = this.state.commit(op);
    if (v === null) return;
    if (op.op === 'musicSet') this.endedVotes = null;
    this.broadcast(opMessage(op, v));
    this.hooks.onWorldChanged?.(this.state.subspace, v);
  }

  /**
   * Shows a player out: they leave the room at once, and the link closes a moment later so the
   * KICKED notice (the reason) arrives before the connection goes.
   */
  kick(playerId: string, reason: KickReason): void {
    const s = this.players.get(playerId);
    if (!s) return;
    this.send(s, { type: 'KICKED', reason });
    this.drop(s);
    setTimeout(() => s.link.close(), KICK_CLOSE_DELAY_MS);
  }

  /** Settings and moderation touch persistent state asynchronously: one at a time, in order. */
  private serial(task: () => Promise<void>): void {
    this.queue = this.queue.then(task, task).catch((err: unknown) => this.hooks.log?.(`settings failed: ${String(err)}`));
  }

  private strike(session: Session): void {
    session.strikes += 1;
    if (session.strikes > NET.maxStrikes) {
      this.hooks.log?.(`dropping peer ${session.info?.id ?? '?'}: too many invalid messages`);
      session.link.close();
    }
  }

  private send(session: Session, msg: ServerMessage): void {
    session.link.send(JSON.stringify(msg));
  }

  private broadcast(msg: ServerMessage, except?: Session): void {
    const text = JSON.stringify(msg);
    for (const s of this.players.values()) if (s !== except) s.link.send(text);
  }

  /** News about one player: while they are invisible, only staff hear it. */
  private broadcastAbout(subject: Session, msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    for (const s of this.players.values()) if (s !== subject && (!subject.hidden || this.seesHidden(s))) s.link.send(text);
  }

  /** Staff see an invisible admin (with a mark); everyone else doesn't know they are there. */
  private seesHidden(session: Session): boolean {
    return !!session.member?.staff;
  }

  private error(session: Session, code: ErrorCode): void {
    this.send(session, { type: 'ERROR', code });
  }

  private canEdit(session: Session): boolean {
    return session.info !== null && session.info.role !== 'guest';
  }

  /** A site admin, as vouched for by the server (never a P2P claim). */
  private isAdmin(session: Session): boolean {
    return session.member?.rank === 'admin';
  }

  /** Only staff may let an object out of the room or bring it back under the room's bounds. */
  private keepUnbounded(session: Session, object: SubspaceObject): SubspaceObject {
    if (session.member?.staff) return object;
    const kept = { ...object };
    if (this.state.getObject(object.id)?.unbounded) kept.unbounded = true;
    else delete kept.unbounded;
    return kept;
  }

  private manages(session: Session): boolean {
    return session.info !== null && canManage(session.info.role);
  }

  private ownerPresent(): boolean {
    return [...this.players.values()].some((s) => s.info?.role === 'owner');
  }

  private handle(session: Session, msg: ClientMessage): void {
    if (msg.type === 'HELLO') return this.detach(this.hello(session, msg), 'hello');
    if (msg.type === 'PING') {
      if (msg.rtt !== undefined) session.rtt = msg.rtt;
      return this.send(session, { type: 'PONG', t: msg.t, now: this.now() });
    }
    const info = session.info;
    if (!info) return this.strike(session);

    switch (msg.type) {
      case 'PLAYER_MOVE': {
        if (!this.allow(session, 'move')) return;
        // Admin-only emotes and sizes are for admins' Матии only.
        const s = msg.s.emote && isAdminEmote(msg.s.emote) && !this.isAdmin(session) ? { ...msg.s, emote: null } : { ...msg.s };
        if (!this.isAdmin(session)) delete s.scale;
        // Only someone who may change the room is seen building it.
        if (s.activity === 'build' && !this.canEdit(session)) delete s.activity;
        session.state = s;
        this.broadcastAbout(session, { type: 'PLAYER_MOVE', playerId: info.id, s });
        break;
      }
      case 'CHARACTER_DATA':
        session.character = allowedCharacter(msg.character, this.isAdmin(session));
        info.name = msg.character.name;
        info.characterId = msg.character.id;
        this.shareCharacter(session);
        break;
      case 'INTERACTION':
        this.interaction(session, info, msg.objectId, msg.trigger);
        break;
      case 'OBJECT_CREATE':
      case 'OBJECT_UPDATE':
      case 'OBJECT_DELETE':
      case 'OBJECT_MOVE':
      case 'ROOM_UPDATE':
        this.edit(session, msg);
        break;
      case 'ROOM_REPLACE':
        this.replace(session, msg.subspace);
        break;
      case 'MUSIC_CONFIG': {
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        const music = configureMusic(this.state.subspace.music, msg, this.now());
        this.collect(session, musicAssetIds(music));
        this.commit({ op: 'musicSet', music });
        break;
      }
      case 'SURFACES':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        this.collect(session, surfaceAssetIds(msg.surfaces));
        this.commit({ op: 'surfacesSet', surfaces: msg.surfaces });
        break;
      case 'SPAWN': {
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        // Never outside the room: nobody should come in through a wall.
        const { width, depth } = this.state.subspace.room;
        const clamp = (v: number, half: number) => Math.min(half, Math.max(-half, v));
        this.commit({ op: 'spawnSet', spawn: { x: clamp(msg.spawn.x, width / 2), y: clamp(msg.spawn.y, depth / 2) } });
        break;
      }
      case 'AMBIENCE':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        this.collect(session, ambienceAssetIds(msg.ambience));
        this.commit({ op: 'ambienceSet', ambience: msg.ambience, fade: 0 });
        break;
      case 'VAR_SET': {
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        const vars = this.state.subspace.variables;
        if (!(msg.name in vars) && Object.keys(vars).length >= LIMITS.maxVars) return;
        this.commit({ op: 'varSet', name: msg.name, value: msg.value });
        break;
      }
      case 'MUSIC':
        this.music(session, info, msg.control);
        break;
      case 'MODERATE':
        this.serial(() => this.moderate(session, msg.action, msg.target));
        break;
      case 'SETTINGS':
        this.serial(() => this.updateSettings(session, msg.patch));
        break;
      case 'CHAT':
        this.chat(session, info, msg.text);
        break;
      case 'ADMIN':
        if (!this.isAdmin(session)) return this.error(session, 'forbidden');
        this.admin(session, info, msg.cmd);
        break;
      case 'GUESTBOOK_OPEN':
        if (!this.allow(session, 'guestbookOpen')) return;
        this.detach(this.sendGuestbook(session), 'guestbook');
        break;
      case 'GUESTBOOK_POST':
        this.serial(() => this.postGuestbook(session, info, msg.entry));
        break;
      case 'GUESTBOOK_DELETE':
        this.serial(() => this.deleteGuestbook(session, info, msg.id));
        break;
      case 'ASSET_REQUEST':
        if (!this.allow(session, 'assetRequest')) return;
        for (const id of msg.ids) this.detach(this.serveAsset(session, id), 'asset download');
        break;
      case 'ASSET_MISSING':
        this.sourceGone(session, msg.id);
        break;
      case 'RESYNC':
        // Old clients ask once per missed op: the extra requests are just ignored, no strikes.
        if (!this.allow(session, 'resync')) return;
        this.sendRoomState(session);
        break;
    }
  }

  private async hello(session: Session, msg: Extract<ClientMessage, { type: 'HELLO' }>): Promise<void> {
    if (msg.proto !== PROTOCOL_VERSION) return this.error(session, 'version');
    if (session.info) return this.strike(session);
    // Untrusted peers are known by a hash of their secret: the id others see can't be replayed.
    const member: RoomMember = session.trusted ?? { id: `p_${(await sha256Hex(new TextEncoder().encode(msg.playerId))).slice(0, 24)}`, username: '' };
    if (!this.sessions.has(session)) return;
    const passed = this.takePass(member.id);
    const admission = passed ? ({ ok: true, role: roleOf(this.access, member) } as const) : await admit(this.access, member, msg.password, (p, h) => this.hooks.verifyPassword(p, h), this.ownerPresent());
    if (!this.sessions.has(session) || session.info) return;
    if (!admission.ok) {
      this.error(session, admission.code);
      return;
    }
    // The same person from another tab or device: the old one is told why it goes, so it leaves
    // instead of taking the link drop for a blip and rejoining (which would push this one out).
    if (this.players.has(member.id)) this.kick(member.id, 'elsewhere');
    if (this.players.size >= NET.maxPlayers && admission.role === 'guest') return this.error(session, 'roomFull');
    session.member = member;

    const info: PlayerInfo = { id: member.id, name: msg.character.name, username: member.username, role: admission.role, characterId: msg.character.id, ...(member.rank ? { rank: member.rank } : {}) };
    session.info = info;
    const character = allowedCharacter(msg.character, member.rank === 'admin');
    session.character = character;
    if (msg.hidden && this.isAdmin(session)) {
      session.hidden = true;
      info.hidden = true;
    }
    this.players.set(info.id, session);
    this.rememberName(info);
    // An invisible visit leaves no trace in the room's visitors either.
    if (!session.hidden) this.hooks.onMemberSeen?.({ id: info.id, username: info.username || info.name });

    this.sendRoomState(session);
    if (canManage(info.role)) this.sendSettings(session);
    if (session.hidden) this.send(session, { type: 'ADMIN_STATE', hidden: true });
    this.broadcastAbout(session, { type: 'PLAYER_JOIN', player: info, character });
    this.hooks.onPlayersChanged?.(this.players.size);
    // Editors are where the world's images come from.
    const ids = characterAssetIds(character);
    if (info.role !== 'guest') ids.push(...subspaceAssetIds(this.state.subspace));
    this.collect(session, ids);
  }

  /**
   * Relays a player's new look. Under the flood guard the latest look is held back and sent as
   * soon as the guard allows, so the room never keeps a stale one.
   */
  private shareCharacter(session: Session): void {
    if (session.characterTimer) return; // already waiting; the latest look goes out then
    const verdict = session.limits.check('character', this.now());
    if (verdict === 'abuse') this.strike(session);
    if (verdict !== 'ok') {
      const wait = session.limits.get('character').waitMs(this.now());
      session.characterTimer = setTimeout(() => {
        session.characterTimer = null;
        if (this.sessions.has(session)) this.shareCharacter(session);
      }, wait + 1);
      return;
    }
    const info = session.info;
    const character = session.character;
    if (!info || !character) return;
    this.broadcastAbout(session, { type: 'CHARACTER_DATA', playerId: info.id, character });
    this.collect(session, characterAssetIds(character));
  }

  /** Lists show the latest Матия name for people without an account name (P2P). */
  private rememberName(info: PlayerInfo): void {
    const label = info.username || info.name;
    let changed = false;
    for (const key of ['whitelist', 'editors', 'bans', 'mutes'] as const) {
      const list = this.access[key];
      if (list.some((m) => m.id === info.id && m.username !== label)) {
        this.access[key] = list.map((m) => (m.id === info.id ? { ...m, username: label } : m));
        changed = true;
      }
    }
    if (changed) this.persistAccess();
  }

  /** The owner swaps the whole world: everyone gets a fresh snapshot with a newer version. */
  private replace(session: Session, subspace: SubspaceData): void {
    if (!this.canEdit(session)) return this.error(session, 'forbidden');
    this.state.reset(subspace, this.state.version + 1);
    for (const s of this.players.values()) this.sendRoomState(s);
    this.hooks.onWorldChanged?.(this.state.subspace, this.state.version);
    this.collect(session, subspaceAssetIds(subspace));
  }

  private sendRoomState(session: Session): void {
    if (!session.info) return;
    const players = [...this.players.values()]
      .filter((s) => s !== session && s.info && s.character && (!s.hidden || this.seesHidden(session)))
      .map((s) => ({ info: s.info!, character: s.character!, state: s.state }));
    this.send(session, {
      type: 'ROOM_STATE',
      room: this.room,
      selfId: session.info.id,
      version: this.state.version,
      subspace: this.state.subspace as SubspaceData,
      players,
      role: session.info.role,
      now: this.now(),
    });
  }

  private sendSettings(session: Session): void {
    this.send(session, { type: 'SETTINGS', settings: toSettings(this.access, this.room.handle, this.room.name) });
  }

  private persistAccess(): void {
    this.hooks.onAccessChanged?.(this.access, this.room);
  }

  // ── moderation ──────────────────────────────────────────────
  private async moderate(session: Session, action: ModerationAction, target: RoomMember): Promise<void> {
    if (!this.manages(session)) return this.error(session, 'forbidden');
    const online = this.players.get(target.id);
    if (target.id === this.access.ownerId || online?.member?.staff) return this.error(session, 'invalid');
    const who: RoomMember = { id: target.id, username: online?.info?.username || online?.info?.name || target.username };
    switch (action) {
      case 'kick':
        this.kick(target.id, 'kick');
        return; // a kick is not remembered: they may come back
      case 'ban':
        this.access.bans = addMember(this.access.bans, who);
        this.access.editors = removeMember(this.access.editors, who.id);
        this.kick(target.id, 'ban');
        break;
      case 'unban':
        this.access.bans = removeMember(this.access.bans, target.id);
        break;
      case 'makeEditor':
        this.access.editors = addMember(this.access.editors, who);
        break;
      case 'removeEditor':
        this.access.editors = removeMember(this.access.editors, target.id);
        break;
      case 'mute':
        this.access.mutes = addMember(this.access.mutes, who);
        break;
      case 'unmute':
        this.access.mutes = removeMember(this.access.mutes, target.id);
        break;
    }
    this.persistAccess();
    this.refreshRoles();
    this.sendSettingsToManagers();
  }

  private async updateSettings(session: Session, patch: SettingsPatch): Promise<void> {
    if (!this.manages(session)) return this.error(session, 'forbidden');
    const result = (error: ErrorCode | null) => this.send(session, { type: 'SETTINGS_RESULT', ok: error === null, error });
    if (patch.handle !== undefined) {
      const handle = normalizeHandle(patch.handle);
      if (!handle) return result('invalid');
      if (handle !== this.room.handle) {
        if (!(await this.hooks.claimHandle(handle))) return result('handleTaken');
        this.room = { ...this.room, handle };
      }
    }
    if (patch.name !== undefined && patch.name.trim()) this.room = { ...this.room, name: patch.name.trim().slice(0, 64) };
    if (patch.access) this.access.access = patch.access;
    if (patch.password !== undefined) this.access.passwordHash = patch.password ? await this.hooks.hashPassword(patch.password) : null;
    if (patch.whitelist) this.access.whitelist = await this.hooks.resolveMembers(patch.whitelist);
    if (patch.editors) this.access.editors = (await this.hooks.resolveMembers(patch.editors)).filter((m) => m.id !== this.access.ownerId);
    if (patch.openWhenAway !== undefined) this.access.openWhenAway = patch.openWhenAway;
    if (patch.chatEnabled !== undefined) this.access.chatEnabled = patch.chatEnabled;
    if (patch.guestbookEnabled !== undefined) this.access.guestbookEnabled = patch.guestbookEnabled;
    this.persistAccess();
    this.broadcast({ type: 'ROOM_INFO', room: this.room });
    this.refreshRoles();
    this.sendSettingsToManagers();
    result(null);
  }

  private sendSettingsToManagers(): void {
    for (const s of this.players.values()) if (this.manages(s)) this.sendSettings(s);
  }

  /** After the rules change: update roles in place, and see out whoever may no longer stay. */
  private refreshRoles(): void {
    for (const s of [...this.players.values()]) {
      const info = s.info!;
      const member = s.member ?? { id: info.id, username: info.username };
      if (!mayStay(this.access, member)) {
        this.kick(info.id, 'access');
        continue;
      }
      const role: PlayerRole = roleOf(this.access, member);
      if (role === info.role) continue;
      info.role = role;
      this.send(s, { type: 'ROLE', role });
      this.broadcastAbout(s, { type: 'PLAYER_UPDATE', player: info });
      if (role !== 'guest') this.collect(s, subspaceAssetIds(this.state.subspace));
    }
  }

  // ── admin ───────────────────────────────────────────────────
  private admin(session: Session, info: PlayerInfo, cmd: AdminRequest): void {
    switch (cmd.action) {
      case 'hide': {
        if (session.hidden === cmd.on) return this.send(session, { type: 'ADMIN_STATE', hidden: cmd.on });
        // Going: everyone but staff sees the admin leave. Coming back: they see them arrive where they stand.
        const others = [...this.players.values()].filter((s) => s !== session && !this.seesHidden(s));
        if (cmd.on) for (const s of others) this.send(s, { type: 'PLAYER_LEAVE', playerId: info.id });
        session.hidden = cmd.on;
        if (cmd.on) info.hidden = true;
        else delete info.hidden;
        if (!cmd.on && session.character) {
          for (const s of others) {
            this.send(s, { type: 'PLAYER_JOIN', player: info, character: session.character });
            if (session.state) this.send(s, { type: 'PLAYER_MOVE', playerId: info.id, s: session.state });
          }
        }
        for (const s of this.players.values()) if (s !== session && this.seesHidden(s)) this.send(s, { type: 'PLAYER_UPDATE', player: info });
        this.send(session, { type: 'ADMIN_STATE', hidden: cmd.on });
        return;
      }
      case 'announce': {
        const text = cmd.text.replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxChat);
        if (!text) return;
        const t = this.now();
        const announcement: Announcement = { id: `a${t.toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, from: { name: info.name, username: info.username }, all: cmd.all };
        this.hooks.log?.(`@${info.username || info.name} announced${cmd.all ? ' everywhere' : ''}: ${text}`);
        if (cmd.all && this.hooks.announceAll) this.hooks.announceAll(announcement);
        else this.announce(announcement);
        return;
      }
      case 'goto':
      case 'pull': {
        const username = cmd.username.replace(/^@+/, '');
        const reply = (result: Extract<ServerMessage, { type: 'ADMIN_RESULT' }>['result']) => this.send(session, { type: 'ADMIN_RESULT', result });
        const found = this.hooks.findPlayer ? this.hooks.findPlayer(username) : this.locate(username);
        if (!found) return reply({ kind: 'error', error: 'notFound', username });
        if (found.id === info.id) return reply({ kind: 'error', error: 'self', username });
        if (cmd.action === 'goto') return reply({ kind: 'goto', username, handle: found.handle, arrival: { x: found.x, z: found.z } });
        // Staff decide for themselves where they are.
        if (found.staff) return reply({ kind: 'error', error: 'staff', username });
        const here = session.state?.position ?? { x: this.state.subspace.spawn.x, z: this.state.subspace.spawn.y };
        const dest = { roomId: this.room.id, handle: this.room.handle, arrival: { x: here.x, z: here.z } };
        const by = info.username || info.name;
        this.hooks.log?.(`@${by} pulls @${username} from @${found.handle}`);
        if (this.hooks.summon) this.hooks.summon(found, dest, by);
        else this.summonPlayer(found.id, dest, by);
        return reply({ kind: 'pulled', username });
      }
    }
  }

  /** Someone inside by @username (for /goto and /pull). */
  locate(username: string): FoundPlayer | null {
    const want = username.toLowerCase();
    for (const s of this.players.values()) {
      if (!s.info || s.info.username.toLowerCase() !== want) continue;
      const p = s.state?.position ?? { x: this.state.subspace.spawn.x, z: this.state.subspace.spawn.y };
      return { roomId: this.room.id, handle: this.room.handle, id: s.info.id, x: p.x, z: p.z, staff: !!s.member?.staff };
    }
    return null;
  }

  /** /pull: this player may come in once, shortly, past every rule. */
  grantPass(playerId: string): void {
    this.passes.set(playerId, this.now() + PASS_MS);
  }

  private takePass(playerId: string): boolean {
    const until = this.passes.get(playerId);
    this.passes.delete(playerId);
    return until !== undefined && until >= this.now();
  }

  /** /pull: tells the player to go (their client walks through as if by a Blinkie). */
  summonPlayer(playerId: string, dest: AdminDestination, by: string): void {
    const s = this.players.get(playerId);
    if (s) this.send(s, { type: 'SUMMONED', by, ...dest });
  }

  /** Shows an announcement to everyone inside (invisible admins included). */
  announce(announcement: Announcement): void {
    this.broadcast({ type: 'ANNOUNCE', announcement });
  }

  // ── chat ────────────────────────────────────────────────────
  private chat(session: Session, info: PlayerInfo, raw: string): void {
    if (!this.access.chatEnabled && !this.manages(session)) return this.error(session, 'chatOff');
    if (isMuted(this.access, info.id)) return this.error(session, 'muted');
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxChat);
    if (!text) return;
    const t = this.now();
    if (session.limits.check('chat', t) !== 'ok') return this.error(session, 'tooFast');
    // Not stored anywhere: whoever is in the room sees it, like a real conversation.
    this.broadcast({ type: 'CHAT', message: { id: `c${t.toString(36)}${Math.random().toString(36).slice(2, 6)}`, from: { id: info.id, name: info.name, username: info.username }, text, at: t } });
  }

  // ── guestbook ───────────────────────────────────────────────
  private async sendGuestbook(session: Session): Promise<void> {
    const store = this.hooks.guestbook;
    const entries = store && this.access.guestbookEnabled ? await store.list(LIMITS.maxGuestbookEntries) : [];
    this.send(session, { type: 'GUESTBOOK', entries, enabled: !!store && this.access.guestbookEnabled, canModerate: this.manages(session) });
  }

  private async postGuestbook(session: Session, info: PlayerInfo, draft: GuestbookDraft): Promise<void> {
    const store = this.hooks.guestbook;
    const result = (error: ErrorCode | null) => this.send(session, { type: 'GUESTBOOK_RESULT', ok: error === null, error });
    if (!store || !this.access.guestbookEnabled) return result('guestbookOff');
    const text = draft.text.trim();
    if (!text && !draft.drawing) return result('invalid');
    const last = await store.lastPostAt(info.id);
    if (last !== null && this.now() - last < GUESTBOOK_COOLDOWN_MS && !this.manages(session)) return result('tooFast');
    const link = draft.link ? normalizeHandle(draft.link) : null;
    await store.add({
      id: `g_${this.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      authorId: info.id,
      username: info.username,
      matiaName: info.name,
      text,
      portrait: draft.portrait,
      drawing: draft.drawing,
      link,
      createdAt: new Date(this.now()).toISOString(),
    });
    // The pictures come from the author, like any other asset of the room.
    this.collect(session, [draft.portrait, draft.drawing].filter((x): x is string => !!x));
    result(null);
    for (const s of this.players.values()) this.detach(this.sendGuestbook(s), 'guestbook');
  }

  private async deleteGuestbook(session: Session, info: PlayerInfo, id: string): Promise<void> {
    const store = this.hooks.guestbook;
    if (!store) return;
    const entry = await store.get(id);
    if (!entry) return;
    if (entry.authorId !== info.id && !this.manages(session)) return this.error(session, 'forbidden');
    await store.remove(id);
    for (const s of this.players.values()) this.detach(this.sendGuestbook(s), 'guestbook');
  }

  // ── world ───────────────────────────────────────────────────
  private interaction(session: Session, info: PlayerInfo, objectId: string, trigger: TriggerType): void {
    if (session.limits.check('interact', this.now()) !== 'ok') return;
    const object = this.state.getObject(objectId);
    if (!object) return;
    const player = this.interactionPlayer(session, info);
    const result = runInteraction({
      object,
      room: this.state.subspace.room,
      vars: this.state.subspace.variables,
      ambience: this.state.subspace.ambience,
      trigger,
      player,
      now: (Date.now() - this.startTime) / 1000,
      cooldowns: this.cooldowns,
      paused: new Set(this.pauses.keys()),
    });
    this.apply(result, objectId, player);
  }

  private interactionPlayer(session: Session, info: PlayerInfo): InteractionPlayer {
    const st = session.state;
    const speed = st ? Math.hypot(st.velocity.x, st.velocity.z) : 0;
    return { id: info.id, position: st?.position ?? { x: 0, y: 0, z: 0 }, moving: speed > 0.2, isOwner: canManage(info.role) };
  }

  private apply(result: InteractionResult, objectId: string, player: InteractionPlayer): void {
    for (const op of result.ops) this.commit(op);
    for (const fx of result.fx) this.routeFx(fx);
    for (const chain of result.paused) this.resumeLater(chain, objectId, player);
  }

  /** Runs the rest of a paused rule when its pause is over — unless the object is gone by then. */
  private resumeLater(chain: PausedChain, objectId: string, player: InteractionPlayer): void {
    const timer = setTimeout(() => {
      this.pauses.delete(chain.key);
      const object = this.state.getObject(objectId);
      if (!object) return;
      // A player who stayed is seen where they are now; one who left, where they last were.
      const session = this.players.get(player.id);
      const now = session?.info ? this.interactionPlayer(session, session.info) : player;
      const result = continueInteraction({ object, room: this.state.subspace.room, vars: this.state.subspace.variables, ambience: this.state.subspace.ambience, player: now }, chain);
      this.apply(result, objectId, now);
    }, chain.delay * 1000);
    this.pauses.set(chain.key, timer);
  }

  /** Personal effects go to the triggering player only; the rest is shared with the room. */
  private routeFx(fx: Fx): void {
    const msg: ServerMessage = { type: 'FX', fx };
    const playerId = fxTarget(fx);
    if (playerId !== null) {
      const target = this.players.get(playerId);
      if (target) this.send(target, msg);
    } else {
      this.broadcast(msg);
    }
  }

  private edit(session: Session, msg: Extract<ClientMessage, { type: 'OBJECT_CREATE' | 'OBJECT_UPDATE' | 'OBJECT_DELETE' | 'OBJECT_MOVE' | 'ROOM_UPDATE' }>): void {
    if (!this.canEdit(session)) return this.error(session, 'forbidden');
    let op: WorldOp;
    switch (msg.type) {
      case 'OBJECT_CREATE':
        op = { op: 'objectCreate', object: this.keepUnbounded(session, msg.object) };
        this.collect(session, objectAssetIds(msg.object));
        break;
      case 'OBJECT_UPDATE':
        op = { op: 'objectUpdate', object: this.keepUnbounded(session, msg.object) };
        this.collect(session, objectAssetIds(msg.object));
        break;
      case 'OBJECT_DELETE':
        op = { op: 'objectDelete', id: msg.id };
        break;
      case 'OBJECT_MOVE':
        op = { op: 'objectMove', id: msg.id, index: msg.index };
        break;
      case 'ROOM_UPDATE':
        op = { op: 'roomUpdate', name: msg.name, room: msg.room };
        break;
    }
    this.commit(op);
  }

  // ── music ───────────────────────────────────────────────────
  /**
   * Anyone may report the end of a track; everything else is an editor's decision. An editor's
   * report moves the music on at once, a guest's only when most of the room heard the end too.
   */
  private music(session: Session, info: PlayerInfo, control: MusicControl): void {
    const editor = this.canEdit(session);
    if (control.kind !== 'ended' && !editor) return this.error(session, 'forbidden');
    const current = this.state.subspace.music;
    const music = controlMusic(current, control, this.now());
    if (!music) return;
    if (control.kind === 'ended' && !editor) {
      this.endedVotes = voteEnded(this.endedVotes, current.playback, info.id);
      if (!endedAgreed(this.endedVotes, current.playback, this.playerIds())) return;
    }
    this.commit({ op: 'musicSet', music });
  }

  /** Someone left: the guests still here may now be the majority that heard the end. */
  private recountEnded(): void {
    const pb = this.state.subspace.music.playback;
    if (!pb.trackId || !endedAgreed(this.endedVotes, pb, this.playerIds())) return;
    const music = controlMusic(this.state.subspace.music, { kind: 'ended', trackId: pb.trackId }, this.now());
    if (music) this.commit({ op: 'musicSet', music });
  }

  // ── assets ──────────────────────────────────────────────────
  private collect(session: Session, ids: string[]): void {
    this.detach(this.collectAssets(session, ids), 'asset check');
  }

  /** Makes sure the authority ends up with every asset a peer references, asking that peer. */
  private async collectAssets(session: Session, ids: string[]): Promise<void> {
    // Register the session as a source of every asset before the first await, so a request that
    // arrives meanwhile (e.g. a player retrying a missing song as its owner joins) finds it.
    for (const id of ids) {
      let sources = this.assetSources.get(id);
      if (!sources) this.assetSources.set(id, (sources = new Set()));
      sources.add(session);
    }
    const missing: string[] = [];
    for (const id of ids) {
      if (await this.assets.has(id)) continue;
      if (this.requested.has(id)) continue;
      this.requested.add(id);
      session.expectedUploads.add(id);
      missing.push(id);
    }
    if (missing.length) this.send(session, { type: 'ASSET_REQUEST', ids: missing });
  }

  private async serveAsset(session: Session, id: string): Promise<void> {
    if (session.sentAssets.has(id)) return;
    const asset = await this.assets.get(id);
    if (asset) {
      session.sentAssets.add(id);
      await sendAsset(session.link, id, asset.mime, asset.bytes);
      return;
    }
    if (!this.sessions.has(session)) return; // left while we looked
    const sources = [...(this.assetSources.get(id) ?? [])].filter((s) => s !== session && this.sessions.has(s));
    if (!sources.length) return this.send(session, { type: 'ASSET_MISSING', id });
    let waiters = this.assetWaiters.get(id);
    if (!waiters) this.assetWaiters.set(id, (waiters = new Set()));
    waiters.add(session);
    if (!this.requested.has(id)) {
      const source = sources[0]!;
      this.requested.add(id);
      source.expectedUploads.add(id);
      this.send(source, { type: 'ASSET_REQUEST', ids: [id] });
    }
  }

  private async handleChunk(session: Session, data: ArrayBuffer): Promise<void> {
    const decoded = decodeChunk(data);
    if (!decoded) return this.strike(session);
    const result = await session.receiver.accept(decoded.header, decoded.payload);
    if (!result.done) return;
    session.expectedUploads.delete(result.id);
    this.requested.delete(result.id);
    if (!result.ok) {
      this.hooks.log?.(`asset ${result.id.slice(0, 8)} failed checksum`);
      return this.sourceGone(session, result.id);
    }
    const waiters = this.assetWaiters.get(result.id);
    this.assetWaiters.delete(result.id);
    try {
      await this.assets.put(result.id, result.mime, result.bytes);
    } catch (err) {
      // Could not keep it (disk full…): whoever waits hears it is missing rather than waiting forever.
      for (const w of waiters ?? []) if (this.sessions.has(w)) this.send(w, { type: 'ASSET_MISSING', id: result.id });
      throw err;
    }
    for (const w of waiters ?? []) if (this.sessions.has(w)) this.detach(this.serveAsset(w, result.id), 'asset download');
  }

  private sourceGone(session: Session, id: string): void {
    this.assetSources.get(id)?.delete(session);
    session.expectedUploads.delete(id);
    this.requested.delete(id);
    session.receiver.drop(id);
    const waiters = this.assetWaiters.get(id);
    if (!waiters?.size) return;
    const next = [...(this.assetSources.get(id) ?? [])].find((s) => this.sessions.has(s));
    if (next) {
      this.requested.add(id);
      next.expectedUploads.add(id);
      this.send(next, { type: 'ASSET_REQUEST', ids: [id] });
    } else {
      this.assetWaiters.delete(id);
      for (const w of waiters) this.send(w, { type: 'ASSET_MISSING', id });
    }
  }

  private drop(session: Session): void {
    if (!this.sessions.delete(session)) return;
    if (session.characterTimer) clearTimeout(session.characterTimer);
    session.characterTimer = null;
    if (!this.sessions.size) this.stopSweep();
    for (const [id, sources] of this.assetSources) {
      if (sources.delete(session) && session.expectedUploads.has(id)) this.sourceGone(session, id);
      if (!sources.size) this.assetSources.delete(id);
    }
    for (const [id, waiters] of this.assetWaiters) {
      waiters.delete(session);
      if (!waiters.size) this.assetWaiters.delete(id);
    }
    const info = session.info;
    if (info && this.players.get(info.id) === session) {
      this.players.delete(info.id);
      this.broadcastAbout(session, { type: 'PLAYER_LEAVE', playerId: info.id });
      this.hooks.onPlayersChanged?.(this.players.size);
      this.recountEnded();
    }
  }
}

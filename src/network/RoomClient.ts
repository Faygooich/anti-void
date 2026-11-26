import type { UploadRefusal } from './protocol';
import { queueAwards } from '../ui/badges/awards';
import { NET, PROTOCOL_VERSION } from '../config/net';
import type { Fx } from '../core/ops';
import { SharedSubspaceState } from '../core/SharedSubspaceState';
import { characterAssetIds } from '../model/character';
import { musicAssetIds, objectAssetIds, subspaceAssetIds, surfaceAssetIds } from '../model/subspace';
import type { WindowLook } from '../model/look';
import { ambienceAssetIds } from '../model/ambience';
import { adaptToRoom } from '../model/roomShape';
import type { CharacterData } from '../types/character';
import type { LogEntry } from '../interaction/engine';
import type { HeldItem, VarDef, VarScope, VarValue } from '../types/interaction';
import { canManage, type PlayerInfo, type PlayerRole, type PlayerState } from '../types/player';
import type { ChatMessage, GuestbookDraft, GuestbookEntry, KickReason, ModerationAction, MusicControl, RoomInfo, RoomMember, RoomSettings, SettingsPatch } from '../types/room';
import type { Achievement, MusicMode, MusicTrack, RoomAmbience, RoomDimensions, RoomSurfaces, SpawnPoint, SubspaceData, SubspaceObject } from '../types/subspace';
import { Emitter, Store } from '../utils/emitter';
import { AssetReceiver, sendAsset, type AssetRepository } from './assetTransfer';
import { EditHistory } from './EditHistory';
import type { Link } from './link';
import { objectSchema } from '../model/schemas';
import { debounce } from '../utils/timing';
import { decodeMove, encodeMove, isMovePacket } from './moveCodec';
import type { CachedRoom, RoomCache } from './roomCache';
import { applyObjectPatch, decodeChunk, messageOp, parseServerMessage, parseTrustedServerMessage, type AdminDestination, type AdminResult, type Announcement, type BoardRow, type ClientMessage, type CubeletSnap, type ErrorCode, type PlayerSnapshot, type PlayerTrigger, type PromptView, type ServerMessage } from './protocol';

export interface RoomClientEvents extends Record<string, unknown> {
  ready: { room: RoomInfo; role: PlayerRole; players: PlayerSnapshot[] };
  playerJoin: { player: PlayerInfo; character: CharacterData };
  playerUpdate: PlayerInfo;
  playerLeave: { playerId: string };
  playerMove: { playerId: string; state: PlayerState };
  character: { playerId: string; character: CharacterData };
  settingsResult: { ok: boolean; error: ErrorCode | null };
  kicked: KickReason;
  chat: ChatMessage;
  announce: Announcement;
  /** The staff shut this player's chat: until when and why. */
  staffMuted: { until: number; reason: string };
  /** The staff left a message for this player. */
  notice: undefined;
  adminResult: AdminResult;
  summoned: AdminDestination & { by: string };
  /** Церетэл drops in (see CERETEEL_VISIT). */
  cereteelVisit: { id: string; x: number; z: number; lift: number };
  /** This player's New Year gift here: where it is and what it does (see GIFT). */
  gift: Extract<ServerMessage, { type: 'GIFT' }>;
  giftOpen: Extract<ServerMessage, { type: 'GIFT_OPEN' }>;
  giftGone: string;
  guestbook: { entries: GuestbookEntry[]; enabled: boolean; canModerate: boolean };
  guestbookResult: { ok: boolean; error: ErrorCode | null };
  fx: Fx;
  error: ErrorCode;
  uploadRefused: UploadRefusal;
  closed: undefined;
  assets: { pending: number };
  ping: number;
  /** Someone here earned an achievement. */
  achievement: { playerId: string; name: string; username: string; achievement: Achievement };
  /** The room let this player go down to Lowerspace (see requestLowerspace). */
  lowerPass: undefined;
  /** Snocubelets in Lowerspace moved: where they are now and how they fly. */
  cubelets: CubeletSnap[];
}

/** A stay in Lowerspace as the server set it: coming in (authority clock, ms), the walk before the music box, where. */
export interface LowerStay {
  since: number;
  walkMs: number;
  spawn: { x: number; z: number };
  /** Other players' Матии for the figures far off. */
  shades: CharacterData[];
}

/** A line of the editor's logic log: when (authority clock, ms) and a running number for React keys. */
export type LogicLine = LogEntry & { at: number; seq: number };

/** Lines the editor's log keeps; older ones fall off the top. */
const LOG_KEEP = 200;
/** Assets HTTP couldn't give are gathered this long, then asked of the room in one request. */
const LINK_ASK_BATCH_MS = 50;

export interface Hello {
  playerId: string;
  token: string | null;
  room: string;
  password: string | null;
  character: CharacterData;
}

/**
 * The client side of a room. Keeps a replica of the Shared Subspace State (applying versioned
 * deltas and resyncing on gaps), downloads missing assets into the local cache, uploads the
 * assets the authority asks for, tracks the authority's clock, and exposes the room as events
 * and stores for the game and the HUD.
 */
/** The admin stays invisible from room to room (a Blinkie builds a new client), until /hide again. */
let carryHidden = false;

/** How a RoomClient talks to its authority beyond the link itself. */
export interface RoomClientOptions {
  /** Our own server: its messages are not checked against the schemas again (see parseTrustedServerMessage). */
  trusted?: boolean;
  /** Where this room's copy is kept between visits, and the copy to offer now (server only). */
  cache?: { store: RoomCache; offered: CachedRoom | null };
}

/** After the last op this long the room's copy is kept again; at the latest this long after the first. */
const CACHE_SAVE_MS = 4000;
const CACHE_SAVE_MAX_MS = 20_000;
/** Fields of an OBJECT_PATCH that never bring a new picture or sound (a push, a step of a walk). */
const PATCH_NO_ASSETS = /^(position|path|glide|rotation|npc\.live)$/;

export class RoomClient {
  readonly events = new Emitter<RoomClientEvents>();
  readonly state: SharedSubspaceState;
  /** Your own room edits, for the editor's Ctrl+Z. */
  readonly history: EditHistory;
  readonly room = new Store<RoomInfo>({ id: '', handle: '', name: '' });
  readonly role = new Store<PlayerRole>('guest');
  /** The admin's /hide, as the authority confirmed it. */
  readonly hidden = new Store(false);
  /** Only the owner receives these. */
  readonly settings = new Store<RoomSettings | null>(null);
  /** Everyone's round trip (ms) as the authority last shared it; your own is measured here. */
  readonly pings = new Store<Record<string, number>>({});
  /** What the room's rules did lately (only editors receive it). */
  readonly logicLog = new Store<LogicLine[]>([]);
  /** The menu or question a rule opened for you. */
  readonly prompt = new Store<PromptView | null>(null);
  /** Players' variables: everyone's for editors, your own otherwise. */
  readonly playerVars = new Store<Record<string, Record<string, VarValue>>>({});
  /** Your own spawn point here («Изменить точку спавна»); null: the room's. */
  readonly mySpawn = new Store<SpawnPoint | null>(null);
  /** The room has told us `mySpawn` at least once (it does right after we come in). */
  mySpawnHeard = false;
  /** You (an editor) play as a guest. */
  readonly asGuest = new Store(false);
  /** What everyone holds in their hand, by player id. */
  readonly heldItems = new Store<Record<string, HeldItem>>({});
  /** What the room's rules are waiting for (editors only). */
  readonly logicWaits = new Store<{ objectId: string; ruleId: string; at: number }[]>([]);
  /** The room's leaderboards, by board object id. */
  readonly boards = new Store<Record<string, BoardRow[]>>({});
  /** Set when this is Lowerspace (it comes before the snapshot), null in a subspace. */
  readonly lower = new Store<LowerStay | null>(null);
  /** The latest word on each moved snocubelet (it may come before the game screen is up). */
  readonly cubelets = new Map<string, CubeletSnap>();
  private logSeq = 0;
  private lastRtt: number | null = null;
  selfId = '';
  /** Players present at the last snapshot — the game adopts them when it starts. */
  initialPlayers: PlayerSnapshot[] = [];
  /** authority clock − local clock, ms (estimated from snapshots and pings). */
  /** Told every new estimate of the offset to the authority's clock (the app's season clock listens). */
  static onClock: ((offset: number) => void) | null = null;
  private clockOffset = 0;
  private bestRtt = Infinity;
  private pending = new Set<string>();
  /** Assets nobody online had; asked for again when someone joins (their owner may be back). */
  private missing = new Set<string>();
  private receiver = new AssetReceiver((id) => this.pending.has(id));
  private linkAsks = new Set<string>();
  private linkAskTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closedByUs = false;
  /** When the pending RESYNC was sent (null: none pending) — one snapshot request at a time. */
  private resyncSentAt: number | null = null;
  private readonly trusted: boolean;
  private readonly cache: RoomClientOptions['cache'] | null;
  /** The server's room-cache epoch, once ROOM_STATE said it (null: keep no copy). */
  private epoch: string | null = null;
  private readonly saveCopy = debounce(() => this.keepCopy(), CACHE_SAVE_MS, CACHE_SAVE_MAX_MS);

  constructor(
    private readonly link: Link,
    private readonly assets: AssetRepository,
    private readonly hello: Hello,
    placeholder: SubspaceData,
    options: RoomClientOptions = {},
  ) {
    this.trusted = !!options.trusted;
    this.cache = options.cache ?? null;
    this.state = new SharedSubspaceState(placeholder, 0);
    this.state.events.on('op', () => {
      if (this.epoch) this.saveCopy();
    });
    this.history = new EditHistory(this.state, {
      createObject: (object) => this.send({ type: 'OBJECT_CREATE', object }),
      updateObject: (object) => this.send({ type: 'OBJECT_UPDATE', object }),
      deleteObject: (id) => this.send({ type: 'OBJECT_DELETE', id }),
      setSurfaces: (surfaces) => this.send({ type: 'SURFACES', surfaces }),
      setSpawn: (spawn) => this.send({ type: 'SPAWN', spawn }),
      setAmbience: (ambience) => this.send({ type: 'AMBIENCE', ambience }),
      updateRoom: (room) => this.send({ type: 'ROOM_UPDATE', name: this.state.subspace.name, room }),
    });
    link.onMessage = (data) => {
      if (typeof data === 'string') {
        const msg = this.trusted ? parseTrustedServerMessage(data) : parseServerMessage(data);
        if (msg) this.handle(msg);
      } else if (isMovePacket(data)) {
        const move = decodeMove(data);
        if (move?.playerId) this.events.emit('playerMove', { playerId: move.playerId, state: move.s });
      } else {
        void this.handleChunk(data);
      }
    };
    link.onClose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      // What we have of the room now is the copy a reconnect offers back.
      this.saveCopy.flush();
      if (!this.closedByUs) this.events.emit('closed', undefined);
    };
  }

  get canEdit(): boolean {
    return this.role.get() !== 'guest';
  }

  /** The authority's clock right now (music positions are expressed on it). */
  authorityNow(): number {
    return Date.now() + this.clockOffset;
  }

  /** Keeps the room as it is now, under the server's epoch, for the next visit. */
  private keepCopy(): void {
    const room = this.room.get();
    if (!this.cache || !this.epoch || !room.id) return;
    this.cache.store.save({ epoch: this.epoch, id: room.id, handle: room.handle, version: this.state.version, subspace: this.state.subspace as SubspaceData });
  }

  join(): void {
    const offered = this.cache?.offered;
    const cache = offered ? { cache: { epoch: offered.epoch, id: offered.id, version: offered.version } } : {};
    this.send({ type: 'HELLO', proto: PROTOCOL_VERSION, ...this.hello, ...(carryHidden ? { hidden: true } : {}), ...cache });
    this.pingTimer ??= setInterval(() => this.send({ type: 'PING', t: performance.now(), ...(this.lastRtt !== null ? { rtt: Math.round(this.lastRtt) } : {}) }), NET.pingIntervalMs);
    this.send({ type: 'PING', t: performance.now() });
  }

  private send(msg: ClientMessage): void {
    this.link.send(JSON.stringify(msg));
  }

  close(): void {
    this.saveCopy.flush();
    this.closedByUs = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.link.close();
  }

  // ── outgoing ────────────────────────────────────────────────
  /** The admin's /hide (the authority ignores it from anyone else). */
  setHidden(on: boolean): void {
    this.send({ type: 'ADMIN', cmd: { action: 'hide', on } });
  }

  /** The admin's /goto and /pull. */
  adminTravel(action: 'goto' | 'pull', username: string): void {
    this.send({ type: 'ADMIN', cmd: { action, username } });
  }

  /** The admin's /say (this room) and /sayall (every room). */
  announce(text: string, all: boolean): void {
    this.send({ type: 'ADMIN', cmd: { action: 'announce', text, all } });
  }

  /** /summon: Церетэл drops in here. */
  summonCereteel(): void {
    this.send({ type: 'ADMIN', cmd: { action: 'summon' } });
  }

  /** A click on Церетэл while he visits (the id of CERETEEL_VISIT): the server may answer with his badge. */
  catchCereteel(id: string): void {
    this.send({ type: 'CERETEEL_CATCH', id });
  }

  /** A click on this player's New Year gift (the room checks the distance and answers GIFT_OPEN). */
  catchGift(id: string): void {
    this.send({ type: 'GIFT_CATCH', id });
  }

  /** Out in the void as far as Lowerspace: asks the room to let the Матия go down (it answers with lowerPass). */
  requestLowerspace(): void {
    this.send({ type: 'LOWER_ENTER' });
  }

  /** In Lowerspace: a running figure has caught the Матия; the server shows her out without «Тьма». */
  lowerCaught(): void {
    this.send({ type: 'LOWER_CAUGHT' });
  }

  sendMove(s: PlayerState): void {
    this.link.send(encodeMove(s));
  }

  updateCharacter(character: CharacterData): void {
    this.send({ type: 'CHARACTER_DATA', character });
  }

  /** A menu's button (`choice`), a typed answer (`text`), or neither: the window was closed. */
  answerPrompt(id: string, answer: { choice?: number; text?: string }): void {
    const open = this.prompt.get();
    // A line of a talk stays up until the next one (or the end) comes: no closing and opening between lines.
    const stays = open?.kind === 'menu' && open.talk && answer.choice !== undefined;
    if (open?.id === id && !stays) this.prompt.set(null);
    this.send({ type: 'PROMPT_ANSWER', id, ...answer });
  }

  setAchievements(achievements: Achievement[]): void {
    this.send({ type: 'ACHIEVEMENTS', achievements });
  }

  setWindowLook(look: WindowLook | null): void {
    this.send({ type: 'WINDOW_LOOK', look });
  }

  setVarDefs(defs: VarDef[]): void {
    this.send({ type: 'VAR_DEFS', defs });
  }

  deleteVariable(name: string): void {
    this.send({ type: 'VAR_DELETE', name });
  }

  setPlayerVar(playerId: string, name: string, value: VarValue): void {
    this.send({ type: 'PLAYER_VAR_SET', playerId, name, value });
  }

  resetPlayerVar(name: string): void {
    this.send({ type: 'PLAYER_VAR_RESET', name });
  }

  renameVar(scope: VarScope, from: string, to: string): void {
    this.send({ type: 'VAR_RENAME', scope, from, to });
  }

  /** Throws away what you hold (the authority checks it may be thrown away). */
  dropItem(): void {
    this.send({ type: 'DROP_ITEM' });
  }

  setAsGuest(on: boolean): void {
    this.send({ type: 'AS_GUEST', on });
  }

  interact(objectId: string, trigger: PlayerTrigger, ruleId?: string): void {
    this.send({ type: 'INTERACTION', objectId, trigger, ...(ruleId ? { ruleId } : {}) });
  }

  createObject(object: SubspaceObject): void {
    this.history.objectCreated(object);
    this.send({ type: 'OBJECT_CREATE', object });
  }

  updateObject(object: SubspaceObject): void {
    this.history.objectUpdated(object);
    this.send({ type: 'OBJECT_UPDATE', object });
  }

  deleteObject(id: string): void {
    this.history.objectDeleted(id);
    this.send({ type: 'OBJECT_DELETE', id });
  }

  replaceRoom(subspace: SubspaceData): void {
    this.history.clear();
    this.send({ type: 'ROOM_REPLACE', subspace });
  }

  updateRoom(name: string, room: RoomDimensions): void {
    this.send({ type: 'ROOM_UPDATE', name, room });
  }

  /**
   * The room's new size and floor plan («Размер» → «Применить», «Перевести на клетки»). The authority
   * moves what stood on cells that are gone (and posters of walls that moved) by itself; the same
   * moves are worked out here only to go into the step, so one Ctrl+Z puts back the plan and
   * everything it moved. The room goes last in the step, so an undo puts it back first, and the
   * things it moved land in it.
   */
  reshapeRoom(room: RoomDimensions): void {
    const s = this.state.subspace;
    const moved = adaptToRoom(s.objects, s.spawn, s.room, room);
    this.history.together(() => {
      for (const o of moved.objects) this.history.objectUpdated(o);
      if (moved.spawn) this.history.spawnSet(moved.spawn);
      this.history.roomSet(room);
    });
    this.send({ type: 'ROOM_UPDATE', name: s.name, room });
  }

  setSurfaces(surfaces: RoomSurfaces): void {
    this.history.surfacesSet(surfaces);
    this.send({ type: 'SURFACES', surfaces });
  }

  setSpawn(spawn: SpawnPoint): void {
    this.history.spawnSet(spawn);
    this.send({ type: 'SPAWN', spawn });
  }

  setVariable(name: string, value: VarValue): void {
    this.send({ type: 'VAR_SET', name, value });
  }

  setAmbience(ambience: RoomAmbience): void {
    this.history.ambienceSet(ambience);
    this.send({ type: 'AMBIENCE', ambience });
  }

  configureMusic(mode: MusicMode, volume: number, tracks: MusicTrack[]): void {
    this.send({ type: 'MUSIC_CONFIG', mode, volume, tracks });
  }

  controlMusic(control: MusicControl): void {
    this.send({ type: 'MUSIC', control });
  }

  /** Puts an object at `index` in the room's list: later objects draw over earlier ones. */
  moveObject(id: string, index: number): void {
    this.send({ type: 'OBJECT_MOVE', id, index });
  }

  moderate(action: ModerationAction, target: RoomMember): void {
    this.send({ type: 'MODERATE', action, target });
  }

  updateSettings(patch: SettingsPatch): void {
    this.send({ type: 'SETTINGS', patch });
  }

  sendChat(text: string): void {
    this.send({ type: 'CHAT', text });
  }

  openGuestbook(): void {
    this.send({ type: 'GUESTBOOK_OPEN' });
  }

  postGuestbook(entry: GuestbookDraft): void {
    this.send({ type: 'GUESTBOOK_POST', entry });
  }

  deleteGuestbook(id: string): void {
    this.send({ type: 'GUESTBOOK_DELETE', id });
  }

  // ── incoming ────────────────────────────────────────────────
  private syncClock(authorityNow: number, rttMs: number): void {
    // Keep the estimate from the quickest round trip: it has the least queueing noise.
    if (rttMs > this.bestRtt * 1.5 && this.bestRtt !== Infinity) return;
    this.bestRtt = Math.min(this.bestRtt, rttMs);
    this.clockOffset = authorityNow + rttMs / 2 - Date.now();
    RoomClient.onClock?.(this.clockOffset);
  }

  /** An OBJECT_PATCH onto our copy of the object, as the objectUpdate it stands for. */
  private applyPatch(msg: Extract<ServerMessage, { type: 'OBJECT_PATCH' }>): void {
    if (msg.version <= this.state.version) return; // already in the snapshot
    const was = this.state.getObject(msg.id);
    if (!was) return this.requestResync();
    let object = applyObjectPatch(was, msg.set, msg.unset);
    if (!this.trusted) {
      const r = objectSchema.safeParse(object);
      if (!r.success) return this.requestResync();
      object = r.data;
    }
    if (!this.state.applyRemote({ op: 'objectUpdate', object }, msg.version)) return this.requestResync();
    if (Object.keys(msg.set).some((k) => !PATCH_NO_ASSETS.test(k))) void this.fetchAssets(objectAssetIds(object));
  }

  private handle(msg: ServerMessage): void {
    if (msg.type === 'OBJECT_PATCH') return this.applyPatch(msg);
    const op = messageOp(msg);
    if (op) {
      if (!this.state.applyRemote(op.op, op.version)) this.requestResync();
      else if (op.op.op === 'objectCreate' || op.op.op === 'objectUpdate') void this.fetchAssets(objectAssetIds(op.op.object));
      else if (op.op.op === 'musicSet') void this.fetchAssets(musicAssetIds(op.op.music));
      else if (op.op.op === 'surfacesSet') void this.fetchAssets(surfaceAssetIds(op.op.surfaces));
      else if (op.op.op === 'ambienceSet') void this.fetchAssets(ambienceAssetIds(op.op.ambience));
      return;
    }
    switch (msg.type) {
      case 'ROOM_STATE': {
        this.resyncSentAt = null;
        this.selfId = msg.selfId;
        this.room.set(msg.room);
        this.role.set(msg.role);
        if (this.bestRtt === Infinity) this.clockOffset = msg.now - Date.now();
        this.initialPlayers = msg.players;
        // No room in it: the copy we offered was still good (its ops follow).
        const offered = this.cache?.offered;
        const subspace = msg.subspace ?? (offered && offered.id === msg.room.id && offered.version === msg.version ? offered.subspace : null);
        if (!subspace) {
          if (offered) this.cache?.store.forget(offered.id);
          this.requestResync();
          break;
        }
        // A whole room although we offered one: that copy is out of date for good.
        if (msg.subspace && offered) this.cache?.store.forget(offered.id);
        if (this.cache) this.cache.offered = null;
        this.epoch = msg.epoch ?? null;
        this.state.reset(msg.subspace ? subspace : { ...subspace }, msg.version);
        if (msg.subspace) this.keepCopy();
        const ids = subspaceAssetIds(subspace);
        for (const p of msg.players) ids.push(...characterAssetIds(p.character));
        void this.fetchAssets(ids);
        this.events.emit('ready', { room: msg.room, role: msg.role, players: msg.players });
        break;
      }
      case 'ROOM_INFO':
        this.room.set(msg.room);
        break;
      case 'SETTINGS':
        this.settings.set(msg.settings);
        break;
      case 'SETTINGS_RESULT':
        this.events.emit('settingsResult', { ok: msg.ok, error: msg.error });
        break;
      case 'ROLE':
        this.role.set(msg.role);
        if (!canManage(msg.role)) this.settings.set(null);
        break;
      case 'KICKED':
        // Leaving is on us now: no "connection lost" afterwards, just the reason.
        this.close();
        this.events.emit('kicked', msg.reason);
        break;
      case 'CHAT':
        this.events.emit('chat', msg.message);
        break;
      case 'GUESTBOOK':
        void this.fetchAssets(msg.entries.flatMap((e) => [e.portrait, e.drawing].filter((x): x is string => !!x)));
        this.events.emit('guestbook', { entries: msg.entries, enabled: msg.enabled, canModerate: msg.canModerate });
        break;
      case 'GUESTBOOK_RESULT':
        this.events.emit('guestbookResult', { ok: msg.ok, error: msg.error });
        break;
      case 'PLAYER_JOIN':
        void this.fetchAssets([...characterAssetIds(msg.character), ...this.missing]);
        this.events.emit('playerJoin', { player: msg.player, character: msg.character });
        break;
      case 'PLAYER_UPDATE':
        this.events.emit('playerUpdate', msg.player);
        break;
      case 'PLAYER_LEAVE':
        this.events.emit('playerLeave', { playerId: msg.playerId });
        break;
      case 'PLAYER_MOVE':
        this.events.emit('playerMove', { playerId: msg.playerId, state: msg.s });
        break;
      case 'CHARACTER_DATA':
        void this.fetchAssets(characterAssetIds(msg.character));
        this.events.emit('character', { playerId: msg.playerId, character: msg.character });
        break;
      case 'FX':
        if ((msg.fx.kind === 'image' || msg.fx.kind === 'sound') && msg.fx.assetId) void this.fetchAssets([msg.fx.assetId]);
        this.events.emit('fx', msg.fx);
        break;
      case 'PROMPT':
        for (const b of msg.prompt?.kind === 'menu' ? msg.prompt.buttons : []) if (b.image) void this.fetchAssets([b.image]);
        if (msg.prompt?.image) void this.fetchAssets([msg.prompt.image]);
        this.prompt.set(msg.prompt);
        break;
      case 'PLAYER_VARS':
        this.playerVars.set(msg.replace ? msg.players : { ...this.playerVars.get(), ...msg.players });
        break;
      case 'MY_SPAWN':
        this.mySpawnHeard = true;
        this.mySpawn.set(msg.spawn);
        break;
      case 'AS_GUEST':
        this.asGuest.set(msg.on);
        break;
      case 'PLAYER_ITEMS':
        for (const item of Object.values(msg.items)) if (item.image) void this.fetchAssets([item.image]);
        this.heldItems.set(msg.items);
        break;
      case 'LOGIC_WAITS':
        this.logicWaits.set(msg.waits);
        break;
      case 'BOARDS':
        this.boards.set(msg.boards);
        break;
      case 'ACHIEVEMENT_EARNED':
        if (msg.achievement.image) void this.fetchAssets([msg.achievement.image]);
        this.events.emit('achievement', { playerId: msg.playerId, name: msg.name, username: msg.username, achievement: msg.achievement });
        break;
      case 'LOGIC_LOG': {
        const lines = msg.entries.map((e) => ({ ...e, at: msg.at, seq: ++this.logSeq }));
        this.logicLog.set([...this.logicLog.get(), ...lines].slice(-LOG_KEEP));
        break;
      }
      case 'ASSET_REQUEST':
        for (const id of msg.ids) void this.upload(id);
        break;
      case 'ASSET_MISSING':
        this.pending.delete(msg.id);
        this.missing.add(msg.id);
        this.receiver.drop(msg.id);
        this.events.emit('assets', { pending: this.pending.size });
        break;
      case 'ERROR':
        this.events.emit('error', msg.code);
        break;
      case 'UPLOAD_REFUSED':
        this.events.emit('uploadRefused', msg.refusal);
        break;
      case 'PONG': {
        const rtt = performance.now() - msg.t;
        this.syncClock(msg.now, rtt);
        this.lastRtt = rtt;
        this.pings.set({ ...this.pings.get(), [this.selfId]: Math.round(rtt) });
        this.events.emit('ping', rtt);
        break;
      }
      case 'ADMIN_RESULT':
        this.events.emit('adminResult', msg.result);
        break;
      case 'SUMMONED':
        this.events.emit('summoned', { handle: msg.handle, arrival: msg.arrival, by: msg.by });
        break;
      case 'ANNOUNCE':
        this.events.emit('announce', msg.announcement);
        break;
      case 'STAFF_MUTED':
        this.events.emit('staffMuted', { until: msg.until, reason: msg.reason });
        break;
      case 'NOTICE':
        this.events.emit('notice', undefined);
        break;
      case 'BADGE':
        queueAwards([msg.badge]);
        break;
      case 'LOWER_PASS':
        this.events.emit('lowerPass', undefined);
        break;
      case 'CUBELETS':
        for (const c of msg.c) this.cubelets.set(c.id, c);
        this.events.emit('cubelets', msg.c);
        break;
      case 'LOWERSPACE':
        this.lower.set({ since: msg.since, walkMs: msg.walkMs, spawn: msg.spawn, shades: msg.shades });
        break;
      case 'CERETEEL_VISIT':
        this.events.emit('cereteelVisit', { id: msg.id, x: msg.x, z: msg.z, lift: msg.lift });
        break;
      case 'GIFT':
        this.events.emit('gift', msg);
        break;
      case 'GIFT_OPEN':
        this.events.emit('giftOpen', msg);
        break;
      case 'GIFT_GONE':
        this.events.emit('giftGone', msg.id);
        break;
      case 'ADMIN_STATE':
        carryHidden = msg.hidden;
        this.hidden.set(msg.hidden);
        break;
      case 'PLAYERS_PING':
        // Your own stays the freshest one, measured here.
        this.pings.set({ ...msg.pings, ...(this.lastRtt !== null ? { [this.selfId]: Math.round(this.lastRtt) } : {}) });
        break;
    }
  }

  /**
   * After a missed delta every following one fails too: ask for one snapshot and wait for it
   * (asking again only if it never comes), instead of one snapshot per op.
   */
  private requestResync(): void {
    const now = Date.now();
    if (this.resyncSentAt !== null && now - this.resyncSentAt < NET.resyncRetryMs) return;
    this.resyncSentAt = now;
    this.send({ type: 'RESYNC' });
  }

  /** Requests only assets not cached locally and not already on their way. */
  private async fetchAssets(ids: string[]): Promise<void> {
    const want: string[] = [];
    for (const id of new Set(ids)) {
      if (this.pending.has(id) || (await this.assets.has(id))) continue;
      this.pending.add(id);
      want.push(id);
    }
    if (!want.length) return;
    this.events.emit('assets', { pending: this.pending.size });
    // From the server over HTTP first: a big file on the room's link holds back every PONG and
    // move behind it, and on a slow line that looks like a dead link and ends in a reconnect loop.
    // What HTTP doesn't have (an upload still on its way, the P2P edition) comes over the link.
    const download = this.assets.download?.bind(this.assets);
    if (!download) return this.send({ type: 'ASSET_REQUEST', ids: want });
    for (const id of want) {
      void download(id)
        .catch(() => false)
        .then((ok) => {
          if (!this.pending.has(id)) return;
          if (!ok) return this.askOverLink(id);
          this.pending.delete(id);
          this.receiver.drop(id);
          this.missing.delete(id);
          this.events.emit('assets', { pending: this.pending.size });
        });
    }
  }

  /** Assets HTTP couldn't give, asked of the room together (it takes only so many requests a second). */
  private askOverLink(id: string): void {
    this.linkAsks.add(id);
    this.linkAskTimer ??= setTimeout(() => {
      this.linkAskTimer = null;
      const ids = [...this.linkAsks].filter((a) => this.pending.has(a));
      this.linkAsks.clear();
      if (ids.length) this.send({ type: 'ASSET_REQUEST', ids });
    }, LINK_ASK_BATCH_MS);
  }

  private async upload(id: string): Promise<void> {
    const asset = await this.assets.get(id);
    if (!asset) return this.send({ type: 'ASSET_MISSING', id });
    await sendAsset(this.link, id, asset.mime, asset.bytes);
  }

  private async handleChunk(data: ArrayBuffer): Promise<void> {
    const decoded = decodeChunk(data);
    if (!decoded) return;
    const result = await this.receiver.accept(decoded.header, decoded.payload);
    if (!result.done) return;
    this.pending.delete(result.id);
    this.missing.delete(result.id);
    if (result.ok) await this.assets.put(result.id, result.mime, result.bytes).catch(() => undefined);
    this.events.emit('assets', { pending: this.pending.size });
  }
}

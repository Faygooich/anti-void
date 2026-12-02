import type { UploadRefusal } from '../protocol';
import { NET, PROTOCOL_VERSION } from '../../config/net';
import { configureMusic, controlMusic, endedAgreed, voteEnded, type EndedVotes } from '../../core/music';
import { fxTarget, type Fx, type WorldOp } from '../../core/ops';
import { SharedSubspaceState } from '../../core/SharedSubspaceState';
import { MAX_ASSET_BYTES } from '../../config/character';
import { MOVEMENT } from '../../config/player';
import { LOWERSPACE } from '../../config/lowerspace';
import { distanceOutside } from '../../game/oob/outOfBounds';
import { defKey, fromStack, heightGap, itemStack, objectFloorPosition, reachDistance, zoneBase, type InteractionPlayer, type Prompt, type Spawn } from '../../interaction/context';
import { validVarName } from '../../interaction/substitutions';
import { collectVars, renameVar } from '../../model/varUsage';
import { conditionsPass, continueLogic, needsPlayer, NOBODY, runLogic, runSteps, textFor, type InteractionResult, type LogEntry, type LogicClock, type LogicEvent, type LogicWorld, type PausedChain } from '../../interaction/engine';
import { chatMatches, inZone } from '../../interaction/triggers';
import { pathAt, pathDuration } from '../../model/path';
import { buildNavGrid, type NavGrid } from '../../model/navgrid';
import { RoomGifts, type GiftHooks } from './roomGifts';
import { adaptToRoom, checkedRoom, nearestInside, randomInside, shapeOf } from '../../model/roomShape';
import { partsOf, stepPushed, touch, type PushedBody } from '../../model/pushSim';
import { objectColliders } from '../../game/objects/colliders';
import { innerWalls } from '../../game/room/collision';
import { stepNpc, type BrainEvent, type BrainWorld } from '../../interaction/npcBrain';
import { blockedAhead, BLOCKER_RADIUS, NPC_PATIENCE, paused, rerouted, resumed, stillClear } from '../../model/npcTraffic';
import type { HeldItem, VarScope, VarValue } from '../../types/interaction';
import { ambienceAssetIds } from '../../model/ambience';
import { characterAssetIds } from '../../model/character';
import { normalizeHandle } from '../../model/handle';
import { allowedCharacter, isAdminEmote, isEarnedEmote } from '../../model/profiles';
import { kolpakAsAllowed } from '../../model/kolpak';
import { LIMITS } from '../../model/schemas';
import { musicAssetIds, npcCount, objectAssetIds, subspaceAssetIds, surfaceAssetIds } from '../../model/subspace';
import { windowLookAssetIds, type WindowLook } from '../../model/look';
import type { BadgeView } from '../../model/badges';
import type { CharacterData } from '../../types/character';
import { canManage, type PlayerInfo, type PlayerRole, type PlayerState } from '../../types/player';
import type { GuestbookDraft, GuestbookEntry, KickReason, ModerationAction, MusicControl, RoomInfo, RoomMember, SettingsPatch } from '../../types/room';
import type { Achievement, NpcObject, SpatialObject, SpawnPoint, SubspaceData, SubspaceObject, ThingObject } from '../../types/subspace';
import { byId, canNest, childrenOf, shownIn } from '../../model/tree';
import { sha256Hex } from '../../utils/hash';
import { AssetReceiver, sendAsset, type AssetRepository } from '../assetTransfer';
import type { Link } from '../link';
import { decodeChunk, LOG_BATCH, objectPatch, opMessage, parseClientMessage, type RoomCacheKey, type PlayerTrigger, type PromptView, type AdminDestination, type AdminRequest, type Announcement, type BoardRow, type ClientMessage, type ErrorCode, type ServerMessage } from '../protocol';
import { decodeMove, encodeMove, isMovePacket } from '../moveCodec';
import { addMember, admit, isMuted, mayStay, normalizeAccess, removeMember, roleOf, toSettings, type AccessRecord } from './access';
import { RateLimits, type RateKind } from './rateLimit';

const KICK_CLOSE_DELAY_MS = 300;
/** Files one peer may have waiting to be sent to it; what is asked past that is told to be missing (the client asks again later). */
const ASSET_QUEUE_MAX = 4096;
/** The most one peer's unfinished uploads may hold in memory here: a few of the biggest files at once. */
const UPLOAD_BUFFER_BYTES = 4 * MAX_ASSET_BYTES;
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

/**
 * How far the authority lets a reported trigger be from where it last saw the player, metres: the
 * position it knows is a moment old, so a player walking into a zone is believed with this much to spare.
 */
const REACH_SLACK = 1.5;
/** A click works from across the room, but not from beyond it. */
const CLICK_REACH = 15;
/** A talk with an NPC ends when its player walks farther from it than this, metres. */
const TALK_REACH = 4.5;

/**
 * The row a player's own spawn point is kept under among their remembered variables: "#" is in no
 * variable's name, so it never shows in the variable lists, a leaderboard (it is words) or a rename.
 */
const OWN_SPAWN_VAR = '#spawn';
const writeOwnSpawn = (s: SpawnPoint): string => [s.x, s.y, s.h ?? 0].join(',');
function readOwnSpawn(v: VarValue | undefined): SpawnPoint | null {
  if (typeof v !== 'string') return null;
  const [x, y, h] = v.split(',').map(Number);
  if (![x, y, h].every((n) => Number.isFinite(n))) return null;
  return h! > 0 ? { x: x!, y: y!, h: h! } : { x: x!, y: y! };
}
/** Actions all the rules of a room may take per second (signals included). */
export const ROOM_ACTIONS_PER_SECOND = 400;

/** A Матия's own half-width for pushing, metres. */
const PUSH_BODY = 0.3;
/** Pushing speeds, m/s: the least a push gives, the most a thing goes; a light thing is kicked a bit faster. */
const PUSH_MIN_SPEED = 1.2;
const PUSH_MAX_SPEED = 6;
const PUSH_KICK = 1.4;
/** How much speed a light thing keeps bouncing off a wall, and how fast it slows down (per second). */
const PUSH_BOUNCE = 0.6;
const PUSH_FRICTION = 1.6;

/** How often the room's clock looks at its pauses and timers, ms. */
const TICK_MS = 100;

/** A rule waiting on a pause: due at `at` (ms since epoch). */
interface Wait {
  at: number;
  chain: PausedChain;
  player: InteractionPlayer;
}

/** A variable some run changed. */
interface VarChange {
  scope: VarScope;
  name: string;
  objectId?: string;
  playerId?: string;
}

/** The latest moment at or before `now` when Moscow clocks showed hour:minute. */
function lastClockTime(now: number, hour: number, minute: number): number {
  const d = new Date(now + 3 * 3600_000);
  d.setUTCHours(hour, minute, 0, 0);
  let t = d.getTime() - 3 * 3600_000;
  if (t > now) t -= 86_400_000;
  return t;
}

/**
 * Chat is not stored: but what was said lately is remembered here, in memory only, so a complaint
 * about a line can be told from a made-up one. This long, this many lines, gone with the room.
 */
export const CHAT_MEMORY_MS = 30 * 60_000;
const CHAT_MEMORY_LINES = 500;

/** Wrong passwords one account may give a room before it waits: this many per this long. */
const PASSWORD_TRIES = 5;
const PASSWORD_TRIES_MS = 5 * 60_000;

/** How long a /pull pass lets its player in (the trip takes a second or two). */
const PASS_MS = 30_000;

/** How long after Церетэл drops in a click on him still counts. */
const CERETEEL_CATCH_MS = 10_000;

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
  /** The staff's mute on this account (server-wide), or null. */
  staffMute?(userId: string): { until: number; reason: string } | null;
  /** Whether the staff has shut this thing for the account right now. */
  restricted?(userId: string, kind: 'guestbook' | 'drawings' | 'public'): boolean;
  /** Why this account may not keep a file this big, if so (server only). */
  uploadProblem?(userId: string, mime: string, size: number): Promise<UploadRefusal | null>;
  /** The admin's /goto and /pull: find a player in any running subspace (without it, only here). */
  findPlayer?(username: string): FoundPlayer | null;
  /** /pull: let them into the admin's subspace once, and send them there. */
  summon?(target: FoundPlayer, dest: AdminDestination & { roomId: string }, by: string): void;
  log?(message: string): void;
  guestbook?: GuestbookStore;
  /** Where players' "помнить между визитами" variables are kept (database, or the host tab's storage). */
  playerVars?: PlayerVarStore;
  /** Where the achievements players earn here are kept (their profiles show them). */
  achievements?: AchievementStore;
  /** A click on the visiting Церетэл: his badge for the account, when it is newly given (else null). */
  cereteelCatch?(userId: string): BadgeView | null;
  /** A player out in the void far enough: the server lets them into Lowerspace (shortly, once). Server only. */
  lowerPass?(playerId: string): void;
  /** The New Year 2027 gifts waiting in subspaces (server only; none in the jail). See roomGifts.ts. */
  gifts?: GiftHooks;
  /** The emotes a player has earned (EARNED_EMOTES); without it nobody plays one. */
  earnedEmotes?(userId: string): readonly string[];
  /** Whether a player wears the New Year колпак (model/kolpak.ts); without it nobody does. */
  ownsKolpak?(userId: string): boolean;
}

/** Players' achievements in this subspace. */
export interface AchievementStore {
  /** The ids a player has earned here. */
  load(playerId: string): Promise<string[]>;
  /** Keeps a newly earned one (as it was when earned: its name, text and picture). */
  grant(playerId: string, achievement: Achievement): void;
}

/** A stored value on a leaderboard, with whose it is. */
export interface BoardEntry {
  playerId: string;
  username: string;
  name: string;
  value: number;
}

/** Players' remembered variables of this subspace. */
export interface PlayerVarStore {
  load(playerId: string): Promise<Record<string, VarValue>>;
  /** null forgets it. */
  save(playerId: string, name: string, value: VarValue | null): void;
  /** Forgets a variable for everyone. */
  reset(name: string): void;
  /** Everyone's kept value of a variable goes under a new name. */
  rename?(from: string, to: string): void;
  /** The best stored numbers of a variable (a leaderboard), best first. */
  top?(name: string, limit: number, order: 'desc' | 'asc'): Promise<BoardEntry[]>;
  /** The Матия a player came in as (the name a leaderboard shows). */
  seen?(playerId: string, matiaName: string): void;
}

export interface AuthorityOptions {
  room: RoomInfo;
  subspace: SubspaceData;
  version?: number;
  assets: AssetRepository;
  access: AccessRecord;
  hooks: AuthorityHooks;
  now?: () => number;
  /**
   * The server's room-cache epoch (server/roomEpoch.ts): clients may keep this room and offer the
   * copy back on their next HELLO. Absent (P2P, the photo room): nothing is offered or kept.
   */
  cacheEpoch?: string;
}

/** The latest op messages a returning client may catch up with instead of the whole room. */
const RECENT_OPS = 400;
/** …and at most this many characters of them, so a room of big edits does not hold megabytes. */
const RECENT_OPS_CHARS = 2_000_000;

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
  /** Files are read and sent to a peer one after another: the tail of that line, and how many wait in it. */
  serving: Promise<void>;
  queued: number;
  receiver: AssetReceiver;
  /** The round trip this peer last measured (it says so in PING), ms. */
  rtt: number | null;
  /** The admin's /hide: only staff are told this player is here at all. */
  hidden: boolean;
  /** An editor playing as a guest: the rules see a guest, with player variables of its own. */
  asGuest: boolean;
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
  /** Церетэл here now: his visit's id, until when a click on him counts, and who has clicked. */
  private visit: { id: string; until: number; caught: Set<string> } | null = null;
  private readonly players = new Map<string, Session>();
  /** Which peers can provide an asset the authority does not have yet. */
  private readonly assetSources = new Map<string, Set<Session>>();
  /** Peers waiting for an asset that is still being uploaded to the authority. */
  private readonly assetWaiters = new Map<string, Set<Session>>();
  private readonly requested = new Set<string>();
  private readonly cooldowns = new Map<string, number>();
  /** Rules waiting on a pause, by cooldown key (`ruleId:playerId`, or `ruleId:*`). */
  private waits: Wait[] = [];
  /** Walks that end on their own: when, and which walk (its start) — a newer walk replaces it. */
  private arrivals: { objectId: string; start: number; at: number; player: InteractionPlayer }[] = [];
  /** Where NPCs may walk, for the room as it was when built; null once a standing thing changed. */
  private nav: NavGrid | null = null;
  /** Each player's talk with an NPC: which dialogue and line, the answers shown (by id), the card's look. */
  private readonly talks = new Map<string, { npcId: string; dialogue: string; line: string; answers: string[]; look?: WindowLook; anchorId?: string }>();
  /** What each NPC's logic heard since its last step (clicks, E, signals). */
  private readonly npcHeard = new Map<string, BrainEvent[]>();
  /** When each waiting NPC last tried to walk around whoever is in its way, ms. */
  private readonly detourTried = new Map<string, number>();
  /** Velocities of pushed things, m/s, by object id. */
  private readonly pushes = new Map<string, { vx: number; vz: number }>();
  private lastTick = 0;
  /** What each player holds, by player id. */
  private readonly heldItems = new Map<string, HeldItem>();
  private copySeq = 0;
  /** The room's one clock: pauses, "каждые N секунд", "в чч:мм". Runs while the room is loaded. */
  private ticker: ReturnType<typeof setInterval> | null = null;
  /** When each "каждые N секунд" rule is next due, ms, by `objectId:ruleId`. */
  private readonly everyNext = new Map<string, number>();
  /**
   * Each "в чч:мм" rule: the time it is set to and the moment it was last looked at, by `objectId:ruleId`.
   * It fires when its time fell between that look and now, so a late or skipped tick never loses the minute,
   * and a rule set to another time starts over from now (an edit never inherits "already fired today").
   */
  private readonly clockSeen = new Map<string, { at: string; checked: number }>();
  /** What the editors were last told is waiting (to send only changes). */
  private waitsShown = '';
  /** The room's action budget: which second it is, and how much of it the rules have spent. */
  private readonly budget = { second: -1, spent: 0 };
  /** Players' variables while they are here, by varsKey (an editor playing as a guest has a separate set). */
  private readonly playerVars = new Map<string, Record<string, VarValue>>();
  /** The achievements each player has here, by the same key as their variables (a guest test has its own). */
  private readonly earned = new Map<string, Set<string>>();
  /** Players' own spawn points here («Изменить точку спавна» for whoever set it off), by the same key. */
  private readonly ownSpawns = new Map<string, SpawnPoint>();
  /** The leaderboards as last sent (a newcomer gets them at once), and the timer of the next count. */
  private boards: Record<string, BoardRow[]> = {};
  private boardsTimer: ReturnType<typeof setTimeout> | null = null;
  /** The room was closed: nothing is scheduled any more. */
  private closed = false;
  /** The menu or question open for each player, by player id. */
  private readonly prompts = new Map<string, { id: string; prompt: Prompt }>();
  private promptSeq = 0;
  private readonly hooks: AuthorityHooks;
  /** The New Year 2027 gifts of the players here (each sees only their own). */
  private readonly gifts: RoomGifts | null;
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
  /** The chat lines of the last CHAT_MEMORY_MS (who, what, when): never written anywhere. */
  private said: { authorId: string; text: string; at: number }[] = [];
  /** When each account lately gave this room a wrong password (authority clock), by member id. */
  private readonly wrongPasswords = new Map<string, number[]>();

  /** Room-cache epoch (see AuthorityOptions.cacheEpoch). */
  private readonly cacheEpoch: string | null;
  /** The op messages after version `recentFrom`, oldest first, exactly as they were broadcast. */
  private recent: { version: number; text: string }[] = [];
  private recentChars = 0;
  private recentFrom: number;
  /** Pushed boxes moved and the NPC floor has not heard yet (it is drawn again once they all stop). */
  private pushedSinceNav = false;

  constructor(opts: AuthorityOptions) {
    this.cacheEpoch = opts.cacheEpoch ?? null;
    this.recentFrom = opts.version ?? 0;
    this.room = { ...opts.room };
    this.access = normalizeAccess(structuredClone(opts.access));
    this.hooks = opts.hooks;
    this.assets = opts.assets;
    this.now = opts.now ?? Date.now;
    this.state = new SharedSubspaceState(opts.subspace, opts.version ?? 0);
    this.gifts = opts.hooks.gifts
      ? new RoomGifts(opts.hooks.gifts, {
          send: (userId, msg) => {
            const s = this.players.get(userId);
            if (s) this.send(s, msg);
          },
          nav: () => this.navGrid(),
          room: () => this.state.subspace.room,
          matia: (userId) => {
            const s = this.players.get(userId);
            if (!s?.info) return null;
            const p = s.state?.position;
            return p ? { x: p.x, z: p.z } : { x: this.state.subspace.spawn.x, z: this.state.subspace.spawn.y };
          },
          now: () => this.now(),
        })
      : null;
    // The room comes to life once whoever made it has wired it up (hooks, the first peer).
    queueMicrotask(() => this.start());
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

  /** Everyone inside but an invisible admin. */
  visiblePlayerIds(): string[] {
    return [...this.players.entries()].filter(([, s]) => !s.hidden).map(([id]) => id);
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
      asGuest: false,
      expectedUploads: new Set(),
      sentAssets: new Set(),
      serving: Promise.resolve(),
      queued: 0,
      receiver: new AssetReceiver((id) => session.expectedUploads.has(id), UPLOAD_BUFFER_BYTES),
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
      } else if (isMovePacket(data)) {
        const move = decodeMove(data);
        if (!move || move.playerId !== undefined) return this.strike(session);
        this.handle(session, { type: 'PLAYER_MOVE', s: move.s });
      } else {
        this.detach(this.handleChunk(session, data), 'asset upload');
      }
    };
    link.onClose = () => this.drop(session);
  }

  close(): void {
    this.closed = true;
    if (this.boardsTimer) clearTimeout(this.boardsTimer);
    this.boardsTimer = null;
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    this.waits = [];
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
  commit(op: WorldOp, pushed = false): void {
    const before = op.op === 'objectUpdate' ? this.state.getObject(op.object.id) : undefined;
    const v = this.state.commit(op);
    if (v === null) return;
    if (op.op === 'musicSet') this.endedVotes = null;
    // Furniture made, moved or taken away: the floor NPCs walk on is drawn again (an NPC's own step is not furniture).
    // A box being pushed tells it once it stops (see physics), not ten times a second while it slides.
    if (pushed) this.pushedSinceNav = true;
    else if (op.op === 'roomUpdate' || op.op === 'objectDelete' || ((op.op === 'objectCreate' || op.op === 'objectUpdate') && op.object.kind === 'spatial')) this.nav = null;
    // A change to a few fields of a big object goes out as just those fields.
    const msg = (before && op.op === 'objectUpdate' && objectPatch(before, op.object, v)) || opMessage(op, v);
    const text = JSON.stringify(msg);
    for (const s of this.players.values()) s.link.send(text);
    this.remember(v, text);
    // A leaderboard made, changed or taken away: counted again.
    if (((op.op === 'objectCreate' || op.op === 'objectUpdate') && op.object.kind !== 'group' && op.object.board) || (op.op === 'objectDelete' && this.boards[op.id])) this.scheduleBoards();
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

  /** The staff left this player a message: tell their tab to fetch it. */
  notifyPlayer(playerId: string): void {
    const s = this.players.get(playerId);
    if (s) this.send(s, { type: 'NOTICE' });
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

  /** Keeps an op message for clients coming back with a copy a few versions old. */
  private remember(version: number, text: string): void {
    if (!this.cacheEpoch) return;
    this.recent.push({ version, text });
    this.recentChars += text.length;
    while (this.recent.length > RECENT_OPS || (this.recentChars > RECENT_OPS_CHARS && this.recent.length > 1)) {
      const old = this.recent.shift()!;
      this.recentChars -= old.text.length;
      this.recentFrom = old.version;
    }
  }

  /**
   * The op messages that bring a client's cached copy (HELLO `cache`) up to now, or null when the
   * copy can't be used (another epoch, another room, too old, or newer than anything here).
   */
  private catchUp(cache: RoomCacheKey | undefined): string[] | null {
    if (!cache || !this.cacheEpoch || cache.epoch !== this.cacheEpoch || cache.id !== this.room.id) return null;
    const now = this.state.version;
    if (cache.version > now || cache.version < this.recentFrom) return null;
    const out = this.recent.filter((r) => r.version > cache.version).map((r) => r.text);
    // Every version in between must be there.
    return out.length === now - cache.version ? out : null;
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
    this.relayAbout(subject, JSON.stringify(msg));
  }

  /** broadcastAbout for a message already encoded (a binary move). */
  private relayAbout(subject: Session, data: string | ArrayBuffer): void {
    for (const s of this.players.values()) if (s !== subject && (!subject.hidden || this.seesHidden(s))) s.link.send(data);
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
        // An earned emote (the event's «Хлопушка») only from those who have it.
        if (s.emote && isEarnedEmote(s.emote) && !this.hooks.earnedEmotes?.(info.id).includes(s.emote)) s.emote = null;
        if (!this.isAdmin(session)) delete s.scale;
        // Only someone who may change the room is seen building it.
        if (s.activity === 'build' && !this.canEdit(session)) delete s.activity;
        // Only Lowerspace reaches past the void round a room.
        if (Math.abs(s.position.x) >= LIMITS.voidCoord || Math.abs(s.position.z) >= LIMITS.voidCoord) return;
        session.state = s;
        this.relayAbout(session, encodeMove(s, info.id));
        break;
      }
      case 'CHARACTER_DATA':
        session.character = this.allowedLook(msg.character, info.id, this.isAdmin(session));
        info.name = msg.character.name;
        info.characterId = msg.character.id;
        this.shareCharacter(session);
        break;
      case 'INTERACTION':
        this.interaction(session, info, msg.objectId, msg.trigger, msg.ruleId);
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
        const p = nearestInside(this.state.subspace.room, msg.spawn.x, msg.spawn.y);
        // The height stays in the room: under its ceiling, never below the floor.
        const h = msg.spawn.h === undefined ? undefined : Math.min(Math.max(0, msg.spawn.h), this.state.subspace.room.height);
        this.commit({ op: 'spawnSet', spawn: h ? { x: p.x, y: p.z, h } : { x: p.x, y: p.z } });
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
        const changed = vars[msg.name] !== msg.value;
        this.commit({ op: 'varSet', name: msg.name, value: msg.value });
        if (changed) this.varsChanged([{ scope: 'subspace', name: msg.name }], NOBODY, 0);
        break;
      }
      case 'VAR_DELETE':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        if (msg.name in this.state.subspace.variables) this.commit({ op: 'varDelete', name: msg.name });
        break;
      case 'VAR_DEFS':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        this.commit({ op: 'varDefsSet', defs: msg.defs });
        this.scheduleBoards();
        break;
      case 'ACHIEVEMENTS':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        this.collect(session, msg.achievements.flatMap((a) => [...(a.image ? [a.image] : []), ...(a.look ? windowLookAssetIds(a.look) : [])]));
        this.commit({ op: 'achievementsSet', achievements: msg.achievements });
        break;
      case 'WINDOW_LOOK':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        if (msg.look) this.collect(session, windowLookAssetIds(msg.look));
        this.commit({ op: 'windowLookSet', look: msg.look });
        break;
      case 'PLAYER_VAR_SET': {
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        const target = this.players.get(msg.playerId);
        if (!target?.info) return;
        const old = this.playerVars.get(this.varsKey(target))?.[msg.name];
        this.setPlayerVars(target, [[msg.name, msg.value]]);
        if (old !== msg.value) this.varsChanged([{ scope: 'player', name: msg.name, playerId: msg.playerId }], this.interactionPlayer(target, target.info), 0);
        break;
      }
      case 'PLAYER_VAR_RESET':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        this.resetPlayerVar(msg.name);
        break;
      case 'VAR_RENAME':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        this.renameVar(msg.scope, msg.from, msg.to);
        break;
      case 'PROMPT_ANSWER':
        this.answer(session, info, msg.id, msg.choice, msg.text);
        break;
      case 'DROP_ITEM': {
        // Off the top of a stack, one at a time.
        const held = this.heldItems.get(info.id);
        if (!held?.droppable) break;
        this.setItems([[info.id, fromStack(itemStack(held).slice(0, -1))]]);
        this.dropped(held.name, this.interactionPlayer(session, info));
        break;
      }
      case 'AS_GUEST':
        if (!this.canEdit(session)) return this.error(session, 'forbidden');
        this.playAsGuest(session, msg.on);
        break;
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
      case 'CERETEEL_CATCH': {
        const v = this.visit;
        if (!v || v.id !== msg.id || Date.now() > v.until || session.asGuest || v.caught.has(info.id)) return;
        v.caught.add(info.id);
        const badge = this.hooks.cereteelCatch?.(info.id);
        if (badge) this.send(session, { type: 'BADGE', badge });
        break;
      }
      case 'GIFT_CATCH':
        this.gifts?.catch(info.id, msg.id, session.asGuest || session.hidden);
        break;
      case 'LOWER_ENTER': {
        // Believed only from where the Матия was last seen in this room: as far out as the void takes her.
        const p = session.state?.position;
        if (!this.hooks.lowerPass || !p || session.hidden || !this.allow(session, 'interact')) return;
        if (distanceOutside(p.x, p.z, this.state.subspace.room) < LOWERSPACE.transfer - 1) return;
        this.hooks.lowerPass(info.id);
        this.send(session, { type: 'LOWER_PASS' });
        break;
      }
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
        for (const id of msg.ids) this.queueAsset(session, id);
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
    // Guessing the room's password: after a few wrong ones the account waits, and nothing more is checked for it.
    const tried = (this.wrongPasswords.get(member.id) ?? []).filter((t) => this.now() - t < PASSWORD_TRIES_MS);
    const guessing = (password: string, hash: string) => (tried.length >= PASSWORD_TRIES ? Promise.resolve(null) : this.hooks.verifyPassword(password, hash));
    let waits = false;
    const admission = passed
      ? ({ ok: true, role: roleOf(this.access, member) } as const)
      : await admit(this.access, member, msg.password, async (p, h) => {
          const ok = await guessing(p, h);
          waits = ok === null;
          return ok === true;
        }, this.ownerPresent());
    if (!this.sessions.has(session) || session.info) return;
    if (!admission.ok) {
      if (admission.code === 'wrongPassword' && !waits) {
        this.wrongPasswords.set(member.id, [...tried, this.now()]);
        // The list never outgrows the accounts that tried lately.
        if (this.wrongPasswords.size > 1000) for (const [id, list] of this.wrongPasswords) if (this.now() - list[list.length - 1]! >= PASSWORD_TRIES_MS) this.wrongPasswords.delete(id);
      }
      this.error(session, waits ? 'tooFast' : admission.code);
      return;
    }
    // The same person from another tab or device: the old one is told why it goes, so it leaves
    // instead of taking the link drop for a blip and rejoining (which would push this one out).
    if (this.players.has(member.id)) this.kick(member.id, 'elsewhere');
    if (this.players.size >= NET.maxPlayers && admission.role === 'guest') return this.error(session, 'roomFull');
    session.member = member;

    const info: PlayerInfo = { id: member.id, name: msg.character.name, username: member.username, role: admission.role, characterId: msg.character.id, ...(member.rank ? { rank: member.rank } : {}) };
    session.info = info;
    const character = this.allowedLook(msg.character, member.id, member.rank === 'admin');
    session.character = character;
    if (msg.hidden && this.isAdmin(session)) {
      session.hidden = true;
      info.hidden = true;
    }
    this.players.set(info.id, session);
    this.rememberName(info);
    // An invisible visit leaves no trace in the room's visitors either.
    if (!session.hidden) this.hooks.onMemberSeen?.({ id: info.id, username: info.username || info.name });

    this.sendRoomState(session, msg.cache);
    if (canManage(info.role)) this.sendSettings(session);
    if (this.heldItems.size) this.sendItems();
    if (!session.hidden) this.hooks.playerVars?.seen?.(info.id, info.name);
    if (Object.keys(this.boards).length) this.send(session, { type: 'BOARDS', boards: this.boards });
    this.detach(
      Promise.all([this.loadPlayerVars(session), this.loadAchievements(session)]).then(() => {
        this.scheduleBoards();
        // "Игрок вошёл" once the remembered variables are back, so the rules see them.
        if (!session.hidden && this.players.get(info.id) === session) this.comings('playerJoin', this.interactionPlayer(session, info));
      }),
      'player variables',
    );
    if (session.hidden) this.send(session, { type: 'ADMIN_STATE', hidden: true });
    // Maybe their New Year gift waits here (never for an invisible admin).
    if (!session.hidden) this.gifts?.join(info.id);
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
  /** A Матия as the room shows her: an admin-only temperament swapped for others, the колпак only on whom the server gave it. */
  private allowedLook(character: CharacterData, userId: string, admin: boolean): CharacterData {
    return kolpakAsAllowed(allowedCharacter(character, admin), !!this.hooks.ownsKolpak?.(userId));
  }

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

  private sendRoomState(session: Session, cache?: RoomCacheKey): void {
    if (!session.info) return;
    const players = [...this.players.values()]
      .filter((s) => s !== session && s.info && s.character && (!s.hidden || this.seesHidden(session)))
      .map((s) => ({ info: s.info!, character: s.character!, state: s.state }));
    // The client still has this room: the version of its copy, then what changed since (often nothing).
    const ops = this.catchUp(cache);
    this.send(session, {
      type: 'ROOM_STATE',
      room: this.room,
      selfId: session.info.id,
      version: ops ? cache!.version : this.state.version,
      ...(ops ? {} : { subspace: this.state.subspace as SubspaceData }),
      players,
      role: session.info.role,
      now: this.now(),
      ...(this.cacheEpoch ? { epoch: this.cacheEpoch } : {}),
    });
    for (const text of ops ?? []) session.link.send(text);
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
    if (patch.access === 'public' && this.access.access !== 'public' && this.hooks.restricted?.(this.access.ownerId, 'public')) return result('forbidden');
    if (patch.access) this.access.access = patch.access;
    if (patch.password !== undefined) this.access.passwordHash = patch.password ? await this.hooks.hashPassword(patch.password) : null;
    if (patch.whitelist) this.access.whitelist = await this.hooks.resolveMembers(patch.whitelist);
    if (patch.editors) this.access.editors = (await this.hooks.resolveMembers(patch.editors)).filter((m) => m.id !== this.access.ownerId);
    if (patch.crew) this.access.crew = await this.hooks.resolveMembers(patch.crew);
    if (patch.openWhenAway !== undefined) this.access.openWhenAway = patch.openWhenAway;
    if (patch.chatEnabled !== undefined) this.access.chatEnabled = patch.chatEnabled;
    if (patch.guestbookEnabled !== undefined) this.access.guestbookEnabled = patch.guestbookEnabled;
    if (patch.adult !== undefined && patch.adult !== this.access.adult) {
      const staff = !!session.member?.staff;
      // The mark the site's staff put is theirs to take off.
      if (!patch.adult && this.access.adultByStaff && !staff) return result('forbidden');
      this.access.adult = patch.adult;
      this.access.adultByStaff = patch.adult && staff;
    }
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
        if (cmd.on) this.gifts?.drop(info.id);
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
      case 'summon':
        this.hooks.log?.(`@${info.username || info.name} summons Церетэл`);
        return this.cereteelVisit();
    }
  }

  /**
   * Церетэл drops in (the half-hourly roll's hit, or the admin's /summon): a random spot of the
   * room, a step in from the walls, at a random height.
   */
  cereteelVisit(): void {
    // Anywhere on the floor (every cell of a room drawn from cells, by its area), half a metre in from the walls.
    const at = randomInside(this.state.subspace.room, 0.5);
    this.hooks.log?.('Церетэл drops in');
    const id = Math.random().toString(36).slice(2, 12);
    // He is in the room about 8 s (cereteelDropIn); a click a little after still counts.
    this.visit = { id, until: Date.now() + CERETEEL_CATCH_MS, caught: new Set() };
    this.broadcast({ type: 'CERETEEL_VISIT', id, x: at.x, z: at.z, lift: Math.random() });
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

  /** Whether this account said exactly this in the room's chat within the last CHAT_MEMORY_MS. */
  saidLately(authorId: string, text: string): boolean {
    const want = text.replace(/\s+/g, ' ').trim();
    return this.said.some((l) => l.authorId === authorId && l.text === want && this.now() - l.at < CHAT_MEMORY_MS);
  }

  // ── chat ────────────────────────────────────────────────────
  private chat(session: Session, info: PlayerInfo, raw: string): void {
    if (!this.access.chatEnabled && !this.manages(session)) return this.error(session, 'chatOff');
    if (isMuted(this.access, info.id)) return this.error(session, 'muted');
    const staffMute = this.hooks.staffMute?.(info.id);
    if (staffMute) return this.send(session, { type: 'STAFF_MUTED', until: staffMute.until, reason: staffMute.reason });
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxChat);
    if (!text) return;
    const t = this.now();
    if (session.limits.check('chat', t) !== 'ok') return this.error(session, 'tooFast');
    // Not stored anywhere: whoever is in the room sees it, like a real conversation. (Kept in memory for half an hour, for complaints.)
    this.said = [...this.said.filter((l) => t - l.at < CHAT_MEMORY_MS).slice(-(CHAT_MEMORY_LINES - 1)), { authorId: info.id, text, at: t }];
    this.broadcast({ type: 'CHAT', message: { id: `c${t.toString(36)}${Math.random().toString(36).slice(2, 6)}`, from: { id: info.id, name: info.name, username: info.username }, text, at: t } });
    this.chatRules(session, info, text);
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
    if (this.hooks.restricted?.(info.id, 'guestbook') || (draft.drawing && this.hooks.restricted?.(info.id, 'drawings'))) return result('forbidden');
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
  private interaction(session: Session, info: PlayerInfo, objectId: string, trigger: PlayerTrigger, ruleId?: string): void {
    if (session.limits.check('interact', this.now()) !== 'ok') return;
    const object = this.state.getObject(objectId);
    if (!object) return;
    const player = this.interactionPlayer(session, info);
    if (!this.within(object, trigger, ruleId, player)) {
      // Not believed: a lagging position, or a forged "pressed E at the till" from across the room.
      this.sendLog([{ objectId, ruleId: ruleId ?? null, outcome: 'far', trigger, playerId: info.id, depth: 0 }]);
      return;
    }
    const result = runLogic(this.world(), [{ objectId, trigger, ...(ruleId ? { ruleId } : {}), player, depth: 0 }], this.clock());
    this.apply(result, player);
    if (object.kind === 'npc' && (trigger === 'click' || trigger === 'interact')) this.hearNpc(objectId, { type: trigger, playerId: info.id });
  }

  /** Something an NPC's logic may take an arrow on: heard now, acted on at its next step. */
  private hearNpc(objectId: string, e: BrainEvent): void {
    const list = this.npcHeard.get(objectId) ?? [];
    if (list.length < 16) list.push(e);
    this.npcHeard.set(objectId, list);
  }

  /** Every NPC's own logic, one step: arrows taken, walks set off, poses held, a state's steps run. */
  private brains(now: number): void {
    const objects = this.state.subspace.objects;
    if (!objects.some((o) => o.kind === 'npc')) return;
    const players = [...this.players.values()].filter((s) => s.state && s.info && !s.hidden).map((s) => ({ id: s.info!.id, x: s.state!.position.x, y: s.state!.position.y, z: s.state!.position.z }));
    const defs = new Map((this.state.subspace.varDefs ?? []).map((d) => [defKey(d.scope, d.name), d]));
    const world: BrainWorld = { now, room: this.state.subspace.room, objects, vars: this.state.subspace.variables, players, playerVars: (id) => this.world().playerVars!(id), defs, nav: () => this.navGrid() };
    for (const o of objects) {
      if (o.kind !== 'npc' || !o.enabled) continue;
      const heard = this.npcHeard.get(o.id) ?? [];
      this.npcHeard.delete(o.id);
      const step = stepNpc(o, world, heard);
      const by = step.entered?.playerId ?? step.object?.npc.live?.by ?? null;
      const player = (by ? this.playerById(by) : undefined) ?? NOBODY;
      if (step.object) {
        this.commit({ op: 'objectUpdate', object: step.object });
        this.trackWalk(step.object, player);
      }
      for (const fx of step.fx) this.routeFx(fx);
      if (step.entered?.actions.length) {
        this.apply(runSteps(this.world(), o.id, `npc:${o.id}`, `npc:${step.entered.state.id}`, step.entered.actions, player, this.clock()), player);
      }
    }
  }

  /**
   * Whether the player could have set this trigger off from where the authority last saw them.
   * The client detects clicks, keys, contacts and zones; the authority only checks the distance.
   */
  private within(object: SubspaceObject, trigger: PlayerTrigger, ruleId: string | undefined, player: InteractionPlayer): boolean {
    const p = objectFloorPosition(object, this.state.subspace.room, this.now());
    const dx = player.position.x - p.x;
    const dz = player.position.z - p.z;
    const d = Math.hypot(dx, dz);
    // E reaches in 3D: across the floor joined with the gap in height between her body and the object.
    const reach = Math.hypot(d, heightGap(object, this.state.subspace.room, player.position.y, this.now()));
    switch (trigger) {
      case 'click':
        return d <= CLICK_REACH;
      case 'interact':
        return reach <= MOVEMENT.interactRadius + REACH_SLACK;
      case 'touch':
        return object.kind !== 'group' && d <= (Math.max(object.size.w, object.size.h) * object.scale) / 2 + REACH_SLACK;
      case 'zone': {
        const rule = object.rules.find((r) => r.id === ruleId);
        if (rule?.trigger.type !== 'zone') return false;
        const zone = rule.trigger;
        const dy = player.position.y - zoneBase(object);
        return zone.edge === 'in' ? inZone(zone, dx, dz, REACH_SLACK, dy) : !inZone(zone, dx, dz, -REACH_SLACK, dy);
      }
      case 'useItem':
        // E with a thing in hand: only with something in it, and close enough to press E.
        return !!player.item && reach <= MOVEMENT.interactRadius + REACH_SLACK;
    }
  }

  private world(): LogicWorld {
    const s = this.state.subspace;
    return {
      objects: s.objects,
      room: s.room,
      vars: s.variables,
      ambience: s.ambience,
      defs: s.varDefs ?? [],
      playerVars: (id) => {
        const session = this.players.get(id);
        return (session?.info ? this.playerVars.get(this.varsKey(session)) : this.playerVars.get(id)) ?? {};
      },
      spawn: s.spawn,
    };
  }

  /** Cooldowns, pauses, everyone inside and what is left of this second's action budget. */
  private clock(): LogicClock {
    const second = Math.floor(this.now() / 1000);
    if (second !== this.budget.second) {
      this.budget.second = second;
      this.budget.spent = 0;
    }
    const players = [...this.players.values()].filter((s) => s.info).map((s) => this.interactionPlayer(s, s.info!));
    return {
      now: this.now() / 1000,
      clock: this.now(),
      cooldowns: this.cooldowns,
      paused: new Set(this.waits.map((w) => w.chain.key)),
      players,
      budget: Math.max(0, ROOM_ACTIONS_PER_SECOND - this.budget.spent),
    };
  }

  private interactionPlayer(session: Session, info: PlayerInfo): InteractionPlayer {
    const st = session.state;
    const speed = st ? Math.hypot(st.velocity.x, st.velocity.z) : 0;
    const spawn = this.state.subspace.spawn;
    return {
      id: info.id,
      position: st?.position ?? { x: spawn.x, y: spawn.h ?? 0, z: spawn.y },
      moving: speed > 0.2,
      isOwner: canManage(info.role) && !session.asGuest,
      item: this.heldItems.get(info.id) ?? null,
      isCrew: this.access.crew.some((m) => m.id === info.id),
      username: info.username,
      name: info.name,
      achievements: [...(this.earned.get(this.varsKey(session)) ?? [])],
    };
  }

  private apply(result: InteractionResult, player: InteractionPlayer): void {
    this.budget.spent += result.spent;
    const changed = this.changedVars(result);
    for (const op of result.ops) this.commit(op);
    if (result.cancels.length) this.cancelWaits(new Set(result.cancels), player);
    for (const fx of result.fx) this.routeFx(fx);
    for (const chain of result.paused) this.resumeLater(chain, player);
    const changes = new Map<string, [string, VarValue][]>();
    for (const c of result.playerVars) changes.set(c.playerId, [...(changes.get(c.playerId) ?? []), [c.name, c.value]]);
    for (const [id, list] of changes) {
      const s = this.players.get(id);
      if (s?.info) this.setPlayerVars(s, list);
    }
    for (const p of result.prompts) this.openPrompt(p);
    for (const { playerId, spawn } of result.ownSpawns) this.setOwnSpawn(playerId, spawn);
    if (result.items.length) this.setItems(result.items.map((c) => [c.playerId, c.item]));
    if (result.achievements.length) this.grantAchievements(result.achievements);
    for (const id of result.deletes) {
      const o = this.state.getObject(id);
      if (o && o.kind !== 'group' && o.temp) this.commit({ op: 'objectDelete', id });
    }
    for (const s of result.spawns) this.spawnCopy(s);
    for (const s of result.npcSignals) this.hearNpc(s.objectId, { type: 'signal', name: s.name, playerId: s.playerId });
    for (const g of result.npcGoto) this.hearNpc(g.objectId, { type: 'goto', name: g.state, playerId: g.playerId });
    // A walk started: its end is put on the room's clock.
    for (const op of result.ops) if (op.op === 'objectUpdate') this.trackWalk(op.object, player);
    this.sendLog(result.log);
    this.sendWaits();
    const depth = Math.max(0, ...result.log.map((l) => l.depth)) + 1;
    if (changed.length) this.varsChanged(changed, player, depth);
  }

  /** The editor's log: what the rules did, to whoever may change them. */
  private sendLog(entries: LogEntry[]): void {
    if (!entries.length) return;
    const text = JSON.stringify({ type: 'LOGIC_LOG', at: this.now(), entries: entries.slice(0, LOG_BATCH) } satisfies ServerMessage);
    for (const s of this.players.values()) if (this.canEdit(s)) s.link.send(text);
  }

  /** Queues the rest of a paused rule for the room's clock. */
  private resumeLater(chain: PausedChain, player: InteractionPlayer): void {
    this.waits.push({ at: this.now() + chain.delay * 1000, chain, player });
  }

  /** Runs the rest of a paused rule — unless its object is gone by then. */
  private resume(wait: Wait): void {
    const { chain, player } = wait;
    if (!this.state.getObject(chain.objectId)) return;
    // A player who stayed is seen where they are now; one who left, where they last were.
    const session = player.id ? this.players.get(player.id) : undefined;
    const now = session?.info ? this.interactionPlayer(session, session.info) : player;
    this.apply(continueLogic(this.world(), chain, now, this.clock()), now);
  }

  /** "Остановить ожидания": the pauses of these objects' rules are dropped, and the log says so. */
  private cancelWaits(objectIds: Set<string>, player: InteractionPlayer): void {
    const gone = this.waits.filter((w) => objectIds.has(w.chain.objectId));
    if (!gone.length) return;
    this.waits = this.waits.filter((w) => !objectIds.has(w.chain.objectId));
    this.sendLog(gone.map((w) => ({ objectId: w.chain.objectId, ruleId: w.chain.ruleId, outcome: 'cancelled' as const, trigger: 'signal' as const, playerId: player.id, depth: w.chain.depth })));
  }

  /** Editors see what the rules are waiting for, and how long is left. */
  private sendWaits(): void {
    const waits = this.waits.map((w) => ({ objectId: w.chain.objectId, ruleId: w.chain.ruleId, at: Math.round(w.at) }));
    const key = JSON.stringify(waits);
    if (key === this.waitsShown) return;
    this.waitsShown = key;
    const text = JSON.stringify({ type: 'LOGIC_WAITS', waits: waits.slice(0, LOG_BATCH) } satisfies ServerMessage);
    for (const s of this.players.values()) if (this.canEdit(s)) s.link.send(text);
  }

  // ── the room's clock ────────────────────────────────────────

  /**
   * The room came to life: what it was waiting for while asleep goes on (whatever fell due in
   * the meantime, at once), "в чч:мм" rules whose time passed while it slept fire once, and the
   * "Комната ожила" rules run.
   */
  private start(): void {
    if (this.ticker) return;
    const now = this.now();
    const sleep = this.state.subspace.logic;
    if (sleep) {
      for (const w of sleep.waits) {
        const { at, player, ...chain } = w;
        this.waits.push({ at, chain: { ...chain, delay: 0 }, player });
      }
      this.commit({ op: 'logicSet', logic: null });
    }
    const events: LogicEvent[] = [];
    for (const object of this.state.subspace.objects) {
      for (const rule of object.rules) {
        if (!rule.enabled) continue;
        const t = rule.trigger;
        if (t.type === 'roomStart') events.push({ objectId: object.id, trigger: 'roomStart', ruleId: rule.id, player: NOBODY, depth: 0 });
        if (t.type === 'clock') {
          const key = `${object.id}:${rule.id}`;
          const last = lastClockTime(now, t.hour, t.minute);
          if (sleep && last > sleep.savedAt) events.push({ objectId: object.id, trigger: 'clock', ruleId: rule.id, player: NOBODY, depth: 0 });
          // Looked at from now on: a time already past (fired just now, or before the room fell asleep) is not fired again.
          this.clockSeen.set(key, { at: `${t.hour}:${t.minute}`, checked: now });
        }
      }
    }
    // Copies are never kept: any left from before (a crash before the room could sleep) go.
    this.dropCopies(() => true);
    // Walks in progress go on (a finished one ends at once on the next tick).
    for (const o of this.state.subspace.objects) this.trackWalk(o, NOBODY);
    if (events.length) this.apply(runLogic(this.world(), events, this.clock()), NOBODY);
    this.ticker = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  /** The room goes to sleep (unloaded): what the rules wait for is kept in the world for its waking. */
  suspend(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    const waits = this.waits.slice(0, LIMITS.maxSleepingWaits).map((w) => ({ at: w.at, key: w.chain.key, ruleId: w.chain.ruleId, objectId: w.chain.objectId, actions: w.chain.actions, depth: w.chain.depth, player: w.player }));
    this.waits = [];
    this.dropCopies(() => true);
    this.commit({ op: 'logicSet', logic: { savedAt: this.now(), waits } });
  }

  /** Removes the temporary copies `which` picks. */
  private dropCopies(which: (o: ThingObject) => boolean): void {
    for (const o of [...this.state.subspace.objects]) if (o.kind !== 'group' && o.temp && which(o)) this.commit({ op: 'objectDelete', id: o.id });
  }

  /** The room holds as many NPCs as it may (LIMITS.maxNpcs). */
  private npcsFull(): boolean {
    return npcCount(this.state.subspace.objects) >= LIMITS.maxNpcs;
  }

  /** A rule's copy of an object, at its point, for its minutes (never more than LIMITS.maxCopies at once). */
  private spawnCopy(s: Spawn): void {
    const template = this.state.getObject(s.template);
    if (!template || template.kind === 'group') return;
    const objects = this.state.subspace.objects;
    const things = objects.filter((o): o is ThingObject => o.kind !== 'group');
    if (things.filter((o) => o.temp).length >= LIMITS.maxCopies || things.length >= LIMITS.maxObjects || (template.kind === 'npc' && this.npcsFull())) {
      this.sendLog([{ objectId: template.id, ruleId: null, outcome: 'budget', trigger: 'signal', playerId: '', depth: 0 }]);
      return;
    }
    const copy = structuredClone(template);
    copy.id = `o_${(++this.copySeq).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    copy.visible = true;
    copy.temp = { until: this.now() + s.minutes * 60_000, from: template.id };
    delete copy.parent;
    if (copy.kind !== 'wall') copy.position = { ...s.at };
    else copy.local = { x: copy.local.x + s.at.x, y: copy.local.y + s.at.y };
    this.commit({ op: 'objectCreate', object: copy });
  }

  /** Puts a walk that ends by itself on the clock (and forgets one that was replaced). */
  private trackWalk(o: SubspaceObject, player: InteractionPlayer): void {
    if (o.kind === 'wall' || o.kind === 'group' || !o.path || o.path.loop) return;
    const start = o.path.start;
    if (this.arrivals.some((a) => a.objectId === o.id && a.start === start)) return;
    this.arrivals = this.arrivals.filter((a) => a.objectId !== o.id);
    this.arrivals.push({ objectId: o.id, start, at: start + pathDuration(o.path), player });
  }

  /** Walks that reached their end: the object stands at the last point, and its "Дошёл" rules run. */
  private arrive(now: number): void {
    const due = this.arrivals.filter((a) => a.at <= now);
    if (!due.length) return;
    this.arrivals = this.arrivals.filter((a) => a.at > now);
    const events: LogicEvent[] = [];
    for (const a of due) {
      const o = this.state.getObject(a.objectId);
      // A walk on hold (an NPC waiting for someone) is put on the clock again when it goes on.
      if (!o || o.kind === 'wall' || o.kind === 'group' || o.path?.start !== a.start || o.path.pausedAt !== undefined) continue;
      const end = o.path.points[o.path.points.length - 1]!;
      const done = { ...o, position: { ...o.position, x: end.x, z: end.z } };
      delete done.path;
      this.commit({ op: 'objectUpdate', object: done });
      for (const rule of done.rules) if (rule.enabled && rule.trigger.type === 'arrived') events.push({ objectId: done.id, trigger: 'arrived', ruleId: rule.id, player: a.player, depth: 0 });
    }
    if (events.length) this.apply(runLogic(this.world(), events, this.clock()), NOBODY);
  }

  private navGrid(): NavGrid {
    return (this.nav ??= buildNavGrid(this.state.subspace.room, this.state.subspace.objects));
  }

  /**
   * NPCs on a walk among Матии and each other: one stops for whoever stands right in its way and
   * goes on when they step aside; after NPC_PATIENCE it walks around them. A table moved onto its
   * way sends it around that too.
   */
  private traffic(now: number): void {
    const objects = this.state.subspace.objects;
    const shown = byId(objects);
    const walking = objects.filter((o) => o.kind === 'npc' && o.path && shownIn(o, shown) && (o.path.loop || o.path.pausedAt !== undefined || now < o.path.start + pathDuration(o.path)));
    if (!walking.length) return;
    const fresh = this.nav === null;
    const grid = this.navGrid();
    const players = [...this.players.values()].filter((s) => s.state && !s.hidden).map((s) => ({ x: s.state!.position.x, z: s.state!.position.z }));
    const npcAt = (o: SubspaceObject) => (o.kind !== 'wall' && o.kind !== 'group' && o.path ? pathAt(o.path, now) : objectFloorPosition(o, this.state.subspace.room, now));
    for (const o of walking) {
      if (o.kind !== 'npc' || !o.path || o.npc.live?.talk) continue;
      const others = [...players, ...objects.filter((n) => n.kind === 'npc' && n.id !== o.id && shownIn(n, shown)).map(npcAt)];
      const path = o.path;
      const blocked = blockedAhead(path, now, others);
      let next: typeof path | null = null;
      if (path.pausedAt === undefined) {
        if (blocked) next = paused(path, now);
        else if (fresh && !stillClear(grid, path, now)) next = rerouted(grid, path, now, LIMITS.maxPathPoints);
      } else if (!blocked) {
        next = resumed(path, now);
      } else if (now - path.pausedAt >= NPC_PATIENCE && now - (this.detourTried.get(o.id) ?? 0) >= 1000) {
        this.detourTried.set(o.id, now);
        const around = buildNavGrid(this.state.subspace.room, objects, others.map((p) => ({ x: p.x, z: p.z, r: BLOCKER_RADIUS })));
        next = rerouted(around, path, now, LIMITS.maxPathPoints);
        if (!next && !path.loop) {
          // Someone stands on the very end of it: it stops where it is, as near as it gets.
          const end = path.points[path.points.length - 1]!;
          const p = pathAt(path, now);
          if (Math.hypot(end.x - p.x, end.z - p.z) < 1.5) next = { points: [{ x: p.x, z: p.z }], start: now, speed: path.speed, loop: false };
        }
      }
      if (!next) continue;
      const player = this.arrivals.find((a) => a.objectId === o.id)?.player ?? NOBODY;
      const moved = { ...o, path: next };
      this.commit({ op: 'objectUpdate', object: moved });
      if (next.pausedAt === undefined) this.detourTried.delete(o.id);
      this.trackWalk(moved, player);
    }
  }

  /**
   * Things Матии walk into are pushed: away from the Матия, as fast as it walks. A light one rolls
   * on and slows down, a heavy one stops as soon as it is let go; both bounce off the walls
   * and off each other (model/pushSim.ts).
   */
  private physics(now: number): void {
    const dt = Math.min(0.25, Math.max(0, (now - (this.lastTick || now)) / 1000));
    this.lastTick = now;
    if (dt <= 0) return;
    const room = this.state.subspace.room;
    const box = shapeOf(room).box;
    const bodies = [...this.players.values()].filter((s) => s.state && !s.hidden).map((s) => s.state!);
    const things: { o: SpatialObject; body: PushedBody }[] = [];
    for (const o of this.state.subspace.objects) {
      if (o.kind !== 'spatial' || !o.push || o.path) continue;
      // Its collider as the editor shows it, whether or not it blocks anything just now.
      const solids = objectColliders({ ...o, push: undefined, visible: true, collision: { ...o.collision, enabled: true } });
      if (!solids.length) continue;
      const v = this.pushes.get(o.id) ?? { vx: 0, vz: 0 };
      const heavy = o.push.weight === 'heavy';
      if (heavy) {
        v.vx = 0;
        v.vz = 0;
      }
      // With no collider switched on, or hidden, a Матия can still push it, but other things pass it.
      const body: PushedBody = { x: o.position.x, z: o.position.z, vx: 0, vz: 0, parts: partsOf(solids, o.position.x, o.position.z), solid: o.collision.enabled && o.visible, heavy, active: false };
      const half = Math.max(...solids.map((c) => Math.min(c.maxX - c.minX, c.maxZ - c.minZ))) / 2;
      for (const b of bodies) {
        const hit = touch(body, b.position.x, b.position.z, PUSH_BODY);
        if (!hit) continue;
        // Out of the Матия's way, at least as fast as it walks into it.
        const speed = Math.max(PUSH_MIN_SPEED, Math.hypot(b.velocity.x, b.velocity.z)) * (heavy ? 1 : PUSH_KICK);
        const k = heavy ? 1 : (PUSH_BODY - hit.gap) / (PUSH_BODY + half) + 0.5;
        v.vx += hit.nx * speed * k;
        v.vz += hit.nz * speed * k;
      }
      const sp = Math.hypot(v.vx, v.vz);
      if (sp > PUSH_MAX_SPEED) {
        v.vx *= PUSH_MAX_SPEED / sp;
        v.vz *= PUSH_MAX_SPEED / sp;
      }
      if (sp >= 0.02) Object.assign(body, { vx: v.vx, vz: v.vz, active: true });
      things.push({ o, body });
    }
    // The walls of a cut-out corner or a hole count too.
    stepPushed(
      things.map((t) => t.body),
      dt,
      { ...box, walls: partsOf(innerWalls(room), 0, 0) },
      PUSH_BOUNCE,
    );
    for (const { o, body } of things) {
      if (!body.active) {
        this.pushes.delete(o.id);
        continue;
      }
      if (!body.heavy) {
        const f = Math.exp(-PUSH_FRICTION * dt);
        body.vx *= f;
        body.vz *= f;
      }
      // A heavy thing keeps no speed of its own: knocked aside, it stays where it got to.
      if (!body.heavy && Math.hypot(body.vx, body.vz) >= 0.02) this.pushes.set(o.id, { vx: body.vx, vz: body.vz });
      else this.pushes.delete(o.id);
      const position = { ...o.position, x: Math.round(body.x * 1000) / 1000, z: Math.round(body.z * 1000) / 1000 };
      if (position.x === o.position.x && position.z === o.position.z) continue;
      const moved = { ...o, position };
      delete moved.glide;
      this.commit({ op: 'objectUpdate', object: moved }, true);
    }
    // Everything pushed has come to rest: now the NPC floor is drawn again, once.
    if (this.pushedSinceNav && ![...this.pushes.keys()].some((id) => this.state.getObject(id))) {
      this.pushedSinceNav = false;
      this.nav = null;
    }
  }

  /** Puts things in hands or takes them out, and tells everyone (the hands are seen by all). */
  private setItems(changes: [string, HeldItem | null][]): void {
    for (const [id, item] of changes) {
      if (item) this.heldItems.set(id, item);
      else this.heldItems.delete(id);
    }
    this.sendItems();
  }

  private sendItems(): void {
    const items: Record<string, HeldItem> = {};
    for (const [id, item] of this.heldItems) if (this.players.has(id)) items[id] = item;
    // An invisible admin's hand is seen only by staff, like the admin.
    const open: Record<string, HeldItem> = {};
    for (const [id, item] of Object.entries(items)) if (!this.players.get(id)?.hidden) open[id] = item;
    const all = JSON.stringify({ type: 'PLAYER_ITEMS', items } satisfies ServerMessage);
    const seen = JSON.stringify({ type: 'PLAYER_ITEMS', items: open } satisfies ServerMessage);
    for (const s of this.players.values()) s.link.send(this.seesHidden(s) ? all : seen);
  }

  private tick(): void {
    const now = this.now();
    this.dropCopies((o) => o.temp!.until <= now);
    this.arrive(now);
    this.talkReach();
    this.brains(now);
    this.gifts?.tick(TICK_MS / 1000);
    this.traffic(now);
    this.physics(now);
    // Pauses that are over, oldest first (one may queue another: that one waits for the next tick).
    const due = this.waits.filter((w) => w.at <= now).sort((a, b) => a.at - b.at);
    if (due.length) {
      this.waits = this.waits.filter((w) => w.at > now);
      for (const w of due) this.resume(w);
    }
    const events: LogicEvent[] = [];
    const live = new Set<string>();
    const liveClocks = new Set<string>();
    for (const object of this.state.subspace.objects) {
      for (const rule of object.rules) {
        if (!rule.enabled) continue;
        const t = rule.trigger;
        let key = `${object.id}:${rule.id}`;
        if (t.type === 'every') {
          // Another period is another timer: a rule changed from an hour to ten seconds does not wait out the hour.
          key = `${key}@${t.seconds}`;
          live.add(key);
          const next = this.everyNext.get(key);
          if (next === undefined) this.everyNext.set(key, now + t.seconds * 1000);
          else if (now >= next) {
            // Fallen behind (the clock jumped): the next one is a whole period from now, not at once again.
            const after = next + t.seconds * 1000;
            this.everyNext.set(key, after > now ? after : now + t.seconds * 1000);
            // Nobody sets a timer off: a rule about players runs for each one inside (for nobody if the room is empty).
            const who = needsPlayer(rule) ? (this.clock().players ?? []).filter((p) => !this.players.get(p.id)?.hidden) : [];
            for (const player of who.length ? who : [NOBODY]) events.push({ objectId: object.id, trigger: 'every', ruleId: rule.id, player, depth: 0 });
          }
        } else if (t.type === 'clock') {
          liveClocks.add(key);
          const at = `${t.hour}:${t.minute}`;
          const seen = this.clockSeen.get(key);
          const last = lastClockTime(now, t.hour, t.minute);
          if (!seen || seen.at !== at || seen.checked > now) this.clockSeen.set(key, { at, checked: now });
          else {
            if (last > seen.checked) events.push({ objectId: object.id, trigger: 'clock', ruleId: rule.id, player: NOBODY, depth: 0 });
            seen.checked = now;
          }
        }
      }
    }
    for (const key of this.everyNext.keys()) if (!live.has(key)) this.everyNext.delete(key);
    for (const key of this.clockSeen.keys()) if (!liveClocks.has(key)) this.clockSeen.delete(key);
    if (events.length) this.apply(runLogic(this.world(), events, this.clock()), NOBODY);
    this.sendWaits();
  }

  /** Rules about players coming and going: `player` is who came or went. */
  private comings(trigger: 'playerJoin' | 'playerLeave', player: InteractionPlayer): void {
    const events: LogicEvent[] = [];
    for (const object of this.state.subspace.objects) {
      for (const rule of object.rules) if (rule.enabled && rule.trigger.type === trigger) events.push({ objectId: object.id, trigger, ruleId: rule.id, player, depth: 0 });
    }
    if (events.length) this.apply(runLogic(this.world(), events, this.clock()), player);
  }

  /** Rules about a thing thrown away: `player` threw `item` (the top of their stack). */
  private dropped(item: string, player: InteractionPlayer): void {
    const events: LogicEvent[] = [];
    for (const object of this.state.subspace.objects) {
      for (const rule of object.rules) {
        const t = rule.trigger;
        if (rule.enabled && t.type === 'itemDropped' && (!t.item.trim() || t.item.trim() === item)) events.push({ objectId: object.id, trigger: 'itemDropped', ruleId: rule.id, player, depth: 0 });
      }
    }
    if (events.length) this.apply(runLogic(this.world(), events, this.clock()), player);
  }

  /** The variables a run is about to change (before its ops are committed), for "Переменная изменилась". */
  private changedVars(result: InteractionResult): VarChange[] {
    const out: VarChange[] = [];
    for (const op of result.ops) {
      if (op.op === 'varSet' && this.state.subspace.variables[op.name] !== op.value) out.push({ scope: 'subspace', name: op.name });
      if (op.op === 'objectUpdate') {
        const before = this.state.getObject(op.object.id)?.localVars ?? {};
        const after = op.object.localVars;
        for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) if (before[name] !== after[name]) out.push({ scope: 'local', name, objectId: op.object.id });
      }
    }
    for (const c of result.playerVars) {
      const session = this.players.get(c.playerId);
      const old = session?.info ? this.playerVars.get(this.varsKey(session))?.[c.name] : undefined;
      if (old !== c.value) out.push({ scope: 'player', name: c.name, playerId: c.playerId });
    }
    return out;
  }

  /** Sets off the "Переменная изменилась" rules for these changes, one level deeper than what changed them. */
  private varsChanged(changes: VarChange[], player: InteractionPlayer, depth: number): void {
    const events: LogicEvent[] = [];
    for (const object of this.state.subspace.objects) {
      for (const rule of object.rules) {
        const t = rule.trigger;
        if (!rule.enabled || t.type !== 'varChanged') continue;
        for (const c of changes) {
          if (c.scope !== t.scope || c.name !== t.name) continue;
          if (c.scope === 'local' && c.objectId !== object.id) continue;
          const who = c.scope === 'player' ? this.playerById(c.playerId!) ?? player : player;
          events.push({ objectId: object.id, trigger: 'varChanged', ruleId: rule.id, player: who, depth });
          break;
        }
      }
    }
    if (events.length) this.apply(runLogic(this.world(), events, this.clock()), player);
  }

  private playerById(id: string): InteractionPlayer | undefined {
    const s = this.players.get(id);
    return s?.info ? this.interactionPlayer(s, s.info) : undefined;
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

  /**
   * Whether an object made or changed keeps the room's tree sound: no more groups than the room may
   * hold, a group stays a group (and an object an object), and its `parent` is a group it can go into.
   */
  private fitsTree(object: SubspaceObject, creating: boolean): boolean {
    const objects = this.state.subspace.objects;
    const was = this.state.getObject(object.id);
    if (creating && object.kind === 'group' && objects.filter((o) => o.kind === 'group').length >= LIMITS.maxGroups) return false;
    if (was && (was.kind === 'group') !== (object.kind === 'group')) return false;
    if (!object.parent) return true;
    const into = this.state.getObject(object.parent);
    // The whole room: a group moving into one of its own groups must be seen around that group.
    return !!into && into.kind === 'group' && canNest(object, into, objects);
  }

  private edit(session: Session, msg: Extract<ClientMessage, { type: 'OBJECT_CREATE' | 'OBJECT_UPDATE' | 'OBJECT_DELETE' | 'OBJECT_MOVE' | 'ROOM_UPDATE' }>): void {
    if (!this.canEdit(session)) return this.error(session, 'forbidden');
    if ((msg.type === 'OBJECT_CREATE' || msg.type === 'OBJECT_UPDATE') && msg.object.kind === 'npc' && this.state.getObject(msg.object.id)?.kind !== 'npc' && this.npcsFull()) {
      return this.error(session, 'invalid');
    }
    if ((msg.type === 'OBJECT_CREATE' || msg.type === 'OBJECT_UPDATE') && !this.fitsTree(msg.object, msg.type === 'OBJECT_CREATE')) return this.error(session, 'invalid');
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
      case 'OBJECT_DELETE': {
        // A group going: whatever is still inside it goes up to the group around it, never left naming a group that is gone.
        const gone = this.state.getObject(msg.id);
        if (gone?.kind === 'group') {
          for (const c of childrenOf(gone.id, this.state.subspace.objects)) {
            const up = { ...c };
            if (gone.parent) up.parent = gone.parent;
            else delete up.parent;
            this.commit({ op: 'objectUpdate', object: up });
          }
        }
        op = { op: 'objectDelete', id: msg.id };
        break;
      }
      case 'OBJECT_MOVE':
        op = { op: 'objectMove', id: msg.id, index: msg.index };
        break;
      case 'ROOM_UPDATE': {
        // A floor plan must be one piece; its width and depth are worked out from the cells, whatever was sent.
        const room = checkedRoom(msg.room);
        if (!room) return this.error(session, 'invalid');
        const s = this.state.subspace;
        // What stood on cells that are gone moves to the nearest floor that stays, posters follow their side.
        const moved = adaptToRoom(s.objects, s.spawn, s.room, room);
        this.commit({ op: 'roomUpdate', name: msg.name, room });
        for (const object of moved.objects) this.commit({ op: 'objectUpdate', object });
        if (moved.spawn) this.commit({ op: 'spawnSet', spawn: moved.spawn });
        return;
      }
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

  /**
   * Sends a file to a peer after the ones it asked for before: one file of a peer is in memory at a
   * time, however many it asks for (each is read whole, and waits while the peer's buffer is full).
   */
  private queueAsset(session: Session, id: string): void {
    if (session.queued >= ASSET_QUEUE_MAX) return this.send(session, { type: 'ASSET_MISSING', id });
    session.queued += 1;
    session.serving = session.serving
      .then(() => (this.sessions.has(session) ? this.serveAsset(session, id) : undefined))
      .catch((err: unknown) => this.hooks.log?.(`asset download failed: ${String(err)}`))
      .finally(() => {
        session.queued -= 1;
      });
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
    const refusal = session.info ? await this.hooks.uploadProblem?.(session.info.id, result.mime, result.bytes.length) : null;
    if (refusal) {
      this.send(session, { type: 'UPLOAD_REFUSED', refusal });
      for (const w of waiters ?? []) if (this.sessions.has(w)) this.send(w, { type: 'ASSET_MISSING', id: result.id });
      return;
    }
    try {
      await this.assets.put(result.id, result.mime, result.bytes);
    } catch (err) {
      // Could not keep it (disk full…): whoever waits hears it is missing rather than waiting forever.
      for (const w of waiters ?? []) if (this.sessions.has(w)) this.send(w, { type: 'ASSET_MISSING', id: result.id });
      throw err;
    }
    for (const w of waiters ?? []) if (this.sessions.has(w)) this.queueAsset(w, result.id);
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
      const leaving = this.interactionPlayer(session, info);
      this.players.delete(info.id);
      this.gifts?.leave(info.id);
      if (!session.hidden) this.comings('playerLeave', leaving);
      this.broadcastAbout(session, { type: 'PLAYER_LEAVE', playerId: info.id });
      this.hooks.onPlayersChanged?.(this.players.size);
      this.recountEnded();
      // What was not remembered is forgotten; the remembered values are already stored.
      this.playerVars.delete(info.id);
      this.playerVars.delete(`${info.id}#guest`);
      this.earned.delete(info.id);
      this.earned.delete(`${info.id}#guest`);
      this.ownSpawns.delete(info.id);
      this.ownSpawns.delete(`${info.id}#guest`);
      this.scheduleBoards();
      this.prompts.delete(info.id);
      this.endTalk(info.id, false);
      // The thing in the hand stays here: it never leaves the subspace with its player.
      if (this.heldItems.delete(info.id)) this.sendItems();
      this.sendPlayerVars();
    }
  }

  // ── players' variables, menus and questions ─────────────────

  /** Whose variables a session's rules use: its own, or (playing as a guest) a temporary set. */
  private varsKey(session: Session): string {
    return session.asGuest ? `${session.info!.id}#guest` : session.info!.id;
  }

  private varsOf(session: Session): Record<string, VarValue> {
    const key = this.varsKey(session);
    let vars = this.playerVars.get(key);
    if (!vars) this.playerVars.set(key, (vars = {}));
    return vars;
  }

  private rememberedNames(): Set<string> {
    return new Set((this.state.subspace.varDefs ?? []).filter((d) => d.scope === 'player' && d.remember).map((d) => d.name));
  }

  /** Brings back what this player's remembered variables held on their last visit. */
  private async loadPlayerVars(session: Session): Promise<void> {
    const store = this.hooks.playerVars;
    const stored = store && session.info ? await store.load(session.info.id) : {};
    if (!this.sessions.has(session) || !session.info) return;
    const keep = this.rememberedNames();
    const vars = this.varsOf(session);
    for (const [name, value] of Object.entries(stored)) if (keep.has(name) && !Object.hasOwn(vars, name)) vars[name] = value;
    this.sendPlayerVars();
    // Their own spawn point is kept among those rows, under a name no variable can have.
    const own = readOwnSpawn(stored[OWN_SPAWN_VAR]);
    if (own && !session.asGuest && !this.ownSpawns.has(session.info.id)) this.ownSpawns.set(session.info.id, own);
    this.sendOwnSpawn(session);
  }

  /** «Изменить точку спавна» for one player: kept with their account (not while playing as a guest); null drops it. */
  private setOwnSpawn(playerId: string, spawn: SpawnPoint | null): void {
    const session = this.players.get(playerId);
    if (!session?.info) return;
    const key = this.varsKey(session);
    if (spawn) this.ownSpawns.set(key, spawn);
    else this.ownSpawns.delete(key);
    if (!session.asGuest) this.hooks.playerVars?.save(session.info.id, OWN_SPAWN_VAR, spawn ? writeOwnSpawn(spawn) : null);
    this.sendOwnSpawn(session);
  }

  private sendOwnSpawn(session: Session): void {
    if (!session.info) return;
    this.send(session, { type: 'MY_SPAWN', spawn: this.ownSpawns.get(this.varsKey(session)) ?? null });
  }

  private setPlayerVars(session: Session, changes: [string, VarValue][]): void {
    const vars = this.varsOf(session);
    const keep = this.rememberedNames();
    for (const [name, value] of changes) {
      if (!Object.hasOwn(vars, name) && Object.keys(vars).length >= LIMITS.maxVars) continue;
      vars[name] = value;
      if (!session.asGuest && keep.has(name)) this.hooks.playerVars?.save(session.info!.id, name, value);
    }
    this.sendPlayerVars();
    const ranked = new Set(this.state.subspace.objects.flatMap((o) => (o.kind !== 'group' && o.board ? [o.board.name] : [])));
    if (changes.some(([name]) => ranked.has(name))) this.scheduleBoards();
  }

  // ── achievements and leaderboards ───────────────────────────

  /** The achievements this player earned here before. */
  private async loadAchievements(session: Session): Promise<void> {
    const store = this.hooks.achievements;
    const ids = store && session.info ? await store.load(session.info.id) : [];
    if (!this.sessions.has(session) || !session.info) return;
    const mine = this.earned.get(session.info.id) ?? new Set<string>();
    for (const id of ids) mine.add(id);
    this.earned.set(session.info.id, mine);
  }

  /**
   * Gives each player the achievement a rule handed out, once: kept with their account (not
   * while an editor plays as a guest), a card for them and a line in everyone's chat.
   */
  private grantAchievements(list: { playerId: string; id: string; objectId?: string }[]): void {
    const defs = this.state.subspace.achievements ?? [];
    for (const { playerId, id, objectId } of list) {
      const session = this.players.get(playerId);
      const def = defs.find((a) => a.id === id);
      if (!session?.info || !def) continue;
      const key = this.varsKey(session);
      let mine = this.earned.get(key);
      if (!mine) this.earned.set(key, (mine = new Set()));
      if (mine.has(id)) continue;
      mine.add(id);
      const look = def.look ?? this.state.subspace.windowLook;
      // Its words with {…} filled in for this player, as they are kept in the profile.
      const fill = (text: string) => (objectId ? textFor(this.world(), objectId, text, this.interactionPlayer(session, session.info!), this.clock()) : text);
      const shown = { ...def, name: fill(def.name), ...(def.description ? { description: fill(def.description) } : {}), ...(look ? { look } : {}) };
      if (!session.asGuest) this.hooks.achievements?.grant(session.info.id, shown);
      this.broadcast({ type: 'ACHIEVEMENT_EARNED', playerId, name: session.info.name, username: session.info.username, achievement: shown });
    }
  }

  /** The leaderboards are counted again a moment after something they show changed. */
  private scheduleBoards(): void {
    if (this.boardsTimer || this.closed) return;
    this.boardsTimer = setTimeout(() => {
      this.boardsTimer = null;
      this.detach(this.countBoards(), 'leaderboards');
    }, 300);
  }

  /**
   * Each board's top: the stored values of everyone who ever played here, with those inside right
   * now as they are this moment (a player testing as a guest is left out).
   */
  private async countBoards(): Promise<void> {
    const boards = this.state.subspace.objects.flatMap((o) => (o.kind !== 'group' && o.board ? [{ id: o.id, board: o.board }] : []));
    const out: Record<string, BoardRow[]> = {};
    for (const { id, board } of boards) {
      const stored = (await this.hooks.playerVars?.top?.(board.name, board.top + this.players.size, board.order)) ?? [];
      const rows = new Map<string, BoardEntry>(stored.map((e) => [e.playerId, e]));
      for (const s of this.players.values()) {
        if (!s.info || s.asGuest || s.hidden) continue;
        const v = this.playerVars.get(s.info.id)?.[board.name];
        if (typeof v === 'number') rows.set(s.info.id, { playerId: s.info.id, username: s.info.username, name: s.info.name, value: v });
        else rows.delete(s.info.id);
      }
      const sign = board.order === 'asc' ? 1 : -1;
      out[id] = [...rows.values()]
        .sort((a, b) => sign * (a.value - b.value) || a.name.localeCompare(b.name))
        .slice(0, board.top)
        .map((e) => ({ username: e.username, name: e.name, value: e.value }));
    }
    const text = JSON.stringify(out);
    if (text === JSON.stringify(this.boards)) return;
    this.boards = out;
    this.broadcast({ type: 'BOARDS', boards: out });
  }

  /**
   * A variable called `to` from now on, everywhere in the room; a new name must be a free Latin
   * one. A player's: the values everyone has, and those kept between visits, move with it.
   */
  private renameVar(scope: VarScope, from: string, to: string): void {
    if (from === to || !validVarName(scope, to) || collectVars(this.state.subspace).has(defKey(scope, to))) return;
    const change = renameVar(this.state.subspace, scope, from, to);
    for (const object of change.objects) this.commit({ op: 'objectUpdate', object });
    if (change.varDefs) this.commit({ op: 'varDefsSet', defs: change.varDefs });
    if (change.variables) {
      this.commit({ op: 'varDelete', name: from });
      this.commit({ op: 'varSet', name: to, value: change.variables[to]! });
    }
    if (change.achievements) this.commit({ op: 'achievementsSet', achievements: change.achievements });
    if (scope !== 'player') return;
    for (const [key, vars] of this.playerVars) {
      if (!Object.hasOwn(vars, from)) continue;
      const { [from]: value, ...rest } = vars;
      this.playerVars.set(key, { ...rest, [to]: value! });
    }
    this.hooks.playerVars?.rename?.(from, to);
    this.sendPlayerVars();
    this.scheduleBoards();
  }

  private resetPlayerVar(name: string): void {
    for (const [key, vars] of this.playerVars) {
      if (!Object.hasOwn(vars, name)) continue;
      const next = { ...vars };
      delete next[name];
      this.playerVars.set(key, next);
    }
    this.hooks.playerVars?.reset(name);
    this.sendPlayerVars();
  }

  /** Editors see everyone's variables (the live panel); everyone else only their own. */
  private sendPlayerVars(): void {
    const all: Record<string, Record<string, VarValue>> = {};
    for (const s of this.players.values()) if (s.info) all[s.info.id] = { ...(this.playerVars.get(this.varsKey(s)) ?? {}) };
    const full = JSON.stringify({ type: 'PLAYER_VARS', players: all, replace: true } satisfies ServerMessage);
    for (const s of this.players.values()) {
      if (!s.info) continue;
      if (this.canEdit(s)) s.link.send(full);
      else this.send(s, { type: 'PLAYER_VARS', players: { [s.info.id]: all[s.info.id] ?? {} }, replace: true });
    }
  }

  private playAsGuest(session: Session, on: boolean): void {
    if (session.asGuest !== on) {
      // A fresh start every time: the temporary set never outlives the test.
      this.playerVars.delete(`${session.info!.id}#guest`);
      this.ownSpawns.delete(`${session.info!.id}#guest`);
      session.asGuest = on;
    }
    this.send(session, { type: 'AS_GUEST', on });
    this.sendPlayerVars();
    this.sendOwnSpawn(session);
  }

  /** Opens a menu or a question for its player (one at a time: a new one replaces the open one). */
  private openPrompt(prompt: Prompt): void {
    const session = this.players.get(prompt.playerId);
    if (!session) return;
    if (prompt.kind === 'dialogue') return this.startTalk(prompt.playerId, prompt.objectId, prompt.dialogue, prompt.look);
    // Another window over a talk: the talk is over.
    if (this.talks.has(prompt.playerId)) this.endTalk(prompt.playerId, false);
    const id = `q${(++this.promptSeq).toString(36)}`;
    this.prompts.set(prompt.playerId, { id, prompt });
    // The step's own look, else the room's; none: the interface's own card.
    const look = prompt.look ?? this.state.subspace.windowLook;
    const image = prompt.image ? { image: prompt.image } : {};
    const fit = prompt.kind === 'menu' && prompt.image ? { ...(prompt.imageSize ? { imageSize: prompt.imageSize } : {}), ...(prompt.imageOffsetX ? { imageOffsetX: prompt.imageOffsetX } : {}), ...(prompt.imageOffsetY ? { imageOffsetY: prompt.imageOffsetY } : {}) } : {};
    const view: PromptView =
      prompt.kind === 'menu'
        ? { id, kind: 'menu', title: prompt.title, text: prompt.text, buttons: prompt.buttons.map((b) => ({ label: b.label, price: b.price, image: b.image })), ...(look ? { look } : {}), ...image, ...fit }
        : { id, kind: 'ask', text: prompt.text, ...(look ? { look } : {}), ...image };
    this.send(session, { type: 'PROMPT', prompt: view });
  }

  /** The player chose a button, typed an answer, or closed the window. */
  private answer(session: Session, info: PlayerInfo, id: string, choice: number | undefined, text: string | undefined): void {
    const open = this.prompts.get(info.id);
    if (!open || open.id !== id) return;
    this.prompts.delete(info.id);
    const { prompt } = open;
    if (prompt.kind === 'dialogue') return this.answerTalk(session, info, choice);
    const object = this.state.getObject(prompt.objectId);
    if (!object) return;
    const player = this.interactionPlayer(session, info);
    let signal: string;
    if (prompt.kind === 'menu') {
      const button = choice === undefined ? undefined : prompt.buttons[choice];
      if (!button) return;
      signal = button.signal;
    } else {
      if (text === undefined) return;
      const answer = text.replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxAnswer);
      if (prompt.scope === 'player') this.setPlayerVars(session, [[prompt.name, answer]]);
      else if (prompt.scope === 'subspace') this.commit({ op: 'varSet', name: prompt.name, value: answer });
      else this.commit({ op: 'objectUpdate', object: { ...object, localVars: { ...object.localVars, [prompt.name]: answer } } });
      signal = prompt.signal;
    }
    if (!signal) return;
    // The answer is the player's own step, like a click: it starts a fresh chain, so a long talk of windows
    // never runs out of signal depth (only signals that set each other off without a player are cut).
    const result = runLogic(this.world(), [{ objectId: prompt.objectId, trigger: 'signal', signal, player, depth: 0, from: prompt.objectId }], this.clock());
    this.apply(result, player);
  }

  // ── NPCs' dialogues ─────────────────────────────────────────

  /** An NPC starts one of its dialogues with the player, from its first line. */
  private startTalk(playerId: string, fromId: string, dialogueId: string, look?: WindowLook): void {
    // A rule of an ordinary object starts it too: the NPC that owns the dialogue speaks.
    const from = this.state.getObject(fromId);
    const npc = from?.kind === 'npc' && from.npc.brain.dialogues.some((d) => d.id === dialogueId)
      ? from
      : this.state.subspace.objects.find((n) => n.kind === 'npc' && n.npc.brain.dialogues.some((d) => d.id === dialogueId));
    const npcId = npc?.id ?? fromId;
    const dialogue = npc?.kind === 'npc' ? npc.npc.brain.dialogues.find((d) => d.id === dialogueId) : undefined;
    if (!npc || !dialogue) return;
    // Talking with someone else already: that talk is over.
    if (this.talks.has(playerId)) this.endTalk(playerId, false);
    // Started by an ordinary object's rule: the walk-away distance counts from that object, not from the NPC.
    this.sayLine(playerId, npcId, dialogueId, dialogue.start, look, npcId === fromId ? undefined : fromId);
  }

  /** The NPC says a line to the player: the card with the answers that pass, a bubble for the room. */
  private sayLine(playerId: string, npcId: string, dialogueId: string, lineId: string, look?: WindowLook, anchorId?: string): void {
    const session = this.players.get(playerId);
    const npc = this.state.getObject(npcId);
    const dialogue = npc?.kind === 'npc' ? npc.npc.brain.dialogues.find((d) => d.id === dialogueId) : undefined;
    const line = dialogue?.lines.find((l) => l.id === lineId);
    if (!session?.info || !npc || !dialogue || !line) return this.endTalk(playerId, true);
    const player = this.interactionPlayer(session, session.info);
    const world = this.world();
    const clock = this.clock();
    const shown = line.answers.filter((a) => conditionsPass(world, npcId, a.conditions, player, clock));
    const text = textFor(world, npcId, line.text, player, clock).slice(0, LIMITS.maxText);
    const id = `q${(++this.promptSeq).toString(36)}`;
    const prompt: Prompt = { kind: 'dialogue', playerId, objectId: npcId, depth: 0, dialogue: dialogueId, ...(look ? { look } : {}) };
    this.prompts.set(playerId, { id, prompt });
    this.talks.set(playerId, { npcId, dialogue: dialogueId, line: lineId, answers: shown.map((a) => a.id), ...(look ? { look } : {}), ...(anchorId ? { anchorId } : {}) });
    const buttons = shown.length
      ? shown.map((a) => ({ label: textFor(world, npcId, a.text, player, clock).slice(0, LIMITS.maxNpcAnswer), price: '', image: null }))
      : [{ label: textFor(world, npcId, line.button, player, clock), price: '', image: null }];
    const shownLook = look ?? this.state.subspace.windowLook;
    const more = shown.length ? {} : { more: line.next ? ('next' as const) : ('end' as const) };
    const view: PromptView = { id, kind: 'menu', title: textFor(world, npcId, npc.name, player, clock), text, buttons, talk: true, ...more, ...(shownLook ? { look: shownLook } : {}), ...(line.image ? { image: line.image } : {}) };
    this.send(session, { type: 'PROMPT', prompt: view });
    // The room hears it too: a bubble over the NPC's head, long enough to read.
    if (text) this.routeFx({ kind: 'text', objectId: npcId, text, seconds: Math.min(10, Math.max(3, 1.5 + text.length / 15)) });
    if (line.emote) this.routeFx({ kind: 'npcEmote', objectId: npcId, emote: line.emote });
    this.talking(npcId);
  }

  /** The player answered a line (or closed the card): its steps, its state, the next line or the end. */
  private answerTalk(session: Session, info: PlayerInfo, choice: number | undefined): void {
    const talk = this.talks.get(info.id);
    if (!talk) return;
    const npc = this.state.getObject(talk.npcId);
    const line = npc?.kind === 'npc' ? npc.npc.brain.dialogues.find((d) => d.id === talk.dialogue)?.lines.find((l) => l.id === talk.line) : undefined;
    if (!npc || !line || choice === undefined) return this.endTalk(info.id, false);
    let next: string | null;
    if (talk.answers.length) {
      const answer = line.answers.find((a) => a.id === talk.answers[choice]);
      if (!answer) return this.endTalk(info.id, false);
      const player = this.interactionPlayer(session, info);
      if (answer.actions.length) this.apply(runSteps(this.world(), npc.id, `npc:${npc.id}:${info.id}`, `npc:${talk.dialogue}`, answer.actions, player, this.clock()), player);
      if (answer.toState) this.hearNpc(npc.id, { type: 'goto', name: answer.toState, playerId: info.id });
      next = answer.next;
    } else next = line.next;
    // Its steps may have opened another window (a menu): then the talk is already over.
    if (this.talks.get(info.id) !== talk) return;
    if (next) this.sayLine(info.id, npc.id, talk.dialogue, next, talk.look, talk.anchorId);
    else this.endTalk(info.id, true);
  }

  /**
   * The talk is over: the NPC hears it (its «Поговорили» arrows) and goes back to what it did.
   * `close`: the card is closed for the player too.
   */
  private endTalk(playerId: string, close: boolean): void {
    const talk = this.talks.get(playerId);
    if (!talk) return;
    this.talks.delete(playerId);
    if (this.prompts.get(playerId)?.prompt.kind === 'dialogue') this.prompts.delete(playerId);
    const session = this.players.get(playerId);
    if (close && session) this.send(session, { type: 'PROMPT', prompt: null });
    this.hearNpc(talk.npcId, { type: 'dialogueEnd', name: talk.dialogue, playerId });
    this.talking(talk.npcId);
  }

  /**
   * An NPC stands still while anyone talks with it, turned to the first of them; with nobody left
   * it goes on with its walk where it stopped.
   */
  private talking(npcId: string): void {
    const o = this.state.getObject(npcId);
    if (o?.kind !== 'npc' || !o.npc.live) return;
    let partner: string | undefined;
    for (const [playerId, t] of this.talks) {
      if (t.npcId === npcId) {
        partner = playerId;
        break;
      }
    }
    const live = o.npc.live;
    if (partner === live.talk) return;
    const now = this.now();
    const next: NpcObject = { ...o, npc: { ...o.npc, live: { ...live } } };
    if (partner) {
      next.npc.live!.talk = partner;
      if (o.path && o.path.pausedAt === undefined) next.path = paused(o.path, now);
    } else {
      delete next.npc.live!.talk;
      if (o.path?.pausedAt !== undefined) next.path = resumed(o.path, now);
    }
    this.commit({ op: 'objectUpdate', object: next });
    if (!partner) this.trackWalk(next, NOBODY);
  }

  /** Talks whose player walked off (or is gone): over. */
  private talkReach(): void {
    for (const [playerId, t] of [...this.talks]) {
      const s = this.players.get(playerId);
      const npc = this.state.getObject(t.npcId);
      if (!s?.state || !npc) {
        this.endTalk(playerId, true);
        continue;
      }
      const from = (t.anchorId ? this.state.getObject(t.anchorId) : undefined) ?? npc;
      const p = objectFloorPosition(from, this.state.subspace.room, this.now());
      if (Math.hypot(s.state.position.x - p.x, s.state.position.z - p.z) > TALK_REACH) this.endTalk(playerId, true);
    }
  }

  /** A chat line sets off the "Игрок написал слово" rules of the objects near whoever wrote it. */
  private chatRules(session: Session, info: PlayerInfo, text: string): void {
    const player = this.interactionPlayer(session, info);
    const room = this.state.subspace.room;
    const events: LogicEvent[] = [];
    for (const object of this.state.subspace.objects) {
      for (const rule of object.rules) {
        if (!rule.enabled || rule.trigger.type !== 'chat' || !chatMatches(textFor(this.world(), object.id, rule.trigger.words, player, this.clock()), text)) continue;
        if (reachDistance(object, room, player.position.x, player.position.y, player.position.z, this.now()) > rule.trigger.radius + REACH_SLACK) continue;
        events.push({ objectId: object.id, trigger: 'chat', ruleId: rule.id, player, depth: 0 });
      }
    }
    if (events.length) this.apply(runLogic(this.world(), events, this.clock()), player);
  }
}

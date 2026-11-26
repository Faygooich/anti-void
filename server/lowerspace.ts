import { CUBELETS, LOWERSPACE } from '../src/config/lowerspace';
import { NET, PROTOCOL_VERSION } from '../src/config/net';
import { cubeletAtRest, cubeletsAround, kickCubelet, lowerTimeline, spawnPoint, stepCubelet, type CubeletBody, type CubeletState } from '../src/model/lowerspace';
import { allowedCharacter, isAdminEmote } from '../src/model/profiles';
import { LIMITS } from '../src/model/schemas';
import { createEmptySubspace } from '../src/model/subspace';
import { RateLimits, type RateKind } from '../src/network/authority/rateLimit';
import type { Link } from '../src/network/link';
import { decodeMove } from '../src/network/moveCodec';
import { parseClientMessage, type Announcement, type ClientMessage, type CubeletSnap, type PlayerSnapshot, type ServerMessage } from '../src/network/protocol';
import type { CharacterData } from '../src/types/character';
import type { PlayerInfo, PlayerState } from '../src/types/player';
import type { KickReason, RoomMember } from '../src/types/room';

/** The KICKED notice goes out before the link closes. */
const KICK_CLOSE_DELAY_MS = 300;

export interface LowerspaceHooks {
  /** The staff shut this account's chat: until when and why (null: it may talk). */
  staffMute?(userId: string): { until: number; reason: string } | null;
  /** Someone came down: every subspace they are still in lets them go (one account, one place). */
  entered?(userId: string): void;
  /** Someone stayed to the very end: «Тьма». */
  finished?(userId: string): void;
  /** Other players' Матии for the figures far off (any of them, at random). */
  shades?(userId: string): CharacterData[];
  onPlayersChanged?(n: number): void;
  log?(message: string): void;
}

export interface LowerspaceOptions {
  hooks?: LowerspaceHooks;
  now?: () => number;
  /** The walk before the music box, ms (shorter only to try it out). */
  walkMs?: number;
}

interface Session {
  link: Link;
  member: RoomMember;
  limits: RateLimits;
  openedAt: number;
  lastSeen: number;
  strikes: number;
  info: PlayerInfo | null;
  character: CharacterData | null;
  state: PlayerState | null;
  /** Grid cell this player stands in. */
  cell: string;
  /** The players this one sees now (always both ways). */
  seen: Set<Session>;
  /** When the stay began (authority clock, ms). */
  since: number;
  /** Thrown out at the end of the stay. */
  endTimer: ReturnType<typeof setTimeout> | null;
  /** A look held back by the flood guard, sent when it allows. */
  characterTimer: ReturnType<typeof setTimeout> | null;
  /** The snocubelet cell the player was last told about (moved ones round it). */
  cubeletCell: string;
}

const cellOf = (x: number, z: number) => `${Math.floor(x / LOWERSPACE.sight)},${Math.floor(z / LOWERSPACE.sight)}`;

const snap = (c: CubeletState): CubeletSnap => {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { id: c.id, x: r(c.x), y: r(c.y), z: r(c.z), vx: r(c.vx), vy: r(c.vy), vz: r(c.vz) };
};

const bodyOf = (s: PlayerState): CubeletBody => ({ x: s.position.x, y: s.position.y, z: s.position.z, vx: s.velocity.x, vy: s.velocity.y, vz: s.velocity.z });

/**
 * Lowerspace on the server: one dark world for everyone, not a subspace. Nothing in it is built or
 * stored. Anyone may be down here at once; each player hears only of those near enough to see
 * (the world is split into cells as wide as the sight). Nobody walks in: the room a player left
 * gives a pass when they are far enough out in the void, and the pass is good once, shortly.
 * Each stay runs on its own clock from coming in: the walk, the music box, the silence, then out
 * to the menu with «Тьма». A stay cut short (a reload, a lost link) gives nothing.
 */
export class LowerspaceAuthority {
  private readonly sessions = new Set<Session>();
  private readonly players = new Map<string, Session>();
  private readonly cells = new Map<string, Set<Session>>();
  /** Account id → which subspace they left and until when the way down is open. */
  private readonly passes = new Map<string, { origin: string; until: number }>();
  private readonly hooks: LowerspaceHooks;
  private readonly now: () => number;
  readonly walkMs: number;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  /** Snocubelets that were kicked and are no longer where the world put them (the rest are there). */
  private readonly cubelets = new Map<string, CubeletState>();
  private cubeletTimer: ReturnType<typeof setInterval> | null = null;

  constructor(opts: LowerspaceOptions = {}) {
    this.hooks = opts.hooks ?? {};
    this.now = opts.now ?? Date.now;
    this.walkMs = opts.walkMs ?? LOWERSPACE.walkMs;
  }

  get playerCount(): number {
    return this.players.size;
  }

  hasPlayer(id: string): boolean {
    return this.players.has(id);
  }

  playerIds(): string[] {
    return [...this.players.keys()];
  }

  /** The room `origin` saw this player far enough out: they may come down. */
  grantPass(playerId: string, origin: string): void {
    this.passes.set(playerId, { origin, until: this.now() + LOWERSPACE.passMs });
  }

  /** Whether a pass waits for this account (the router asks before handing over the link). */
  hasPass(playerId: string): boolean {
    const p = this.passes.get(playerId);
    return !!p && p.until >= this.now();
  }

  private takePass(playerId: string): string | null {
    const p = this.passes.get(playerId);
    this.passes.delete(playerId);
    return p && p.until >= this.now() ? p.origin : null;
  }

  /** A connection whose account the server checked; it says HELLO next. */
  addPeer(link: Link, member: RoomMember): void {
    const session: Session = {
      link,
      member,
      limits: new RateLimits(),
      openedAt: this.now(),
      lastSeen: this.now(),
      strikes: 0,
      info: null,
      character: null,
      state: null,
      cell: '',
      seen: new Set(),
      since: 0,
      endTimer: null,
      characterTimer: null,
      cubeletCell: '',
    };
    this.sessions.add(session);
    this.sweepTimer ??= setInterval(() => this.sweep(), NET.idleSweepMs);
    link.onMessage = (data) => {
      session.lastSeen = this.now();
      // A move comes as bytes (src/network/moveCodec.ts); nothing else binary is wanted down here.
      if (typeof data !== 'string') {
        const move = decodeMove(data);
        if (!move || move.playerId !== undefined) return this.strike(session);
        return this.handle(session, { type: 'PLAYER_MOVE', s: move.s });
      }
      if (data.length > NET.maxMessageBytes) return this.strike(session);
      const msg = parseClientMessage(data);
      if (!msg) return this.strike(session);
      this.handle(session, msg);
    };
    link.onClose = () => this.drop(session);
  }

  /** Shows a player out at once; the link closes a moment later, after the reason. */
  kick(playerId: string, reason: KickReason): void {
    const s = this.players.get(playerId);
    if (!s) return;
    this.send(s, { type: 'KICKED', reason });
    this.drop(s);
    setTimeout(() => s.link.close(), KICK_CLOSE_DELAY_MS);
  }

  /** The staff left this player a message. */
  notifyPlayer(playerId: string): void {
    const s = this.players.get(playerId);
    if (s) this.send(s, { type: 'NOTICE' });
  }

  /** The admin's /sayall reaches down here too. */
  announce(announcement: Announcement): void {
    const text = JSON.stringify({ type: 'ANNOUNCE', announcement } satisfies ServerMessage);
    for (const s of this.players.values()) s.link.send(text);
  }

  close(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = null;
    if (this.cubeletTimer) clearInterval(this.cubeletTimer);
    this.cubeletTimer = null;
    for (const s of [...this.sessions]) {
      this.drop(s);
      s.link.close();
    }
  }

  private send(session: Session, msg: ServerMessage): void {
    session.link.send(JSON.stringify(msg));
  }

  private strike(session: Session): void {
    session.strikes += 1;
    if (session.strikes > NET.maxStrikes) session.link.close();
  }

  private allow(session: Session, kind: RateKind): boolean {
    const verdict = session.limits.check(kind, this.now());
    if (verdict === 'abuse') this.strike(session);
    return verdict === 'ok';
  }

  /** A silent link (a phone that lost the network) or one that never said HELLO is gone: the stay ends without a badge. */
  private sweep(): void {
    const now = this.now();
    for (const s of [...this.sessions]) {
      const silent = now - s.lastSeen > NET.peerTimeoutMs;
      const nameless = !s.info && now - s.openedAt > NET.helloTimeoutMs;
      if (!silent && !nameless) continue;
      this.drop(s);
      s.link.close();
    }
  }

  private handle(session: Session, msg: ClientMessage): void {
    if (msg.type === 'HELLO') return this.hello(session, msg);
    if (msg.type === 'PING') return this.send(session, { type: 'PONG', t: msg.t, now: this.now() });
    const info = session.info;
    if (!info) return this.strike(session);
    switch (msg.type) {
      case 'PLAYER_MOVE': {
        if (!this.allow(session, 'move')) return;
        const s = msg.s.emote && isAdminEmote(msg.s.emote) && info.rank !== 'admin' ? { ...msg.s, emote: null } : { ...msg.s };
        if (info.rank !== 'admin') delete s.scale;
        // Nothing to build or sit on down here.
        delete s.activity;
        delete s.over;
        if (Math.abs(s.position.x) > LOWERSPACE.world || Math.abs(s.position.z) > LOWERSPACE.world) return;
        session.state = s;
        this.place(session);
        this.relay(session, { type: 'PLAYER_MOVE', playerId: info.id, s });
        this.tellCubelets(session);
        this.kickCubelets(session);
        break;
      }
      case 'CHARACTER_DATA':
        session.character = allowedCharacter(msg.character, info.rank === 'admin');
        this.shareCharacter(session);
        break;
      case 'CHAT':
        this.chat(session, info, msg.text);
        break;
      case 'LOWER_CAUGHT':
        this.caught(session);
        break;
      // Everything else belongs to subspaces: there is nothing here to change, open or ask for.
      default:
        break;
    }
  }

  private hello(session: Session, msg: Extract<ClientMessage, { type: 'HELLO' }>): void {
    if (msg.proto !== PROTOCOL_VERSION) return this.refuse(session, 'version');
    if (session.info) return this.strike(session);
    const member = session.member;
    const origin = this.takePass(member.id);
    if (origin === null) return this.refuse(session, 'roomNotFound');
    // The same account from another tab: that one goes.
    if (this.players.has(member.id)) this.kick(member.id, 'elsewhere');
    const info: PlayerInfo = { id: member.id, name: msg.character.name, username: member.username, role: 'guest', characterId: msg.character.id, ...(member.rank ? { rank: member.rank } : {}) };
    session.info = info;
    session.character = allowedCharacter(msg.character, member.rank === 'admin');
    const spawn = spawnPoint(origin);
    session.state = { position: { x: spawn.x, y: 0, z: spawn.z }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'idle', emote: null };
    this.players.set(info.id, session);
    const since = this.now();
    session.since = since;
    // Those near are there from the start, as in a room; they hear of the newcomer as of anyone coming close.
    const near = this.place(session, false);
    const players: PlayerSnapshot[] = near.slice(0, 64).map((o) => ({ info: o.info!, character: o.character!, state: o.state }));
    const shades = (this.hooks.shades?.(member.id) ?? []).slice(0, LOWERSPACE.shades);
    this.send(session, { type: 'LOWERSPACE', since, walkMs: this.walkMs, spawn, shades });
    const empty = createEmptySubspace('Lowerspace');
    const subspace = { ...empty, id: LOWERSPACE.id, surfaces: { ...empty.surfaces, sky: { ...empty.surfaces.sky, kind: 'color' as const, color: '#000000' } } };
    this.send(session, { type: 'ROOM_STATE', room: { id: LOWERSPACE.id, handle: '', name: 'Lowerspace' }, selfId: info.id, version: 0, subspace, players, role: 'guest', now: since });
    this.tellCubelets(session);
    const { end } = lowerTimeline(since, this.walkMs);
    session.endTimer = setTimeout(() => this.finish(session), end - since);
    this.hooks.log?.(`@${member.username} came down from ${origin} at ${spawn.x}, ${spawn.z}`);
    this.hooks.entered?.(info.id);
    this.hooks.onPlayersChanged?.(this.players.size);
  }

  private refuse(session: Session, code: 'version' | 'roomNotFound'): void {
    this.send(session, { type: 'ERROR', code });
    this.sessions.delete(session);
    setTimeout(() => session.link.close(), KICK_CLOSE_DELAY_MS);
  }

  /**
   * A running figure caught her: out at once, no «Тьма». Not after the box has played out: the silence and
   * the crack belong to the ending, which the stay's own timer finishes.
   */
  private caught(session: Session): void {
    const info = session.info;
    if (!info || this.players.get(info.id) !== session) return;
    if (this.now() >= lowerTimeline(session.since, this.walkMs).silence) return;
    if (session.endTimer) clearTimeout(session.endTimer);
    session.endTimer = null;
    this.hooks.log?.(`@${info.username} was caught`);
    this.kick(info.id, 'lowerspace');
  }

  /** The whole stay is over: «Тьма», then out (the client has cracked the picture by now). */
  private finish(session: Session): void {
    session.endTimer = null;
    const info = session.info;
    if (!info || this.players.get(info.id) !== session) return;
    this.hooks.finished?.(info.id);
    this.hooks.log?.(`@${info.username} stayed to the end`);
    this.kick(info.id, 'lowerspace');
  }

  /**
   * Files the player under the cell they stand in, and settles who sees whom around them. Returns
   * those the player has just come to see (with `tell` false they are not sent: a newcomer's snapshot carries them).
   */
  private place(session: Session, tell = true): Session[] {
    const p = session.state!.position;
    const cell = cellOf(p.x, p.z);
    if (cell !== session.cell) {
      this.cells.get(session.cell)?.delete(session);
      if (!this.cells.get(session.cell)?.size) this.cells.delete(session.cell);
      let set = this.cells.get(cell);
      if (!set) this.cells.set(cell, (set = new Set()));
      set.add(session);
      session.cell = cell;
    }
    const near = new Set(session.seen);
    const cx = Math.floor(p.x / LOWERSPACE.sight);
    const cz = Math.floor(p.z / LOWERSPACE.sight);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const o of this.cells.get(`${cx + dx},${cz + dz}`) ?? []) near.add(o);
    near.delete(session);
    const met: Session[] = [];
    for (const o of near) {
      if (!o.info || !o.state) continue;
      const d = Math.hypot(o.state.position.x - p.x, o.state.position.z - p.z);
      if (session.seen.has(o)) {
        if (d > LOWERSPACE.sightLost) this.unlink(session, o);
      } else if (d <= LOWERSPACE.sight) {
        this.link(session, o, tell);
        met.push(o);
      }
    }
    return met;
  }

  /** `a` and `b` see each other now; `tellA` false: `a` learns of `b` some other way. */
  private link(a: Session, b: Session, tellA = true): void {
    a.seen.add(b);
    b.seen.add(a);
    const pairs: [Session, Session][] = tellA ? [[a, b], [b, a]] : [[b, a]];
    for (const [to, about] of pairs) {
      this.send(to, { type: 'PLAYER_JOIN', player: about.info!, character: about.character! });
      this.send(to, { type: 'PLAYER_MOVE', playerId: about.info!.id, s: about.state! });
    }
  }

  private unlink(a: Session, b: Session): void {
    a.seen.delete(b);
    b.seen.delete(a);
    this.send(a, { type: 'PLAYER_LEAVE', playerId: b.info!.id });
    this.send(b, { type: 'PLAYER_LEAVE', playerId: a.info!.id });
  }

  /** News about a player, to those who see them. */
  private relay(subject: Session, msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    for (const s of subject.seen) s.link.send(text);
  }

  private shareCharacter(session: Session): void {
    if (session.characterTimer) return;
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
    if (session.info && session.character) this.relay(session, { type: 'CHARACTER_DATA', playerId: session.info.id, character: session.character });
  }

  /** Heard only by those near enough to see the one who says it; nobody near, it goes into the dark. */
  private chat(session: Session, info: PlayerInfo, raw: string): void {
    const muted = this.hooks.staffMute?.(info.id);
    if (muted) return this.send(session, { type: 'STAFF_MUTED', until: muted.until, reason: muted.reason });
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxChat);
    if (!text) return;
    const t = this.now();
    if (session.limits.check('chat', t) !== 'ok') return this.send(session, { type: 'ERROR', code: 'tooFast' });
    const msg: ServerMessage = { type: 'CHAT', message: { id: `c${t.toString(36)}${Math.random().toString(36).slice(2, 6)}`, from: { id: info.id, name: info.name, username: info.username }, text, at: t } };
    this.send(session, msg);
    this.relay(session, msg);
  }

  /**
   * The moved snocubelets round a player, once they come to a new part of the world (and on arrival):
   * the rest lie where the world put them, which the client knows by itself.
   */
  private tellCubelets(session: Session): void {
    const p = session.state?.position;
    if (!p) return;
    const cell = `${Math.floor(p.x / CUBELETS.cell)},${Math.floor(p.z / CUBELETS.cell)}`;
    if (cell === session.cubeletCell) return;
    session.cubeletCell = cell;
    const near = [...this.cubelets.values()].filter((c) => Math.hypot(c.x - p.x, c.z - p.z) <= LOWERSPACE.sight + CUBELETS.cell);
    if (near.length) this.send(session, { type: 'CUBELETS', c: near.slice(0, 500).map(snap) });
  }

  /** A player walked into snocubelets: off they go, and the world works out their flight. */
  private kickCubelets(session: Session): void {
    const s = session.state;
    if (!s) return;
    const body = bodyOf(s);
    const reach = CUBELETS.size.max + CUBELETS.body.radius + 0.5;
    // Those lying where the world put them (a moved one is wherever it went).
    const near = cubeletsAround(body.x, body.z, reach).map((home) => this.cubelets.get(home.id) ?? cubeletAtRest(home));
    // Kicked ones that flew here from elsewhere.
    for (const c of this.cubelets.values()) if (Math.hypot(c.x - body.x, c.z - body.z) <= reach && !near.includes(c)) near.push(c);
    for (const c of near) {
      if (!kickCubelet(c, body)) continue;
      this.cubelets.set(c.id, c);
      this.cubeletTimer ??= setInterval(() => this.flyCubelets(), 1000 / CUBELETS.tickHz);
    }
  }

  /** One step of every flying snocubelet; those near see where they are. Stops when all lie still. */
  private flyCubelets(): void {
    const dt = 1 / CUBELETS.tickHz;
    const moved: CubeletState[] = [];
    for (const c of this.cubelets.values()) {
      if (!c.awake) continue;
      // Anyone in its way kicks it on.
      for (const o of this.players.values()) if (o.state && Math.hypot(o.state.position.x - c.x, o.state.position.z - c.z) < 3) kickCubelet(c, bodyOf(o.state));
      stepCubelet(c, dt);
      moved.push(c);
    }
    if (!moved.length) {
      if (this.cubeletTimer) clearInterval(this.cubeletTimer);
      this.cubeletTimer = null;
      return;
    }
    for (const s of this.players.values()) {
      const p = s.state?.position;
      if (!p) continue;
      const seen = moved.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) <= LOWERSPACE.sight + CUBELETS.cell);
      if (seen.length) this.send(s, { type: 'CUBELETS', c: seen.slice(0, 500).map(snap) });
    }
  }

  private drop(session: Session): void {
    if (!this.sessions.delete(session)) return;
    if (session.endTimer) clearTimeout(session.endTimer);
    if (session.characterTimer) clearTimeout(session.characterTimer);
    session.endTimer = session.characterTimer = null;
    if (!this.sessions.size && this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    const info = session.info;
    this.cells.get(session.cell)?.delete(session);
    if (!this.cells.get(session.cell)?.size) this.cells.delete(session.cell);
    for (const o of session.seen) {
      o.seen.delete(session);
      if (info) this.send(o, { type: 'PLAYER_LEAVE', playerId: info.id });
    }
    session.seen.clear();
    if (info && this.players.get(info.id) === session) {
      this.players.delete(info.id);
      this.hooks.onPlayersChanged?.(this.players.size);
    }
  }
}

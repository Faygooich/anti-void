import { NET, PROTOCOL_VERSION } from '../../config/net';
import type { Fx, WorldOp } from '../../core/ops';
import { SharedSubspaceState } from '../../core/SharedSubspaceState';
import { runInteraction } from '../../interaction/engine';
import { characterAssetIds } from '../../model/character';
import { objectAssetIds, subspaceAssetIds } from '../../model/subspace';
import type { CharacterData } from '../../types/character';
import type { TriggerType } from '../../types/interaction';
import type { PlayerInfo, PlayerState } from '../../types/player';
import type { SubspaceData } from '../../types/subspace';
import { AssetReceiver, sendAsset, type AssetRepository } from '../assetTransfer';
import type { Link } from '../link';
import { decodeChunk, opMessage, parseClientMessage, type ClientMessage, type ErrorCode, type ServerMessage } from '../protocol';

export interface AuthorityOptions {
  code: string;
  subspace: SubspaceData;
  version?: number;
  assets: AssetRepository;
  /** Server-hosted rooms: a HELLO carrying a valid owner token may edit the world. */
  checkOwnerToken?: (token: string) => boolean;
  onWorldChanged?: (subspace: Readonly<SubspaceData>, version: number) => void;
  onPlayersChanged?: (count: number) => void;
  log?: (message: string) => void;
}

interface Session {
  link: Link;
  /** Set once HELLO is accepted. */
  info: PlayerInfo | null;
  character: CharacterData | null;
  state: PlayerState | null;
  canEdit: boolean;
  strikes: number;
  /** Assets this peer was asked to upload (it owns them). */
  expectedUploads: Set<string>;
  /** Assets already streamed to this peer — never sent twice. */
  sentAssets: Set<string>;
  receiver: AssetReceiver;
}

/**
 * The owner-authoritative room: the single source of truth for objects, room variables and
 * interactive state. It runs in the host's tab (P2P) or inside the Node server (server-hosted
 * and LAN rooms) — it only talks to `Link`s and an `AssetRepository`, never to the DOM.
 *
 * Players own their own movement; the authority relays it. World changes arrive as requests,
 * are validated here, committed with a new version and broadcast as deltas.
 */
export class RoomAuthority {
  readonly code: string;
  readonly state: SharedSubspaceState;
  private readonly sessions = new Set<Session>();
  private readonly players = new Map<string, Session>();
  /** Which peers can provide an asset the authority does not have yet. */
  private readonly assetSources = new Map<string, Set<Session>>();
  /** Peers waiting for an asset that is still being uploaded to the authority. */
  private readonly assetWaiters = new Map<string, Set<Session>>();
  private readonly requested = new Set<string>();
  private readonly cooldowns = new Map<string, number>();
  private readonly startTime = Date.now();
  private readonly opts: AuthorityOptions;

  constructor(opts: AuthorityOptions) {
    this.opts = opts;
    this.code = opts.code;
    this.state = new SharedSubspaceState(opts.subspace, opts.version ?? 0);
  }

  get playerCount(): number {
    return this.players.size;
  }

  /**
   * Adopt a new connection. `canEdit` is true for the host's own loopback link in P2P mode.
   */
  addPeer(link: Link, options: { canEdit: boolean }): void {
    const session: Session = {
      link,
      info: null,
      character: null,
      state: null,
      canEdit: options.canEdit,
      strikes: 0,
      expectedUploads: new Set(),
      sentAssets: new Set(),
      receiver: new AssetReceiver((id) => session.expectedUploads.has(id)),
    };
    this.sessions.add(session);
    link.onMessage = (data) => {
      if (typeof data === 'string') {
        if (data.length > NET.maxMessageBytes) return this.strike(session);
        const msg = parseClientMessage(data);
        if (!msg) return this.strike(session);
        this.handle(session, msg);
      } else {
        void this.handleChunk(session, data);
      }
    };
    link.onClose = () => this.drop(session);
  }

  close(): void {
    for (const s of [...this.sessions]) s.link.close();
    this.sessions.clear();
    this.players.clear();
  }

  /** Commits an op from the authority's own side (used by the server for maintenance). */
  commit(op: WorldOp): void {
    const v = this.state.commit(op);
    if (v === null) return;
    this.broadcast(opMessage(op, v));
    this.opts.onWorldChanged?.(this.state.subspace, v);
  }

  private strike(session: Session): void {
    session.strikes += 1;
    if (session.strikes > NET.maxStrikes) {
      this.opts.log?.(`dropping peer ${session.info?.id ?? '?'}: too many invalid messages`);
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

  private error(session: Session, code: ErrorCode): void {
    this.send(session, { type: 'ERROR', code });
  }

  private handle(session: Session, msg: ClientMessage): void {
    if (msg.type === 'HELLO') return this.hello(session, msg);
    if (msg.type === 'PING') return this.send(session, { type: 'PONG', t: msg.t });
    if (msg.type === 'CREATE_ROOM') return this.error(session, 'invalid');
    const info = session.info;
    if (!info) return this.strike(session);

    switch (msg.type) {
      case 'PLAYER_MOVE':
        session.state = msg.s;
        this.broadcast({ type: 'PLAYER_MOVE', playerId: info.id, s: msg.s }, session);
        break;
      case 'CHARACTER_DATA':
        session.character = msg.character;
        info.name = msg.character.name;
        info.characterId = msg.character.id;
        this.broadcast({ type: 'CHARACTER_DATA', playerId: info.id, character: msg.character }, session);
        void this.collectAssets(session, characterAssetIds(msg.character));
        break;
      case 'INTERACTION':
        this.interaction(session, info, msg.objectId, msg.trigger);
        break;
      case 'OBJECT_CREATE':
      case 'OBJECT_UPDATE':
      case 'OBJECT_DELETE':
      case 'ROOM_UPDATE':
        this.edit(session, msg);
        break;
      case 'ASSET_REQUEST':
        for (const id of msg.ids) void this.serveAsset(session, id);
        break;
      case 'ASSET_MISSING':
        this.sourceGone(session, msg.id);
        break;
      case 'RESYNC':
        this.sendRoomState(session);
        break;
      case 'ROOM_REPLACE':
        this.replace(session, msg.subspace);
        break;
    }
  }

  private hello(session: Session, msg: Extract<ClientMessage, { type: 'HELLO' }>): void {
    if (msg.proto !== PROTOCOL_VERSION) return this.error(session, 'version');
    if (session.info) return this.strike(session);
    const previous = this.players.get(msg.playerId);
    if (previous) previous.link.close(); // same player reconnecting from a new tab
    if (this.players.size >= NET.maxPlayers) return this.error(session, 'roomFull');

    if (msg.ownerToken && this.opts.checkOwnerToken?.(msg.ownerToken)) session.canEdit = true;
    const info: PlayerInfo = { id: msg.playerId, name: msg.character.name, isOwner: session.canEdit, characterId: msg.character.id };
    session.info = info;
    session.character = msg.character;
    this.players.set(info.id, session);

    this.sendRoomState(session);
    this.broadcast({ type: 'PLAYER_JOIN', player: info, character: msg.character }, session);
    this.opts.onPlayersChanged?.(this.players.size);
    // An editor (host tab, or the owner of a server room) is where the world's images come from.
    const ids = characterAssetIds(msg.character);
    if (session.canEdit) ids.push(...subspaceAssetIds(this.state.subspace));
    void this.collectAssets(session, ids);
  }

  /** The owner swaps the whole world: everyone gets a fresh snapshot with a newer version. */
  private replace(session: Session, subspace: SubspaceData): void {
    if (!session.canEdit) return this.error(session, 'forbidden');
    this.state.reset(subspace, this.state.version + 1);
    for (const s of this.players.values()) this.sendRoomState(s);
    this.opts.onWorldChanged?.(this.state.subspace, this.state.version);
    void this.collectAssets(session, subspaceAssetIds(subspace));
  }

  private sendRoomState(session: Session): void {
    if (!session.info) return;
    const players = [...this.players.values()]
      .filter((s) => s !== session && s.info && s.character)
      .map((s) => ({ info: s.info!, character: s.character!, state: s.state }));
    this.send(session, {
      type: 'ROOM_STATE',
      code: this.code,
      selfId: session.info.id,
      version: this.state.version,
      subspace: this.state.subspace as SubspaceData,
      players,
      canEdit: session.canEdit,
    });
  }

  private interaction(session: Session, info: PlayerInfo, objectId: string, trigger: TriggerType): void {
    const object = this.state.getObject(objectId);
    if (!object) return;
    const st = session.state;
    const speed = st ? Math.hypot(st.velocity.x, st.velocity.z) : 0;
    const result = runInteraction({
      object,
      room: this.state.subspace.room,
      vars: this.state.subspace.variables,
      trigger,
      player: { id: info.id, position: st?.position ?? { x: 0, y: 0, z: 0 }, moving: speed > 0.2, isOwner: info.isOwner },
      now: (Date.now() - this.startTime) / 1000,
      cooldowns: this.cooldowns,
    });
    for (const op of result.ops) this.commit(op);
    for (const fx of result.fx) this.routeFx(fx);
  }

  /** Personal effects go to the triggering player only; the rest is shared with the room. */
  private routeFx(fx: Fx): void {
    const msg: ServerMessage = { type: 'FX', fx };
    if (fx.kind === 'image' || fx.kind === 'teleport') {
      const target = this.players.get(fx.playerId);
      if (target) this.send(target, msg);
    } else {
      this.broadcast(msg);
    }
  }

  private edit(session: Session, msg: Extract<ClientMessage, { type: 'OBJECT_CREATE' | 'OBJECT_UPDATE' | 'OBJECT_DELETE' | 'ROOM_UPDATE' }>): void {
    if (!session.canEdit) return this.error(session, 'forbidden');
    let op: WorldOp;
    switch (msg.type) {
      case 'OBJECT_CREATE':
        op = { op: 'objectCreate', object: msg.object };
        void this.collectAssets(session, objectAssetIds(msg.object));
        break;
      case 'OBJECT_UPDATE':
        op = { op: 'objectUpdate', object: msg.object };
        void this.collectAssets(session, objectAssetIds(msg.object));
        break;
      case 'OBJECT_DELETE':
        op = { op: 'objectDelete', id: msg.id };
        break;
      case 'ROOM_UPDATE':
        op = { op: 'roomUpdate', name: msg.name, room: msg.room };
        break;
    }
    this.commit(op);
  }

  /** Makes sure the authority ends up with every asset a peer references, asking that peer. */
  private async collectAssets(session: Session, ids: string[]): Promise<void> {
    const missing: string[] = [];
    for (const id of ids) {
      let sources = this.assetSources.get(id);
      if (!sources) this.assetSources.set(id, (sources = new Set()));
      sources.add(session);
      if (await this.opts.assets.has(id)) continue;
      if (this.requested.has(id)) continue;
      this.requested.add(id);
      session.expectedUploads.add(id);
      missing.push(id);
    }
    if (missing.length) this.send(session, { type: 'ASSET_REQUEST', ids: missing });
  }

  private async serveAsset(session: Session, id: string): Promise<void> {
    if (session.sentAssets.has(id)) return;
    const asset = await this.opts.assets.get(id);
    if (asset) {
      session.sentAssets.add(id);
      await sendAsset(session.link, id, asset.mime, asset.bytes);
      return;
    }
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
      this.opts.log?.(`asset ${result.id.slice(0, 8)} failed checksum`);
      return this.sourceGone(session, result.id);
    }
    await this.opts.assets.put(result.id, result.mime, result.bytes);
    const waiters = this.assetWaiters.get(result.id);
    this.assetWaiters.delete(result.id);
    for (const w of waiters ?? []) if (this.sessions.has(w)) void this.serveAsset(w, result.id);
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
    for (const [id, sources] of this.assetSources) {
      if (sources.delete(session) && session.expectedUploads.has(id)) this.sourceGone(session, id);
    }
    for (const waiters of this.assetWaiters.values()) waiters.delete(session);
    const info = session.info;
    if (info && this.players.get(info.id) === session) {
      this.players.delete(info.id);
      this.broadcast({ type: 'PLAYER_LEAVE', playerId: info.id });
      this.opts.onPlayersChanged?.(this.players.size);
    }
  }
}

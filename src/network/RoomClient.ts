import { NET, PROTOCOL_VERSION } from '../config/net';
import type { Fx } from '../core/ops';
import { SharedSubspaceState } from '../core/SharedSubspaceState';
import { characterAssetIds } from '../model/character';
import { objectAssetIds, subspaceAssetIds } from '../model/subspace';
import type { CharacterData } from '../types/character';
import type { TriggerType } from '../types/interaction';
import type { PlayerInfo, PlayerState } from '../types/player';
import type { RoomDimensions, SubspaceData, SubspaceObject } from '../types/subspace';
import { Emitter } from '../utils/emitter';
import { AssetReceiver, sendAsset, type AssetRepository } from './assetTransfer';
import type { Link } from './link';
import { decodeChunk, messageOp, parseServerMessage, type ClientMessage, type ErrorCode, type PlayerSnapshot, type ServerMessage } from './protocol';

export interface RoomClientEvents extends Record<string, unknown> {
  ready: { code: string; canEdit: boolean; players: PlayerSnapshot[] };
  created: { code: string; ownerToken: string };
  playerJoin: { player: PlayerInfo; character: CharacterData };
  playerLeave: { playerId: string };
  playerMove: { playerId: string; state: PlayerState };
  character: { playerId: string; character: CharacterData };
  fx: Fx;
  error: ErrorCode;
  closed: undefined;
  assets: { pending: number };
  ping: number;
}

export interface Hello {
  playerId: string;
  character: CharacterData;
  /** Room code (server rooms; ignored by P2P authorities). */
  code: string | null;
  ownerToken: string | null;
}

/**
 * The client side of a room. Keeps a replica of the Shared Subspace State (applying versioned
 * deltas and resyncing on gaps), downloads missing assets into the local cache, uploads the
 * assets the authority asks for, and exposes the room as events for the game.
 */
export class RoomClient {
  readonly events = new Emitter<RoomClientEvents>();
  readonly state: SharedSubspaceState;
  selfId = '';
  code = '';
  canEdit = false;
  /** Players present at the last snapshot — the game adopts them when it starts. */
  initialPlayers: PlayerSnapshot[] = [];
  private pending = new Set<string>();
  private receiver = new AssetReceiver((id) => this.pending.has(id));
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closedByUs = false;

  constructor(
    private readonly link: Link,
    private readonly assets: AssetRepository,
    private readonly hello: Hello,
    placeholder: SubspaceData,
  ) {
    this.state = new SharedSubspaceState(placeholder, 0);
    link.onMessage = (data) => {
      if (typeof data === 'string') {
        const msg = parseServerMessage(data);
        if (msg) this.handle(msg);
      } else {
        void this.handleChunk(data);
      }
    };
    link.onClose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      if (!this.closedByUs) this.events.emit('closed', undefined);
    };
  }

  /** Join an existing room. */
  join(): void {
    this.send({ type: 'HELLO', proto: PROTOCOL_VERSION, ...this.hello, name: this.hello.character.name });
    this.startPing();
  }

  /** Server rooms: upload the subspace as a new room, then join it as its owner. */
  createOnServer(subspace: SubspaceData, ownerToken: string | null): void {
    this.send({ type: 'CREATE_ROOM', proto: PROTOCOL_VERSION, subspace, ownerToken });
  }

  private send(msg: ClientMessage): void {
    this.link.send(JSON.stringify(msg));
  }

  private startPing(): void {
    this.pingTimer = setInterval(() => this.send({ type: 'PING', t: performance.now() }), NET.pingIntervalMs);
  }

  close(): void {
    this.closedByUs = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.link.close();
  }

  // ── outgoing ────────────────────────────────────────────────
  sendMove(s: PlayerState): void {
    this.send({ type: 'PLAYER_MOVE', s });
  }

  updateCharacter(character: CharacterData): void {
    this.send({ type: 'CHARACTER_DATA', character });
  }

  interact(objectId: string, trigger: TriggerType): void {
    this.send({ type: 'INTERACTION', objectId, trigger });
  }

  createObject(object: SubspaceObject): void {
    this.send({ type: 'OBJECT_CREATE', object });
  }

  updateObject(object: SubspaceObject): void {
    this.send({ type: 'OBJECT_UPDATE', object });
  }

  deleteObject(id: string): void {
    this.send({ type: 'OBJECT_DELETE', id });
  }

  replaceRoom(subspace: SubspaceData): void {
    this.send({ type: 'ROOM_REPLACE', subspace });
  }

  updateRoom(name: string, room: RoomDimensions): void {
    this.send({ type: 'ROOM_UPDATE', name, room });
  }

  // ── incoming ────────────────────────────────────────────────
  private handle(msg: ServerMessage): void {
    const op = messageOp(msg);
    if (op) {
      if (!this.state.applyRemote(op.op, op.version)) this.send({ type: 'RESYNC' });
      else if (op.op.op === 'objectCreate' || op.op.op === 'objectUpdate') void this.fetchAssets(objectAssetIds(op.op.object));
      return;
    }
    switch (msg.type) {
      case 'ROOM_CREATED':
        this.hello.code = msg.code;
        this.hello.ownerToken = msg.ownerToken;
        this.events.emit('created', { code: msg.code, ownerToken: msg.ownerToken });
        this.join();
        break;
      case 'ROOM_STATE': {
        this.selfId = msg.selfId;
        this.code = msg.code;
        this.canEdit = msg.canEdit;
        this.initialPlayers = msg.players;
        this.state.reset(msg.subspace, msg.version);
        const ids = subspaceAssetIds(msg.subspace);
        for (const p of msg.players) ids.push(...characterAssetIds(p.character));
        void this.fetchAssets(ids);
        this.events.emit('ready', { code: msg.code, canEdit: msg.canEdit, players: msg.players });
        break;
      }
      case 'PLAYER_JOIN':
        void this.fetchAssets(characterAssetIds(msg.character));
        this.events.emit('playerJoin', { player: msg.player, character: msg.character });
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
        if (msg.fx.kind === 'image' && msg.fx.assetId) void this.fetchAssets([msg.fx.assetId]);
        if (msg.fx.kind === 'sound' && msg.fx.assetId) void this.fetchAssets([msg.fx.assetId]);
        this.events.emit('fx', msg.fx);
        break;
      case 'ASSET_REQUEST':
        for (const id of msg.ids) void this.upload(id);
        break;
      case 'ASSET_MISSING':
        this.pending.delete(msg.id);
        this.receiver.drop(msg.id);
        this.events.emit('assets', { pending: this.pending.size });
        break;
      case 'ERROR':
        this.events.emit('error', msg.code);
        break;
      case 'PONG':
        this.events.emit('ping', performance.now() - msg.t);
        break;
    }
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
    this.send({ type: 'ASSET_REQUEST', ids: want });
    this.events.emit('assets', { pending: this.pending.size });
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
    if (result.ok) await this.assets.put(result.id, result.mime, result.bytes);
    this.events.emit('assets', { pending: this.pending.size });
  }
}

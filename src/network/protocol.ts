/**
 * Wire protocol between a client and a room authority (in the host's tab over WebRTC, or on the
 * server over WebSocket — the messages are identical).
 *
 * Text frames carry JSON messages; binary frames carry asset chunks:
 *   [u32 header length][UTF-8 JSON ChunkHeader][raw bytes]
 * Every incoming frame is validated; invalid frames are counted and dropped, never trusted.
 */
import { z } from 'zod';
import { PROTOCOL_VERSION } from '../config/net';
import { fxSchema, type Fx, type WorldOp } from '../core/ops';
import { characterSchema, objectSchema, playerInfoSchema, playerStateSchema, subspaceSchema, varValueSchema } from '../model/schemas';
import type { CharacterData } from '../types/character';
import type { VarValue } from '../types/interaction';
import type { PlayerInfo, PlayerState } from '../types/player';
import type { RoomDimensions, SubspaceData, SubspaceObject } from '../types/subspace';
import type { TriggerType } from '../types/interaction';

export { PROTOCOL_VERSION };

export type ErrorCode = 'roomNotFound' | 'roomFull' | 'version' | 'forbidden' | 'invalid' | 'server';

export interface PlayerSnapshot {
  info: PlayerInfo;
  character: CharacterData;
  state: PlayerState | null;
}

/** Client → authority. */
export type ClientMessage =
  | { type: 'HELLO'; proto: number; playerId: string; name: string; character: CharacterData; code: string | null; ownerToken: string | null }
  | { type: 'CREATE_ROOM'; proto: number; subspace: SubspaceData; ownerToken: string | null }
  | { type: 'PLAYER_MOVE'; s: PlayerState }
  | { type: 'CHARACTER_DATA'; character: CharacterData }
  | { type: 'INTERACTION'; objectId: string; trigger: TriggerType }
  | { type: 'OBJECT_CREATE'; object: SubspaceObject }
  | { type: 'OBJECT_UPDATE'; object: SubspaceObject }
  | { type: 'OBJECT_DELETE'; id: string }
  | { type: 'ROOM_UPDATE'; name: string; room: RoomDimensions }
  /** Owner loads a whole different subspace into the running room (same code, same guests). */
  | { type: 'ROOM_REPLACE'; subspace: SubspaceData }
  | { type: 'ASSET_REQUEST'; ids: string[] }
  | { type: 'ASSET_MISSING'; id: string }
  | { type: 'RESYNC' }
  | { type: 'PING'; t: number };

/** Authority → client. */
export type ServerMessage =
  | { type: 'ROOM_STATE'; code: string; selfId: string; version: number; subspace: SubspaceData; players: PlayerSnapshot[]; canEdit: boolean }
  | { type: 'ROOM_CREATED'; code: string; ownerToken: string }
  | { type: 'PLAYER_JOIN'; player: PlayerInfo; character: CharacterData }
  | { type: 'PLAYER_LEAVE'; playerId: string }
  | { type: 'PLAYER_MOVE'; playerId: string; s: PlayerState }
  | { type: 'CHARACTER_DATA'; playerId: string; character: CharacterData }
  | { type: 'OBJECT_CREATE'; version: number; object: SubspaceObject }
  | { type: 'OBJECT_UPDATE'; version: number; object: SubspaceObject }
  | { type: 'OBJECT_DELETE'; version: number; id: string }
  | { type: 'VARS_UPDATE'; version: number; name: string; value: VarValue }
  | { type: 'ROOM_UPDATE'; version: number; name: string; room: RoomDimensions }
  | { type: 'FX'; fx: Fx }
  | { type: 'ASSET_REQUEST'; ids: string[] }
  | { type: 'ASSET_MISSING'; id: string }
  | { type: 'ERROR'; code: ErrorCode }
  | { type: 'PONG'; t: number };

export interface ChunkHeader {
  type: 'ASSET_CHUNK';
  id: string;
  mime: string;
  size: number;
  index: number;
  total: number;
  /** SHA-256 hex of the whole asset (equal to the content-addressed id). */
  checksum: string;
}

const pid = z.string().min(1).max(64);
const assetId = z.string().regex(/^[0-9a-f]{64}$/);
const version = z.number().int().min(0);
const room = z.object({ width: z.number().min(2).max(60), depth: z.number().min(2).max(60), height: z.number().min(2).max(20) });
const triggerType = z.enum(['click', 'interact', 'touch', 'proximity', 'enterArea', 'leaveArea']);
const errorCode = z.enum(['roomNotFound', 'roomFull', 'version', 'forbidden', 'invalid', 'server']);
const token = z.string().min(16).max(128);

export const clientMessageSchema: z.ZodType<ClientMessage> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('HELLO'),
    proto: z.number().int(),
    playerId: pid,
    name: z.string().max(64),
    character: characterSchema,
    code: z.string().max(16).nullable(),
    ownerToken: token.nullable(),
  }),
  z.object({ type: z.literal('CREATE_ROOM'), proto: z.number().int(), subspace: subspaceSchema, ownerToken: token.nullable() }),
  z.object({ type: z.literal('PLAYER_MOVE'), s: playerStateSchema }),
  z.object({ type: z.literal('CHARACTER_DATA'), character: characterSchema }),
  z.object({ type: z.literal('INTERACTION'), objectId: pid, trigger: triggerType }),
  z.object({ type: z.literal('OBJECT_CREATE'), object: objectSchema }),
  z.object({ type: z.literal('OBJECT_UPDATE'), object: objectSchema }),
  z.object({ type: z.literal('OBJECT_DELETE'), id: pid }),
  z.object({ type: z.literal('ROOM_UPDATE'), name: z.string().max(64), room }),
  z.object({ type: z.literal('ROOM_REPLACE'), subspace: subspaceSchema }),
  z.object({ type: z.literal('ASSET_REQUEST'), ids: z.array(assetId).max(256) }),
  z.object({ type: z.literal('ASSET_MISSING'), id: assetId }),
  z.object({ type: z.literal('RESYNC') }),
  z.object({ type: z.literal('PING'), t: z.number() }),
]);

const snapshot = z.object({ info: playerInfoSchema, character: characterSchema, state: playerStateSchema.nullable() });

export const serverMessageSchema: z.ZodType<ServerMessage> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ROOM_STATE'),
    code: z.string().max(16),
    selfId: pid,
    version,
    subspace: subspaceSchema,
    players: z.array(snapshot).max(64),
    canEdit: z.boolean(),
  }),
  z.object({ type: z.literal('ROOM_CREATED'), code: z.string().max(16), ownerToken: token }),
  z.object({ type: z.literal('PLAYER_JOIN'), player: playerInfoSchema, character: characterSchema }),
  z.object({ type: z.literal('PLAYER_LEAVE'), playerId: pid }),
  z.object({ type: z.literal('PLAYER_MOVE'), playerId: pid, s: playerStateSchema }),
  z.object({ type: z.literal('CHARACTER_DATA'), playerId: pid, character: characterSchema }),
  z.object({ type: z.literal('OBJECT_CREATE'), version, object: objectSchema }),
  z.object({ type: z.literal('OBJECT_UPDATE'), version, object: objectSchema }),
  z.object({ type: z.literal('OBJECT_DELETE'), version, id: pid }),
  z.object({ type: z.literal('VARS_UPDATE'), version, name: z.string().min(1).max(40), value: varValueSchema }),
  z.object({ type: z.literal('ROOM_UPDATE'), version, name: z.string().max(64), room }),
  z.object({ type: z.literal('FX'), fx: fxSchema }),
  z.object({ type: z.literal('ASSET_REQUEST'), ids: z.array(assetId).max(256) }),
  z.object({ type: z.literal('ASSET_MISSING'), id: assetId }),
  z.object({ type: z.literal('ERROR'), code: errorCode }),
  z.object({ type: z.literal('PONG'), t: z.number() }),
]);

const chunkHeaderSchema: z.ZodType<ChunkHeader> = z.object({
  type: z.literal('ASSET_CHUNK'),
  id: assetId,
  mime: z.string().max(80),
  size: z.number().int().min(0).max(64 * 1024 * 1024),
  index: z.number().int().min(0),
  total: z.number().int().min(1).max(8192),
  checksum: assetId,
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function parseClientMessage(text: string): ClientMessage | null {
  const r = clientMessageSchema.safeParse(parseJson(text));
  return r.success ? r.data : null;
}

export function parseServerMessage(text: string): ServerMessage | null {
  const r = serverMessageSchema.safeParse(parseJson(text));
  return r.success ? r.data : null;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeChunk(header: ChunkHeader, payload: Uint8Array): ArrayBuffer {
  const head = encoder.encode(JSON.stringify(header));
  const out = new Uint8Array(4 + head.length + payload.length);
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  out.set(payload, 4 + head.length);
  return out.buffer;
}

export function decodeChunk(buf: ArrayBuffer): { header: ChunkHeader; payload: Uint8Array } | null {
  if (buf.byteLength < 4) return null;
  const len = new DataView(buf).getUint32(0);
  if (len > 2048 || 4 + len > buf.byteLength) return null;
  const r = chunkHeaderSchema.safeParse(parseJson(decoder.decode(new Uint8Array(buf, 4, len))));
  if (!r.success) return null;
  return { header: r.data, payload: new Uint8Array(buf, 4 + len) };
}

/** Versioned world op → the message that announces it. */
export function opMessage(op: WorldOp, v: number): ServerMessage {
  switch (op.op) {
    case 'objectCreate':
      return { type: 'OBJECT_CREATE', version: v, object: op.object };
    case 'objectUpdate':
      return { type: 'OBJECT_UPDATE', version: v, object: op.object };
    case 'objectDelete':
      return { type: 'OBJECT_DELETE', version: v, id: op.id };
    case 'varSet':
      return { type: 'VARS_UPDATE', version: v, name: op.name, value: op.value };
    case 'roomUpdate':
      return { type: 'ROOM_UPDATE', version: v, name: op.name, room: op.room };
  }
}

/** The inverse of `opMessage`, or null for non-op messages. */
export function messageOp(msg: ServerMessage): { op: WorldOp; version: number } | null {
  switch (msg.type) {
    case 'OBJECT_CREATE':
      return { op: { op: 'objectCreate', object: msg.object }, version: msg.version };
    case 'OBJECT_UPDATE':
      return { op: { op: 'objectUpdate', object: msg.object }, version: msg.version };
    case 'OBJECT_DELETE':
      return { op: { op: 'objectDelete', id: msg.id }, version: msg.version };
    case 'VARS_UPDATE':
      return { op: { op: 'varSet', name: msg.name, value: msg.value }, version: msg.version };
    case 'ROOM_UPDATE':
      return { op: { op: 'roomUpdate', name: msg.name, room: msg.room }, version: msg.version };
    default:
      return null;
  }
}

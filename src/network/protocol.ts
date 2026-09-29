/**
 * Wire protocol between a client and a room authority (on the Anti-void server over WebSocket, or
 * in the host's tab over WebRTC in the GitHub Pages build — the messages are identical).
 *
 * Text frames carry JSON messages; binary frames carry asset chunks:
 *   [u32 header length][UTF-8 JSON ChunkHeader][raw bytes]
 * Every incoming frame is validated; invalid frames are counted and dropped, never trusted.
 */
import { z } from 'zod';
import { PROTOCOL_VERSION } from '../config/net';
import { fxSchema, MAX_FADE, type Fx, type WorldOp } from '../core/ops';
import { ambienceSchema, characterSchema, LIMITS, musicSchema, musicTrackSchema, objectSchema, playerInfoSchema, playerStateSchema, roomSurfacesSchema, subspaceSchema, varValueSchema, vec2 } from '../model/schemas';
import type { CharacterData, Vec2 } from '../types/character';
import type { VarValue } from '../types/interaction';
import type { PlayerInfo, PlayerRole, PlayerState } from '../types/player';
import type { ChatMessage, GuestbookDraft, GuestbookEntry, KickReason, ModerationAction, MusicControl, RoomInfo, RoomMember, RoomSettings, SettingsPatch } from '../types/room';
import type { MusicMode, MusicTrack, RoomAmbience, RoomDimensions, RoomSurfaces, SubspaceData, SubspaceObject } from '../types/subspace';
import type { TriggerType } from '../types/interaction';

export { PROTOCOL_VERSION };

export type ErrorCode =
  | 'roomNotFound'
  | 'roomFull'
  | 'version'
  | 'forbidden'
  | 'invalid'
  | 'server'
  | 'unauthorized'
  | 'banned'
  | 'notAllowed'
  | 'passwordRequired'
  | 'wrongPassword'
  | 'handleTaken'
  | 'ownerAway'
  | 'muted'
  | 'chatOff'
  | 'tooFast'
  | 'guestbookOff';

export interface PlayerSnapshot {
  info: PlayerInfo;
  character: CharacterData;
  state: PlayerState | null;
}

/** What the admin asks of the authority: /hide, /say and /sayall. */
export type AdminRequest =
  | { action: 'hide'; on: boolean }
  | { action: 'announce'; text: string; all: boolean }
  /** /goto @nick and /pull @nick: to the player, or the player here — in any running subspace. */
  | { action: 'goto' | 'pull'; username: string };

/** Where someone is sent: a subspace and a spot in it (a Blinkie's arrival, in effect). */
export interface AdminDestination {
  handle: string;
  arrival: { x: number; z: number };
}

/** The authority's answer to /goto and /pull. */
export type AdminResult =
  | ({ kind: 'goto'; username: string } & AdminDestination)
  | { kind: 'pulled'; username: string }
  | { kind: 'error'; error: 'notFound' | 'self' | 'staff'; username: string };

const adminRequestSchema: z.ZodType<AdminRequest> = z.discriminatedUnion('action', [
  z.object({ action: z.literal('hide'), on: z.boolean() }),
  z.object({ action: z.literal('announce'), text: z.string().min(1).max(LIMITS.maxChat), all: z.boolean() }),
  z.object({ action: z.enum(['goto', 'pull']), username: z.string().min(1).max(40) }),
]);

const destinationSchema = z.object({ handle: z.string().min(1).max(64), arrival: z.object({ x: z.number().finite(), z: z.number().finite() }) });

/** The admin's announcement, shown as a banner over the game. */
export interface Announcement {
  id: string;
  text: string;
  from: { name: string; username: string };
  /** Sent to every subspace, not only this one. */
  all: boolean;
}

/** Client → authority. */
export type ClientMessage =
  | {
      type: 'HELLO';
      proto: number;
      /** P2P: the browser's player id. On the server the account behind the socket wins. */
      playerId: string;
      token: string | null;
      /** @handle or stable id of the subspace. */
      room: string;
      password: string | null;
      character: CharacterData;
      /** The admin comes in already invisible (it stays on through a Blinkie); ignored for others. */
      hidden?: boolean;
    }
  | { type: 'PLAYER_MOVE'; s: PlayerState }
  /** The admin's chat commands that need the authority (admins only). */
  | { type: 'ADMIN'; cmd: AdminRequest }
  | { type: 'CHARACTER_DATA'; character: CharacterData }
  | { type: 'INTERACTION'; objectId: string; trigger: TriggerType }
  | { type: 'OBJECT_CREATE'; object: SubspaceObject }
  | { type: 'OBJECT_UPDATE'; object: SubspaceObject }
  | { type: 'OBJECT_DELETE'; id: string }
  /** Drag in the editor's object list: the object goes to `index` (later ones draw over earlier ones). */
  | { type: 'OBJECT_MOVE'; id: string; index: number }
  | { type: 'ROOM_UPDATE'; name: string; room: RoomDimensions }
  /** The owner loads a whole different world into the running room (same @id, same guests). */
  | { type: 'ROOM_REPLACE'; subspace: SubspaceData }
  | { type: 'MUSIC_CONFIG'; mode: MusicMode; volume: number; tracks: MusicTrack[] }
  | { type: 'MUSIC'; control: MusicControl }
  /** Floor, walls and ceiling: colours and tiled pictures. */
  | { type: 'SURFACES'; surfaces: RoomSurfaces }
  /** Where Матии appear when they come in. */
  | { type: 'SPAWN'; spawn: Vec2 }
  /** Fog, light and what floats in the air. */
  | { type: 'AMBIENCE'; ambience: RoomAmbience }
  /** An editor sets a subspace variable by hand (the variables panel of the object editor). */
  | { type: 'VAR_SET'; name: string; value: VarValue }
  | { type: 'MODERATE'; action: ModerationAction; target: RoomMember }
  | { type: 'SETTINGS'; patch: SettingsPatch }
  | { type: 'CHAT'; text: string }
  | { type: 'GUESTBOOK_OPEN' }
  | { type: 'GUESTBOOK_POST'; entry: GuestbookDraft }
  | { type: 'GUESTBOOK_DELETE'; id: string }
  | { type: 'ASSET_REQUEST'; ids: string[] }
  | { type: 'ASSET_MISSING'; id: string }
  | { type: 'RESYNC' }
  /** `rtt`: the round trip this client last measured, ms — the authority shares it in PLAYERS_PING. */
  | { type: 'PING'; t: number; rtt?: number };

/** Authority → client. */
export type ServerMessage =
  | {
      type: 'ROOM_STATE';
      room: RoomInfo;
      selfId: string;
      version: number;
      subspace: SubspaceData;
      players: PlayerSnapshot[];
      role: PlayerRole;
      /** Authority clock (ms since epoch) — music playback is expressed on it. */
      now: number;
    }
  | { type: 'ROOM_INFO'; room: RoomInfo }
  | { type: 'SETTINGS'; settings: RoomSettings }
  | { type: 'SETTINGS_RESULT'; ok: boolean; error: ErrorCode | null }
  | { type: 'ROLE'; role: PlayerRole }
  | { type: 'KICKED'; reason: KickReason }
  | { type: 'CHAT'; message: ChatMessage }
  | { type: 'GUESTBOOK'; entries: GuestbookEntry[]; enabled: boolean; canModerate: boolean }
  | { type: 'GUESTBOOK_RESULT'; ok: boolean; error: ErrorCode | null }
  | { type: 'PLAYER_JOIN'; player: PlayerInfo; character: CharacterData }
  | { type: 'PLAYER_UPDATE'; player: PlayerInfo }
  | { type: 'PLAYER_LEAVE'; playerId: string }
  | { type: 'PLAYER_MOVE'; playerId: string; s: PlayerState }
  | { type: 'CHARACTER_DATA'; playerId: string; character: CharacterData }
  | { type: 'OBJECT_CREATE'; version: number; object: SubspaceObject }
  | { type: 'OBJECT_UPDATE'; version: number; object: SubspaceObject }
  | { type: 'OBJECT_DELETE'; version: number; id: string }
  | { type: 'OBJECT_MOVE'; version: number; id: string; index: number }
  | { type: 'VARS_UPDATE'; version: number; name: string; value: VarValue }
  | { type: 'ROOM_UPDATE'; version: number; name: string; room: RoomDimensions }
  | { type: 'MUSIC_UPDATE'; version: number; music: SubspaceData['music'] }
  | { type: 'SURFACES_UPDATE'; version: number; surfaces: RoomSurfaces }
  | { type: 'SPAWN_UPDATE'; version: number; spawn: Vec2 }
  | { type: 'AMBIENCE_UPDATE'; version: number; ambience: RoomAmbience; fade: number }
  | { type: 'FX'; fx: Fx }
  | { type: 'ASSET_REQUEST'; ids: string[] }
  | { type: 'ASSET_MISSING'; id: string }
  | { type: 'ERROR'; code: ErrorCode }
  | { type: 'PONG'; t: number; now: number }
  /** Everyone's connection: player id → round trip, ms (the Tab list shows it as bars). */
  | { type: 'PLAYERS_PING'; pings: Record<string, number> }
  /** The admin's own state as the authority keeps it: invisible or not. */
  | { type: 'ADMIN_STATE'; hidden: boolean }
  | { type: 'ANNOUNCE'; announcement: Announcement }
  | { type: 'ADMIN_RESULT'; result: AdminResult }
  /** The admin's /pull: go there now (a Blinkie without a Blinkie). */
  | ({ type: 'SUMMONED'; by: string } & AdminDestination);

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
const objectIndex = z.number().int().min(0).max(LIMITS.maxObjects);
const room = z.object({ width: z.number().min(2).max(60), depth: z.number().min(2).max(60), height: z.number().min(2).max(20) });
const triggerType = z.enum(['click', 'interact', 'touch', 'proximity', 'enterArea', 'leaveArea']);
const errorCode = z.enum([
  'roomNotFound',
  'roomFull',
  'version',
  'forbidden',
  'invalid',
  'server',
  'unauthorized',
  'banned',
  'notAllowed',
  'passwordRequired',
  'wrongPassword',
  'handleTaken',
  'ownerAway',
  'muted',
  'chatOff',
  'tooFast',
  'guestbookOff',
]);
const role = z.enum(['owner', 'admin', 'editor', 'guest']);
const member = z.object({ id: pid, username: z.string().max(40) });
const assetOrNull = assetIdOrNull();
function assetIdOrNull() {
  return z.string().regex(/^[0-9a-f]{64}$/).nullable();
}
export const guestbookDraftSchema: z.ZodType<GuestbookDraft> = z.object({
  text: z.string().max(LIMITS.maxGuestbookText),
  portrait: assetOrNull,
  drawing: assetOrNull,
  link: z.string().max(40).nullable(),
});
export const guestbookEntrySchema: z.ZodType<GuestbookEntry> = z.object({
  id: pid,
  authorId: pid,
  username: z.string().max(40),
  matiaName: z.string().max(64),
  text: z.string().max(LIMITS.maxGuestbookText),
  portrait: assetOrNull,
  drawing: assetOrNull,
  link: z.string().max(40).nullable(),
  createdAt: z.string().max(40),
});
const roomInfo = z.object({ id: pid, handle: z.string().max(40), name: z.string().max(64) });
const nameList = z.array(z.string().min(1).max(64)).max(500);
const accessMode = z.enum(['public', 'link', 'whitelist', 'private']);

const musicControl = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('play'), trackId: pid.nullable() }),
  z.object({ kind: z.literal('pause') }),
  z.object({ kind: z.literal('next') }),
  z.object({ kind: z.literal('prev') }),
  z.object({ kind: z.literal('ended'), trackId: pid }),
]);

export const clientMessageSchema: z.ZodType<ClientMessage> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('HELLO'),
    proto: z.number().int(),
    playerId: pid,
    token: z.string().min(16).max(128).nullable(),
    room: z.string().min(1).max(64),
    password: z.string().max(128).nullable(),
    character: characterSchema,
    hidden: z.boolean().optional(),
  }),
  z.object({ type: z.literal('ADMIN'), cmd: adminRequestSchema }),
  z.object({ type: z.literal('PLAYER_MOVE'), s: playerStateSchema }),
  z.object({ type: z.literal('CHARACTER_DATA'), character: characterSchema }),
  z.object({ type: z.literal('INTERACTION'), objectId: pid, trigger: triggerType }),
  z.object({ type: z.literal('OBJECT_CREATE'), object: objectSchema }),
  z.object({ type: z.literal('OBJECT_UPDATE'), object: objectSchema }),
  z.object({ type: z.literal('OBJECT_DELETE'), id: pid }),
  z.object({ type: z.literal('OBJECT_MOVE'), id: pid, index: objectIndex }),
  z.object({ type: z.literal('ROOM_UPDATE'), name: z.string().max(64), room }),
  z.object({ type: z.literal('ROOM_REPLACE'), subspace: subspaceSchema }),
  z.object({
    type: z.literal('MUSIC_CONFIG'),
    mode: z.enum(['one', 'list', 'shuffle']),
    volume: z.number().min(0).max(1),
    tracks: z.array(musicTrackSchema).max(LIMITS.maxTracks),
  }),
  z.object({ type: z.literal('MUSIC'), control: musicControl }),
  z.object({ type: z.literal('SURFACES'), surfaces: roomSurfacesSchema }),
  z.object({ type: z.literal('SPAWN'), spawn: vec2 }),
  z.object({ type: z.literal('AMBIENCE'), ambience: ambienceSchema }),
  z.object({ type: z.literal('VAR_SET'), name: z.string().trim().min(1).max(LIMITS.maxVarName), value: varValueSchema }),
  z.object({ type: z.literal('MODERATE'), action: z.enum(['kick', 'ban', 'unban', 'makeEditor', 'removeEditor', 'mute', 'unmute']), target: member }),
  z.object({
    type: z.literal('SETTINGS'),
    patch: z.object({
      name: z.string().max(64).optional(),
      handle: z.string().max(40).optional(),
      access: accessMode.optional(),
      password: z.string().max(128).nullable().optional(),
      whitelist: nameList.optional(),
      editors: nameList.optional(),
      openWhenAway: z.boolean().optional(),
      chatEnabled: z.boolean().optional(),
      guestbookEnabled: z.boolean().optional(),
    }),
  }),
  z.object({ type: z.literal('CHAT'), text: z.string().min(1).max(LIMITS.maxChat) }),
  z.object({ type: z.literal('GUESTBOOK_OPEN') }),
  z.object({ type: z.literal('GUESTBOOK_POST'), entry: guestbookDraftSchema }),
  z.object({ type: z.literal('GUESTBOOK_DELETE'), id: pid }),
  z.object({ type: z.literal('ASSET_REQUEST'), ids: z.array(assetId).max(256) }),
  z.object({ type: z.literal('ASSET_MISSING'), id: assetId }),
  z.object({ type: z.literal('RESYNC') }),
  z.object({ type: z.literal('PING'), t: z.number(), rtt: z.number().min(0).max(60_000).optional() }),
]);

const snapshot = z.object({ info: playerInfoSchema, character: characterSchema, state: playerStateSchema.nullable() });

export const roomSettingsSchema: z.ZodType<RoomSettings> = z.object({
  handle: z.string().max(40),
  name: z.string().max(64),
  access: accessMode,
  hasPassword: z.boolean(),
  openWhenAway: z.boolean(),
  chatEnabled: z.boolean(),
  guestbookEnabled: z.boolean(),
  whitelist: z.array(member).max(500),
  editors: z.array(member).max(500),
  bans: z.array(member).max(5000),
  mutes: z.array(member).max(5000),
});

export const serverMessageSchema: z.ZodType<ServerMessage> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ROOM_STATE'),
    room: roomInfo,
    selfId: pid,
    version,
    subspace: subspaceSchema,
    players: z.array(snapshot).max(64),
    role,
    now: z.number(),
  }),
  z.object({ type: z.literal('ROOM_INFO'), room: roomInfo }),
  z.object({ type: z.literal('SETTINGS'), settings: roomSettingsSchema }),
  z.object({ type: z.literal('SETTINGS_RESULT'), ok: z.boolean(), error: errorCode.nullable() }),
  z.object({ type: z.literal('ROLE'), role }),
  z.object({ type: z.literal('KICKED'), reason: z.enum(['kick', 'ban', 'access', 'account', 'elsewhere', 'staff']) }),
  z.object({
    type: z.literal('CHAT'),
    message: z.object({ id: pid, from: z.object({ id: pid, name: z.string().max(64), username: z.string().max(40) }), text: z.string().max(LIMITS.maxChat), at: z.number() }),
  }),
  z.object({ type: z.literal('GUESTBOOK'), entries: z.array(guestbookEntrySchema).max(LIMITS.maxGuestbookEntries), enabled: z.boolean(), canModerate: z.boolean() }),
  z.object({ type: z.literal('GUESTBOOK_RESULT'), ok: z.boolean(), error: errorCode.nullable() }),
  z.object({ type: z.literal('PLAYER_JOIN'), player: playerInfoSchema, character: characterSchema }),
  z.object({ type: z.literal('PLAYER_UPDATE'), player: playerInfoSchema }),
  z.object({ type: z.literal('PLAYER_LEAVE'), playerId: pid }),
  z.object({ type: z.literal('PLAYER_MOVE'), playerId: pid, s: playerStateSchema }),
  z.object({ type: z.literal('CHARACTER_DATA'), playerId: pid, character: characterSchema }),
  z.object({ type: z.literal('OBJECT_CREATE'), version, object: objectSchema }),
  z.object({ type: z.literal('OBJECT_UPDATE'), version, object: objectSchema }),
  z.object({ type: z.literal('OBJECT_DELETE'), version, id: pid }),
  z.object({ type: z.literal('OBJECT_MOVE'), version, id: pid, index: objectIndex }),
  z.object({ type: z.literal('VARS_UPDATE'), version, name: z.string().min(1).max(40), value: varValueSchema }),
  z.object({ type: z.literal('ROOM_UPDATE'), version, name: z.string().max(64), room }),
  z.object({ type: z.literal('MUSIC_UPDATE'), version, music: musicSchema }),
  z.object({ type: z.literal('SURFACES_UPDATE'), version, surfaces: roomSurfacesSchema }),
  z.object({ type: z.literal('SPAWN_UPDATE'), version, spawn: vec2 }),
  z.object({ type: z.literal('AMBIENCE_UPDATE'), version, ambience: ambienceSchema, fade: z.number().min(0).max(MAX_FADE) }),
  z.object({ type: z.literal('FX'), fx: fxSchema }),
  z.object({ type: z.literal('ASSET_REQUEST'), ids: z.array(assetId).max(256) }),
  z.object({ type: z.literal('ASSET_MISSING'), id: assetId }),
  z.object({ type: z.literal('ERROR'), code: errorCode }),
  z.object({ type: z.literal('PONG'), t: z.number(), now: z.number() }),
  z.object({ type: z.literal('PLAYERS_PING'), pings: z.record(z.string().max(64), z.number().min(0).max(60_000)) }),
  z.object({ type: z.literal('ADMIN_STATE'), hidden: z.boolean() }),
  z.object({
    type: z.literal('ADMIN_RESULT'),
    result: z.discriminatedUnion('kind', [
      destinationSchema.extend({ kind: z.literal('goto'), username: z.string().max(40) }),
      z.object({ kind: z.literal('pulled'), username: z.string().max(40) }),
      z.object({ kind: z.literal('error'), error: z.enum(['notFound', 'self', 'staff']), username: z.string().max(40) }),
    ]),
  }),
  destinationSchema.extend({ type: z.literal('SUMMONED'), by: z.string().max(40) }),
  z.object({
    type: z.literal('ANNOUNCE'),
    announcement: z.object({ id: pid, text: z.string().min(1).max(LIMITS.maxChat), from: z.object({ name: z.string().max(80), username: z.string().max(40) }), all: z.boolean() }),
  }),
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
    case 'objectMove':
      return { type: 'OBJECT_MOVE', version: v, id: op.id, index: op.index };
    case 'varSet':
      return { type: 'VARS_UPDATE', version: v, name: op.name, value: op.value };
    case 'roomUpdate':
      return { type: 'ROOM_UPDATE', version: v, name: op.name, room: op.room };
    case 'musicSet':
      return { type: 'MUSIC_UPDATE', version: v, music: op.music };
    case 'surfacesSet':
      return { type: 'SURFACES_UPDATE', version: v, surfaces: op.surfaces };
    case 'spawnSet':
      return { type: 'SPAWN_UPDATE', version: v, spawn: op.spawn };
    case 'ambienceSet':
      return { type: 'AMBIENCE_UPDATE', version: v, ambience: op.ambience, fade: op.fade };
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
    case 'OBJECT_MOVE':
      return { op: { op: 'objectMove', id: msg.id, index: msg.index }, version: msg.version };
    case 'VARS_UPDATE':
      return { op: { op: 'varSet', name: msg.name, value: msg.value }, version: msg.version };
    case 'ROOM_UPDATE':
      return { op: { op: 'roomUpdate', name: msg.name, room: msg.room }, version: msg.version };
    case 'MUSIC_UPDATE':
      return { op: { op: 'musicSet', music: msg.music }, version: msg.version };
    case 'SURFACES_UPDATE':
      return { op: { op: 'surfacesSet', surfaces: msg.surfaces }, version: msg.version };
    case 'SPAWN_UPDATE':
      return { op: { op: 'spawnSet', spawn: msg.spawn }, version: msg.version };
    case 'AMBIENCE_UPDATE':
      return { op: { op: 'ambienceSet', ambience: msg.ambience, fade: msg.fade }, version: msg.version };
    default:
      return null;
  }
}

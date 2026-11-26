/**
 * Wire protocol between a client and a room authority (on the Anti-void server over WebSocket, or
 * in the host's tab over WebRTC in the GitHub Pages build — the messages are identical).
 *
 * Text frames carry JSON messages; binary frames carry asset chunks:
 *   [u32 header length][UTF-8 JSON ChunkHeader][raw bytes]
 * Every incoming frame is validated; invalid frames are counted and dropped, never trusted.
 */
import { z } from 'zod';
import { LOWERSPACE } from '../config/lowerspace';
import { PROTOCOL_VERSION } from '../config/net';
import { fxSchema, MAX_FADE, type Fx, type WorldOp } from '../core/ops';
import { badgeDataSchema, type BadgeView } from '../model/badges';
import { GIFT_MODES, type GiftMode } from '../game/gift/giftBrain';
import { windowLookSchema, type WindowLook } from '../model/look';
import { achievementSchema, ambienceSchema, characterSchema, LIMITS, musicSchema, musicTrackSchema, objectSchema, playerInfoSchema, playerStateSchema, roomDimensionsSchema, roomSurfacesSchema, subspaceSchema, logicSleepSchema, spawnSchema, varDefSchema, varValueSchema } from '../model/schemas';
import type { CharacterData } from '../types/character';
import type { HeldItem, VarDef, VarScope, VarValue } from '../types/interaction';
import type { PlayerInfo, PlayerRole, PlayerState } from '../types/player';
import type { ChatMessage, GuestbookDraft, GuestbookEntry, KickReason, ModerationAction, MusicControl, RoomInfo, RoomMember, RoomSettings, SettingsPatch } from '../types/room';
import type { Achievement, LogicSleep, MusicMode, MusicTrack, RoomAmbience, RoomDimensions, RoomSurfaces, SpawnPoint, SubspaceData, SubspaceObject } from '../types/subspace';
import type { LogEntry } from '../interaction/engine';

/** A snocubelet on the wire: its id, where its middle is and how fast it goes, m and m/s. */
export interface CubeletSnap {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export { PROTOCOL_VERSION };

/** A row of a leaderboard: the player's @name, the Матия they last played as there, the value. */
export interface BoardRow {
  username: string;
  name: string;
  value: VarValue;
}

/** Why the server wouldn't keep an upload. */
export type UploadRefusal = { code: 'fileTooBig'; mb: number } | { code: 'storageFull'; used: number; limit: number } | { code: 'uploadLimit' };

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
  | 'adultOnly'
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
  | { action: 'goto' | 'pull'; username: string }
  /** /summon: Церетэл drops in here now (what the half-hourly roll does on a hit). */
  | { action: 'summon' };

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
  z.object({ action: z.literal('summon') }),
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

/** A room copy kept in the client: whose epoch, which room, at which version. */
export interface RoomCacheKey {
  epoch: string;
  id: string;
  version: number;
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
      /**
       * The copy of this room the client keeps from an earlier visit (see ROOM_STATE `epoch`): when it
       * is still current, or a few ops behind, the room is not sent again.
       */
      cache?: RoomCacheKey;
    }
  | { type: 'PLAYER_MOVE'; s: PlayerState }
  /** The admin's chat commands that need the authority (admins only). */
  | { type: 'ADMIN'; cmd: AdminRequest }
  /** A click on the visiting Церетэл (`id` of his visit): the server hands out his badge. */
  | { type: 'CERETEEL_CATCH'; id: string }
  /** A click on this player's New Year 2027 gift (GIFT): the room checks the distance and opens it. */
  | { type: 'GIFT_CATCH'; id: string }
  /** Out in the void as far as Lowerspace: the room checks where the Матия is and lets her go down (LOWER_PASS). */
  | { type: 'LOWER_ENTER' }
  /** Down in Lowerspace a running figure has caught the Матия: the stay ends at once, without «Тьма». */
  | { type: 'LOWER_CAUGHT' }
  | { type: 'CHARACTER_DATA'; character: CharacterData }
  /** `ruleId`: a zone crossing names the one rule whose zone it was. Signals never come from a client. */
  | { type: 'INTERACTION'; objectId: string; trigger: PlayerTrigger; ruleId?: string }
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
  | { type: 'SPAWN'; spawn: SpawnPoint }
  /** Fog, light and what floats in the air. */
  | { type: 'AMBIENCE'; ambience: RoomAmbience }
  /** An editor sets a subspace variable by hand (the variables panel of the object editor). */
  | { type: 'VAR_SET'; name: string; value: VarValue }
  /** An editor takes a subspace variable out. */
  | { type: 'VAR_DELETE'; name: string }
  /** An editor saves the room's variable list. */
  | { type: 'VAR_DEFS'; defs: VarDef[] }
  /** An editor saves the room's achievements. */
  | { type: 'ACHIEVEMENTS'; achievements: Achievement[] }
  | { type: 'WINDOW_LOOK'; look: WindowLook | null }
  /** An editor sets a player's variable by hand (the live variables panel). */
  | { type: 'PLAYER_VAR_SET'; playerId: string; name: string; value: VarValue }
  /** An editor resets a player variable for everyone (remembered values too). */
  | { type: 'PLAYER_VAR_RESET'; name: string }
  /** Calls a variable by a new name everywhere in the room (a player's saved values move too). */
  | { type: 'VAR_RENAME'; scope: VarScope; from: string; to: string }
  /** The player's answer to a menu (`choice`: the button) or a question (`text`); neither = closed. */
  | { type: 'PROMPT_ANSWER'; id: string; choice?: number; text?: string }
  /** An editor plays as a guest (true) or stops (false). */
  | { type: 'AS_GUEST'; on: boolean }
  /** The player throws away what they hold (if it may be thrown away). */
  | { type: 'DROP_ITEM' }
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
      /**
       * Absent when the client's cached copy (HELLO `cache`) was good: `version` is then that copy's,
       * and the ops after it follow as usual.
       */
      subspace?: SubspaceData;
      players: PlayerSnapshot[];
      role: PlayerRole;
      /** Authority clock (ms since epoch) — music playback is expressed on it. */
      now: number;
      /** The server's room-cache epoch: a copy may be kept and offered back under it (absent: don't keep one). */
      epoch?: string;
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
  /**
   * An objectUpdate as only the top-level fields that changed (`unset`: the ones taken away): a
   * pushed box or an NPC's new walk without its whole rules and brain each time.
   */
  | { type: 'OBJECT_PATCH'; version: number; id: string; set: Record<string, unknown>; unset?: string[] }
  | { type: 'OBJECT_DELETE'; version: number; id: string }
  | { type: 'OBJECT_MOVE'; version: number; id: string; index: number }
  | { type: 'VARS_UPDATE'; version: number; name: string; value: VarValue }
  | { type: 'VARS_DELETE'; version: number; name: string }
  | { type: 'VAR_DEFS'; version: number; defs: VarDef[] }
  | { type: 'ACHIEVEMENTS'; version: number; achievements: Achievement[] }
  | { type: 'WINDOW_LOOK'; version: number; look: WindowLook | null }
  /** Someone in the room earned an achievement (they see a card, everyone a line in the chat). */
  | { type: 'ACHIEVEMENT_EARNED'; playerId: string; name: string; username: string; achievement: Achievement }
  /** The room's leaderboards: each board object's rows, best first. */
  | { type: 'BOARDS'; boards: Record<string, BoardRow[]> }
  | { type: 'LOGIC_SLEEP'; version: number; logic: LogicSleep | null }
  | { type: 'ROOM_UPDATE'; version: number; name: string; room: RoomDimensions }
  | { type: 'MUSIC_UPDATE'; version: number; music: SubspaceData['music'] }
  | { type: 'SURFACES_UPDATE'; version: number; surfaces: RoomSurfaces }
  | { type: 'SPAWN_UPDATE'; version: number; spawn: SpawnPoint }
  | { type: 'AMBIENCE_UPDATE'; version: number; ambience: RoomAmbience; fade: number }
  | { type: 'FX'; fx: Fx }
  /** What the rules just did and why not, for those who may edit the room (the editor's log). */
  | { type: 'LOGIC_LOG'; at: number; entries: LogEntry[] }
  /** A menu or a question for this player; null takes the open one away. */
  | { type: 'PROMPT'; prompt: PromptView | null }
  /** Players' variables: everyone's for editors, your own for the rest. `replace`: a full list, not changes. */
  | { type: 'PLAYER_VARS'; players: Record<string, Record<string, VarValue>>; replace?: boolean }
  /** Your own spawn point in this subspace, set by «Изменить точку спавна» (null: the room's). */
  | { type: 'MY_SPAWN'; spawn: SpawnPoint | null }
  /** Whether you play as a guest now. */
  | { type: 'AS_GUEST'; on: boolean }
  /** What everyone in the room holds (players holding nothing are left out). */
  | { type: 'PLAYER_ITEMS'; items: Record<string, HeldItem> }
  /** What the rules are waiting for (paused rules and when they go on), for editors. */
  | { type: 'LOGIC_WAITS'; waits: { objectId: string; ruleId: string; at: number }[] }
  | { type: 'ASSET_REQUEST'; ids: string[] }
  | { type: 'ASSET_MISSING'; id: string }
  | { type: 'ERROR'; code: ErrorCode }
  | { type: 'UPLOAD_REFUSED'; refusal: UploadRefusal }
  | { type: 'PONG'; t: number; now: number }
  /** Everyone's connection: player id → round trip, ms (the Tab list shows it as bars). */
  | { type: 'PLAYERS_PING'; pings: Record<string, number> }
  /** The admin's own state as the authority keeps it: invisible or not. */
  | { type: 'ADMIN_STATE'; hidden: boolean }
  | { type: 'ANNOUNCE'; announcement: Announcement }
  /** The staff has shut this player's chat: until when (ms) and why. Sent when they try to write. */
  | { type: 'STAFF_MUTED'; until: number; reason: string }
  /** The staff left this player a message: ask the server for it now. */
  | { type: 'NOTICE' }
  | { type: 'ADMIN_RESULT'; result: AdminResult }
  /** The admin's /pull: go there now (a Blinkie without a Blinkie). */
  | ({ type: 'SUMMONED'; by: string } & AdminDestination)
  /**
   * Церетэл drops in: where on the floor plan, and how high (0 the floor, 1 as high as he fits under
   * the ceiling - each client knows his height). Played by every client the same way, then gone.
   */
  | { type: 'CERETEEL_VISIT'; id: string; x: number; z: number; lift: number }
  /** A badge this player has just earned here (its award scene plays at once). */
  | { type: 'BADGE'; badge: BadgeView }
  /**
   * The New Year 2027 gift waiting here for this player only (no one else is told): where it is and
   * how it moves (sent a few times a second), and what it does (`mode`, see game/gift/giftBrain.ts).
   * `cue` = a one-shot to play now (the start, the jump). `count` = gifts already opened in subspaces.
   */
  | { type: 'GIFT'; id: string; gift: 1 | 2 | 3; x: number; z: number; vx: number; vz: number; mode: GiftMode; cue?: 'notice' | 'jump'; count: number }
  /** The gift was caught: it opens (`count` of 3 now); the third holds the badge «2027», the second the emote `emote` (newly earned). */
  /** `kolpak`: the gift put the New Year колпак on (model/kolpak.ts). */
  | { type: 'GIFT_OPEN'; id: string; count: number; badge: BadgeView | null; emote?: string; kolpak?: true }
  /** The gift can no longer be caught here (caught in another tab): it goes. */
  | { type: 'GIFT_GONE'; id: string }
  /** The room believed it: the server will let this player into Lowerspace, shortly and once. */
  | { type: 'LOWER_PASS' }
  /**
   * Lowerspace, before ROOM_STATE: when this player came in (authority clock, ms), how long the walk
   * before the music box is, and where they come down. The rest of the stay follows from these (lowerTimeline).
   */
  | { type: 'LOWERSPACE'; since: number; walkMs: number; spawn: { x: number; z: number }; shades: CharacterData[] }
  /** Snocubelets in Lowerspace that moved: where they are and how they fly (the rest lie where the world put them). */
  | { type: 'CUBELETS'; c: CubeletSnap[] };

/** A menu or a question as the player sees it (the signals stay on the authority). */
export type PromptView =
  /**
   * `talk`: a line of an NPC's dialogue: typed out letter by letter, the card stays between lines;
   * a button with no words says «Дальше» (`more: 'next'`) or «Пока» (`'end'`).
   */
  | { id: string; kind: 'menu'; title: string; text: string; buttons: { label: string; price: string; image: string | null }[]; look?: WindowLook; talk?: true; more?: 'next' | 'end'; image?: string; imageSize?: number; imageOffsetX?: number; imageOffsetY?: number }
  | { id: string; kind: 'ask'; text: string; look?: WindowLook; image?: string };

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
const badgeViewSchema = z.object({ id: z.string().max(40), data: badgeDataSchema, gotAt: z.string().max(40), owners: z.number().int().min(0) });
const wornItem = z.object({ name: z.string().max(LIMITS.maxItemName), image: z.string().regex(/^[0-9a-f]{64}$/).nullable(), droppable: z.boolean(), pixelArt: z.boolean().optional() });
const promptView: z.ZodType<PromptView> = z.discriminatedUnion('kind', [
  z.object({
    id: z.string().min(1).max(40),
    kind: z.literal('menu'),
    title: z.string().max(LIMITS.maxMenuTitle),
    text: z.string().max(LIMITS.maxText),
    buttons: z.array(z.object({ label: z.string().max(LIMITS.maxNpcAnswer), price: z.string().max(LIMITS.maxMenuPrice), image: z.string().regex(/^[0-9a-f]{64}$/).nullable() })).max(LIMITS.maxMenuButtons),
    look: windowLookSchema.optional(),
    talk: z.literal(true).optional(),
    more: z.enum(['next', 'end']).optional(),
    image: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    imageSize: z.number().min(1).max(1000).optional(),
    imageOffsetX: z.number().min(-100).max(100).optional(),
    imageOffsetY: z.number().min(-100).max(100).optional(),
  }),
  z.object({ id: z.string().min(1).max(40), kind: z.literal('ask'), text: z.string().max(LIMITS.maxText), look: windowLookSchema.optional(), image: z.string().regex(/^[0-9a-f]{64}$/).optional() }),
]);
/** The most log lines one LOGIC_LOG carries (a longer run sends its first ones). */
export const LOG_BATCH = 100;
const assetId = z.string().regex(/^[0-9a-f]{64}$/);
const version = z.number().int().min(0);
const lowerCoord = z.number().min(-LIMITS.lowerCoord).max(LIMITS.lowerCoord);
const objectIndex = z.number().int().min(0).max(LIMITS.maxObjects + LIMITS.maxGroups);
const room = roomDimensionsSchema;
const playerTrigger = z.enum(['click', 'interact', 'touch', 'zone', 'useItem']);
/** The triggers a player may report; `signal` only ever comes from another rule. */
export type PlayerTrigger = z.infer<typeof playerTrigger>;
const logEntry: z.ZodType<LogEntry> = z.object({
  objectId: pid,
  ruleId: pid.nullable(),
  outcome: z.enum(['fired', 'else', 'failed', 'cooldown', 'busy', 'depth', 'budget', 'resumed', 'far', 'cancelled', 'unreachable']),
  trigger: z.enum(['click', 'interact', 'touch', 'zone', 'signal', 'chat', 'roomStart', 'every', 'clock', 'varChanged', 'playerJoin', 'playerLeave', 'useItem', 'itemDropped']),
  playerId: z.string().max(64),
  depth: z.number().int().min(0).max(64),
  signal: z.string().max(LIMITS.maxSignalName).optional(),
  from: pid.optional(),
  condition: z.number().int().min(-1).max(LIMITS.maxConditions).optional(),
});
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
  'adultOnly',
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
    cache: z.object({ epoch: z.string().min(1).max(40), id: pid, version }).optional(),
  }),
  z.object({ type: z.literal('ADMIN'), cmd: adminRequestSchema }),
  z.object({ type: z.literal('CERETEEL_CATCH'), id: pid }),
  z.object({ type: z.literal('GIFT_CATCH'), id: pid }),
  z.object({ type: z.literal('LOWER_ENTER') }),
  z.object({ type: z.literal('LOWER_CAUGHT') }),
  z.object({ type: z.literal('PLAYER_MOVE'), s: playerStateSchema }),
  z.object({ type: z.literal('CHARACTER_DATA'), character: characterSchema }),
  z.object({ type: z.literal('INTERACTION'), objectId: pid, trigger: playerTrigger, ruleId: pid.optional() }),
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
  z.object({ type: z.literal('SPAWN'), spawn: spawnSchema }),
  z.object({ type: z.literal('AMBIENCE'), ambience: ambienceSchema }),
  z.object({ type: z.literal('VAR_SET'), name: z.string().trim().min(1).max(LIMITS.maxVarName), value: varValueSchema }),
  z.object({ type: z.literal('VAR_DELETE'), name: z.string().min(1).max(LIMITS.maxVarName) }),
  z.object({ type: z.literal('VAR_DEFS'), defs: z.array(varDefSchema).max(LIMITS.maxVars) }),
  z.object({ type: z.literal('ACHIEVEMENTS'), achievements: z.array(achievementSchema).max(LIMITS.maxAchievements) }),
  z.object({ type: z.literal('WINDOW_LOOK'), look: windowLookSchema.nullable() }),
  z.object({ type: z.literal('PLAYER_VAR_SET'), playerId: pid, name: z.string().trim().min(1).max(LIMITS.maxVarName), value: varValueSchema }),
  z.object({ type: z.literal('PLAYER_VAR_RESET'), name: z.string().min(1).max(LIMITS.maxVarName) }),
  z.object({ type: z.literal('VAR_RENAME'), scope: z.enum(['local', 'subspace', 'player']), from: z.string().min(1).max(LIMITS.maxVarName), to: z.string().min(1).max(LIMITS.maxVarName) }),
  z.object({ type: z.literal('PROMPT_ANSWER'), id: z.string().min(1).max(40), choice: z.number().int().min(0).max(LIMITS.maxMenuButtons).optional(), text: z.string().max(LIMITS.maxChat).optional() }),
  z.object({ type: z.literal('AS_GUEST'), on: z.boolean() }),
  z.object({ type: z.literal('DROP_ITEM') }),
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
      crew: nameList.optional(),
      openWhenAway: z.boolean().optional(),
      chatEnabled: z.boolean().optional(),
      guestbookEnabled: z.boolean().optional(),
      adult: z.boolean().optional(),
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
  // Settings from a server before the staff list: nobody on it.
  crew: z.array(member).max(500).default([]),
  adult: z.boolean().default(false),
  adultByStaff: z.boolean().default(false),
});

export const serverMessageSchema: z.ZodType<ServerMessage> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ROOM_STATE'),
    room: roomInfo,
    selfId: pid,
    version,
    subspace: subspaceSchema.optional(),
    players: z.array(snapshot).max(64),
    role,
    now: z.number(),
    epoch: z.string().min(1).max(40).optional(),
  }),
  z.object({ type: z.literal('ROOM_INFO'), room: roomInfo }),
  z.object({ type: z.literal('SETTINGS'), settings: roomSettingsSchema }),
  z.object({ type: z.literal('SETTINGS_RESULT'), ok: z.boolean(), error: errorCode.nullable() }),
  z.object({ type: z.literal('ROLE'), role }),
  z.object({ type: z.literal('KICKED'), reason: z.enum(['kick', 'ban', 'access', 'account', 'elsewhere', 'staff', 'lowerspace']) }),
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
  // The fields are checked once put together with the object they change (objectSchema, by the client).
  z.object({ type: z.literal('OBJECT_PATCH'), version, id: pid, set: z.record(z.string(), z.unknown()), unset: z.array(z.string().max(40)).max(64).optional() }),
  z.object({ type: z.literal('OBJECT_DELETE'), version, id: pid }),
  z.object({ type: z.literal('OBJECT_MOVE'), version, id: pid, index: objectIndex }),
  z.object({ type: z.literal('VARS_UPDATE'), version, name: z.string().min(1).max(40), value: varValueSchema }),
  z.object({ type: z.literal('VARS_DELETE'), version, name: z.string().min(1).max(40) }),
  z.object({ type: z.literal('VAR_DEFS'), version, defs: z.array(varDefSchema).max(LIMITS.maxVars) }),
  z.object({ type: z.literal('ACHIEVEMENTS'), version, achievements: z.array(achievementSchema).max(LIMITS.maxAchievements) }),
  z.object({ type: z.literal('WINDOW_LOOK'), version, look: windowLookSchema.nullable() }),
  z.object({ type: z.literal('ACHIEVEMENT_EARNED'), playerId: pid, name: z.string().max(80), username: z.string().max(40), achievement: achievementSchema }),
  z.object({
    type: z.literal('BOARDS'),
    boards: z.record(z.string().max(64), z.array(z.object({ username: z.string().max(40), name: z.string().max(80), value: varValueSchema })).max(LIMITS.maxBoardTop)),
  }),
  z.object({ type: z.literal('LOGIC_SLEEP'), version, logic: logicSleepSchema.nullable() }),
  z.object({ type: z.literal('PROMPT'), prompt: promptView.nullable() }),
  z.object({ type: z.literal('PLAYER_VARS'), players: z.record(pid, z.record(z.string().max(LIMITS.maxVarName), varValueSchema)), replace: z.boolean().optional() }),
  z.object({ type: z.literal('MY_SPAWN'), spawn: spawnSchema.nullable() }),
  z.object({ type: z.literal('AS_GUEST'), on: z.boolean() }),
  z.object({ type: z.literal('PLAYER_ITEMS'), items: z.record(pid, wornItem.extend({ onHead: z.boolean().optional(), under: z.array(wornItem).max(LIMITS.maxItemStack).optional() })) }),
  z.object({ type: z.literal('LOGIC_WAITS'), waits: z.array(z.object({ objectId: pid, ruleId: pid, at: z.number() })).max(LOG_BATCH) }),
  z.object({ type: z.literal('ROOM_UPDATE'), version, name: z.string().max(64), room }),
  z.object({ type: z.literal('MUSIC_UPDATE'), version, music: musicSchema }),
  z.object({ type: z.literal('SURFACES_UPDATE'), version, surfaces: roomSurfacesSchema }),
  z.object({ type: z.literal('SPAWN_UPDATE'), version, spawn: spawnSchema }),
  z.object({ type: z.literal('AMBIENCE_UPDATE'), version, ambience: ambienceSchema, fade: z.number().min(0).max(MAX_FADE) }),
  z.object({ type: z.literal('FX'), fx: fxSchema }),
  z.object({ type: z.literal('LOGIC_LOG'), at: z.number(), entries: z.array(logEntry).max(LOG_BATCH) }),
  z.object({ type: z.literal('ASSET_REQUEST'), ids: z.array(assetId).max(256) }),
  z.object({ type: z.literal('ASSET_MISSING'), id: assetId }),
  z.object({ type: z.literal('ERROR'), code: errorCode }),
  z.object({
    type: z.literal('UPLOAD_REFUSED'),
    refusal: z.union([z.object({ code: z.literal('fileTooBig'), mb: z.number() }), z.object({ code: z.literal('storageFull'), used: z.number(), limit: z.number() }), z.object({ code: z.literal('uploadLimit') })]),
  }),
  z.object({ type: z.literal('PONG'), t: z.number(), now: z.number() }),
  z.object({ type: z.literal('PLAYERS_PING'), pings: z.record(z.string().max(64), z.number().min(0).max(60_000)) }),
  z.object({ type: z.literal('ADMIN_STATE'), hidden: z.boolean() }),
  z.object({ type: z.literal('STAFF_MUTED'), until: z.number(), reason: z.string().max(300) }),
  z.object({ type: z.literal('NOTICE') }),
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
  z.object({ type: z.literal('CERETEEL_VISIT'), id: pid, x: z.number().finite(), z: z.number().finite(), lift: z.number().min(0).max(1) }),
  z.object({ type: z.literal('BADGE'), badge: badgeViewSchema }),
  z.object({
    type: z.literal('GIFT'),
    id: pid,
    gift: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    x: z.number().finite(),
    z: z.number().finite(),
    vx: z.number().finite(),
    vz: z.number().finite(),
    mode: z.enum(GIFT_MODES),
    cue: z.enum(['notice', 'jump']).optional(),
    count: z.number().int().min(0).max(3),
  }),
  z.object({ type: z.literal('GIFT_OPEN'), id: pid, count: z.number().int().min(0).max(3), badge: badgeViewSchema.nullable(), emote: z.string().max(40).optional(), kolpak: z.literal(true).optional() }),
  z.object({ type: z.literal('GIFT_GONE'), id: pid }),
  z.object({ type: z.literal('LOWER_PASS') }),
  z.object({ type: z.literal('LOWERSPACE'), since: z.number(), walkMs: z.number().min(0).max(3_600_000), spawn: z.object({ x: lowerCoord, z: lowerCoord }), shades: z.array(characterSchema).max(LOWERSPACE.shades) }),
  z.object({
    type: z.literal('CUBELETS'),
    c: z.array(z.object({ id: z.string().max(40), x: lowerCoord, y: z.number().min(0).max(1000), z: lowerCoord, vx: z.number().finite(), vy: z.number().finite(), vz: z.number().finite() })).max(500),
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

/**
 * Our own server's message, taken as it is: the server only ever sends what it validated or made
 * itself, so checking it again in every tab only costs frame time (a whole room on entry, every
 * op). A P2P host is another player's browser: its messages still go through parseServerMessage.
 */
export function parseTrustedServerMessage(text: string): ServerMessage | null {
  const v = parseJson(text) as { type?: unknown } | null;
  if (!v || typeof v !== 'object' || typeof v.type !== 'string') return null;
  // Only the big and frequent ones skip the check; the rest (characters from the database among
  // them, which may predate a field's default) still go through the schema.
  if (TRUSTED_FAST.has(v.type)) return v as ServerMessage;
  const r = serverMessageSchema.safeParse(v);
  return r.success ? r.data : null;
}

const TRUSTED_FAST = new Set<string>([
  'ROOM_STATE', 'OBJECT_CREATE', 'OBJECT_UPDATE', 'OBJECT_PATCH', 'OBJECT_DELETE', 'OBJECT_MOVE',
  'VARS_UPDATE', 'VARS_DELETE', 'PLAYER_MOVE', 'PLAYERS_PING', 'PONG', 'PLAYER_VARS', 'LOGIC_LOG', 'LOGIC_WAITS', 'BOARDS', 'FX',
] satisfies ServerMessage['type'][]);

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

/** Fields an OBJECT_PATCH goes one level into (`npc.live` without the whole brain); never a map of user names. */
const PATCH_NESTED = new Set(['npc']);

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * objectUpdate `after` (replacing `before`) as an OBJECT_PATCH: the fields that are not the very same
 * value any more. Changes are made by copying (`{ ...o, position }`), so an untouched field is the
 * same reference and comparing references is enough. Null when a patch is not worth it (most of
 * the object changed: an edit from the editor) — then the whole object goes.
 */
export function objectPatch(before: SubspaceObject, after: SubspaceObject, version: number): ServerMessage | null {
  if (before.id !== after.id || before.kind !== after.kind) return null;
  const b = before as unknown as Record<string, unknown>;
  const a = after as unknown as Record<string, unknown>;
  const set: Record<string, unknown> = {};
  const unset: string[] = [];
  let changed = 0;
  const keys = Object.keys(a);
  for (const k of new Set([...Object.keys(b), ...keys])) {
    if (!(k in a)) {
      unset.push(k);
      changed++;
    } else if (b[k] !== a[k]) {
      changed++;
      const was = b[k];
      const now = a[k];
      if (PATCH_NESTED.has(k) && isPlain(was) && isPlain(now)) {
        for (const sub of new Set([...Object.keys(was), ...Object.keys(now)])) {
          if (!(sub in now)) unset.push(`${k}.${sub}`);
          else if (was[sub] !== now[sub]) set[`${k}.${sub}`] = now[sub];
        }
      } else set[k] = now;
    }
  }
  if (changed * 2 > keys.length) return null;
  return { type: 'OBJECT_PATCH', version, id: after.id, set, ...(unset.length ? { unset } : {}) };
}

/** The object an OBJECT_PATCH makes of `object` (copied, never changed in place). */
export function applyObjectPatch(object: SubspaceObject, set: Record<string, unknown>, unset: readonly string[] = []): SubspaceObject {
  const out = { ...(object as unknown as Record<string, unknown>) };
  const copied = new Set<string>();
  const inner = (k: string): Record<string, unknown> => {
    if (!copied.has(k)) {
      out[k] = { ...(isPlain(out[k]) ? out[k] : {}) };
      copied.add(k);
    }
    return out[k] as Record<string, unknown>;
  };
  for (const [path, value] of Object.entries(set)) {
    const [k, sub] = path.split('.', 2) as [string, string | undefined];
    if (sub !== undefined && PATCH_NESTED.has(k)) inner(k)[sub] = value;
    else out[path] = value;
  }
  for (const path of unset) {
    const [k, sub] = path.split('.', 2) as [string, string | undefined];
    if (sub !== undefined && PATCH_NESTED.has(k)) delete inner(k)[sub];
    else delete out[path];
  }
  return out as unknown as SubspaceObject;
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
    case 'varDelete':
      return { type: 'VARS_DELETE', version: v, name: op.name };
    case 'varDefsSet':
      return { type: 'VAR_DEFS', version: v, defs: op.defs };
    case 'achievementsSet':
      return { type: 'ACHIEVEMENTS', version: v, achievements: op.achievements };
    case 'windowLookSet':
      return { type: 'WINDOW_LOOK', version: v, look: op.look };
    case 'logicSet':
      return { type: 'LOGIC_SLEEP', version: v, logic: op.logic };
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
    case 'VARS_DELETE':
      return { op: { op: 'varDelete', name: msg.name }, version: msg.version };
    case 'VAR_DEFS':
      return { op: { op: 'varDefsSet', defs: msg.defs }, version: msg.version };
    case 'ACHIEVEMENTS':
      return { op: { op: 'achievementsSet', achievements: msg.achievements }, version: msg.version };
    case 'WINDOW_LOOK':
      return { op: { op: 'windowLookSet', look: msg.look }, version: msg.version };
    case 'LOGIC_SLEEP':
      return { op: { op: 'logicSet', logic: msg.logic }, version: msg.version };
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

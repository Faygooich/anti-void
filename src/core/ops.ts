import { z } from 'zod';
import type { AssetId } from '../types/assets';
import type { HudMode, ToggleMode, VarDef, VarValue } from '../types/interaction';
import type { AmbienceFog, AmbienceLight, AmbienceParticles, LogicSleep, RoomAmbience, RoomCamera, RoomDimensions, RoomSurfaces, SubspaceMusic, SubspaceObject, Achievement } from '../types/subspace';
import type { SpawnPoint } from '../types/subspace';
import { roomCameraSchema, ambienceSchema, fogSchema, LIMITS, lightSchema, musicSchema, objectSchema, particlesSchema, roomSurfacesSchema, roomDimensionsSchema, logicSleepSchema, varDefSchema, achievementSchema, varValueSchema, vec2 } from '../model/schemas';
import { HANDLE_RE } from '../model/handle';
import { windowLookSchema, type WindowLook } from '../model/look';
import { fontRefSchema } from '../model/profile';

/**
 * A change to the Shared Subspace State. Only the room authority applies ops for real; everyone
 * else receives them as versioned deltas. Object updates carry the whole (small) object — deltas
 * are per object, never a snapshot of the room.
 */
export type WorldOp =
  | { op: 'objectCreate'; object: SubspaceObject }
  | { op: 'objectUpdate'; object: SubspaceObject }
  | { op: 'objectDelete'; id: string }
  /** Moves an object to `index` in the list (clamped); later objects draw over earlier ones. */
  | { op: 'objectMove'; id: string; index: number }
  | { op: 'varSet'; name: string; value: VarValue }
  /** A subspace variable taken out (its value is gone). */
  | { op: 'varDelete'; name: string }
  /** The owner's list of variables, whole. */
  | { op: 'varDefsSet'; defs: VarDef[] }
  /** The subspace's achievements, whole. */
  | { op: 'achievementsSet'; achievements: Achievement[] }
  /** How the rules' windows look in the room; null: the interface's own. */
  | { op: 'windowLookSet'; look: WindowLook | null }
  /** What the rules wait for while the room sleeps; null once it woke up. */
  | { op: 'logicSet'; logic: LogicSleep | null }
  | { op: 'roomUpdate'; name: string; room: RoomDimensions }
  | { op: 'musicSet'; music: SubspaceMusic }
  | { op: 'surfacesSet'; surfaces: RoomSurfaces }
  /** Where Матии appear when they come in: x, y = world x, z. */
  | { op: 'spawnSet'; spawn: SpawnPoint }
  /** `fade`: seconds the change takes on screen for those in the room (0 = at once). */
  /** `cameraInstant`: a rule's «Сменить камеру → Сразу»: the camera cuts, no glide. */
  | { op: 'ambienceSet'; ambience: RoomAmbience; fade: number; cameraInstant?: true };

/** Longest ambience transition, seconds. */
export const MAX_FADE = 60;

export const worldOpSchema: z.ZodType<WorldOp> = z.discriminatedUnion('op', [
  z.object({ op: z.literal('objectCreate'), object: objectSchema }),
  z.object({ op: z.literal('objectUpdate'), object: objectSchema }),
  z.object({ op: z.literal('objectDelete'), id: z.string().min(1).max(64) }),
  z.object({ op: z.literal('objectMove'), id: z.string().min(1).max(64), index: z.number().int().min(0).max(LIMITS.maxObjects + LIMITS.maxGroups) }),
  z.object({ op: z.literal('varSet'), name: z.string().min(1).max(LIMITS.maxVarName), value: varValueSchema }),
  z.object({ op: z.literal('varDelete'), name: z.string().min(1).max(LIMITS.maxVarName) }),
  z.object({ op: z.literal('varDefsSet'), defs: z.array(varDefSchema).max(LIMITS.maxVars) }),
  z.object({ op: z.literal('achievementsSet'), achievements: z.array(achievementSchema).max(LIMITS.maxAchievements) }),
  z.object({ op: z.literal('windowLookSet'), look: windowLookSchema.nullable() }),
  z.object({ op: z.literal('logicSet'), logic: logicSleepSchema.nullable() }),
  z.object({
    op: z.literal('roomUpdate'),
    name: z.string().max(64),
    room: roomDimensionsSchema,
  }),
  z.object({ op: z.literal('musicSet'), music: musicSchema }),
  z.object({ op: z.literal('surfacesSet'), surfaces: roomSurfacesSchema }),
  z.object({ op: z.literal('spawnSet'), spawn: vec2 }),
  z.object({ op: z.literal('ambienceSet'), ambience: ambienceSchema, fade: z.number().min(0).max(MAX_FADE), cameraInstant: z.literal(true).optional() }),
]);

/**
 * Presentation-only effects of an interaction. They change nothing persistent, so they are not
 * versioned: a late joiner simply never sees an old speech bubble.
 */
export type Fx =
  /** A line over the object, or at the world point `at`. */
  | { kind: 'text'; objectId: string; text: string; seconds: number; at?: { x: number; y: number; z: number } }
  | { kind: 'image'; playerId: string; assetId: AssetId | null; seconds: number; size?: number; offsetX?: number; offsetY?: number; caption?: string; captionFont?: string; captionColor?: string }
  | { kind: 'sound'; objectId: string; assetId: AssetId | null; volume: number }
  | { kind: 'teleport'; playerId: string; x: number; z: number; y?: number }
  | { kind: 'animOnce'; objectId: string }
  | { kind: 'guestbook'; playerId: string }
  /** A Blinkie sends this player to another subspace ("" = not set up yet); `arrival` null = its spawn point; `menu` = out to the main menu instead. */
  | { kind: 'portal'; playerId: string; handle: string; arrival: { x: number; z: number } | null; menu?: true }
  /** A personal layer over the room's ambience for this player only; null parts keep the room's. */
  | { kind: 'ambience'; playerId: string; fog: AmbienceFog | null; light: AmbienceLight | null; particles: AmbienceParticles | null; fade: number }
  /** A lamp turned on or off (and maybe recoloured) for this player only. */
  | { kind: 'glow'; playerId: string; objectId: string; mode: ToggleMode; color: string | null }
  /** Short screen effects; `playerId` null = everyone in the room. */
  | { kind: 'flash'; playerId: string | null; color: string; seconds: number; strength: number }
  | { kind: 'lightning'; playerId: string | null; strikes: number }
  | { kind: 'shake'; playerId: string | null; strength: number; seconds: number }
  /**
   * A panel at the top of the screen (see the "showHud" action): `label` with its {…} still in, each
   * player fills them in as they change (`objectId`: whose {object.*}).
   */
  | { kind: 'hud'; playerId: string | null; key: string; label: string; mode: Exclude<HudMode, 'variable'>; seconds: number; objectId?: string }
  | { kind: 'hudHide'; playerId: string | null; key: string }
  /** An NPC object plays an emote. */
  | { kind: 'npcEmote'; objectId: string; emote: string }
  /** This player's Матия sits or lies down at (x, z), turned to `facing` (0: as it was). */
  /** `y`: the seat's height (absent = the floor); `over`: the object the Матия sits on, drawn over it. */
  | { kind: 'pose'; playerId: string; emote: string; x: number; z: number; facing: number; y?: number; over?: string }
  /** This player's Матия plays an emote, or busies itself with `activity` for `seconds`. */
  | { kind: 'emote'; playerId: string; emote: string; activity: 'build' | 'write' | 'read' | 'type' | null; seconds: number }
  | { kind: 'freeze'; playerId: string; seconds: number }
  /** This player's camera turns towards the point. */
  | { kind: 'lookAt'; playerId: string; x: number; y: number; z: number }
  /**
   * A rule's «Сменить камеру» for this player only (`playerId` null: everyone here): `camera` over the
   * room's until they leave or the next change; null = back to the room's own. `instant`: cut, no glide.
   */
  | { kind: 'camera'; playerId: string | null; camera: RoomCamera | null; instant: boolean };

const assetIdSchema = z.string().regex(/^[0-9a-f]{64}$/);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const pid = z.string().max(64);

export const fxSchema: z.ZodType<Fx> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    objectId: z.string().max(64),
    text: z.string().max(LIMITS.maxText),
    seconds: z.number().min(0).max(120),
    at: z.object({ x: z.number().min(-200).max(200), y: z.number().min(-200).max(200), z: z.number().min(-200).max(200) }).optional(),
  }),
  z.object({ kind: z.literal('image'), playerId: z.string().max(64), assetId: assetIdSchema.nullable(), seconds: z.number().min(0).max(120), size: z.number().min(1).max(1000).optional(), offsetX: z.number().min(-100).max(100).optional(), offsetY: z.number().min(-100).max(100).optional(), caption: z.string().max(500).optional(), captionFont: fontRefSchema.optional(), captionColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional() }),
  z.object({ kind: z.literal('sound'), objectId: z.string().max(64), assetId: assetIdSchema.nullable(), volume: z.number().min(0).max(1) }),
  z.object({ kind: z.literal('teleport'), playerId: z.string().max(64), x: z.number().min(-100).max(100), z: z.number().min(-100).max(100), y: z.number().min(0).max(100).optional() }),
  z.object({ kind: z.literal('animOnce'), objectId: z.string().max(64) }),
  z.object({ kind: z.literal('guestbook'), playerId: z.string().max(64) }),
  z.object({
    kind: z.literal('portal'),
    playerId: z.string().max(64),
    handle: z.union([z.literal(''), z.string().regex(HANDLE_RE)]),
    arrival: z.object({ x: z.number().min(-100).max(100), z: z.number().min(-100).max(100) }).nullable(),
    menu: z.literal(true).optional(),
  }),
  z.object({
    kind: z.literal('ambience'),
    playerId: pid,
    fog: fogSchema.nullable(),
    light: lightSchema.nullable(),
    particles: particlesSchema.nullable(),
    fade: z.number().min(0).max(MAX_FADE),
  }),
  z.object({ kind: z.literal('glow'), playerId: pid, objectId: pid, mode: z.enum(['on', 'off', 'toggle']), color: hex.nullable() }),
  z.object({ kind: z.literal('flash'), playerId: pid.nullable(), color: hex, seconds: z.number().min(0.05).max(10), strength: z.number().min(0).max(1) }),
  z.object({ kind: z.literal('lightning'), playerId: pid.nullable(), strikes: z.number().int().min(1).max(5) }),
  z.object({ kind: z.literal('shake'), playerId: pid.nullable(), strength: z.number().min(0).max(1), seconds: z.number().min(0.05).max(10) }),
  z.object({ kind: z.literal('hud'), playerId: pid.nullable(), key: z.string().max(LIMITS.maxHudKey), label: z.string().max(LIMITS.maxHudLabel), mode: z.enum(['text', 'countdown', 'progress']), seconds: z.number().min(0).max(3600), objectId: pid.optional() }),
  z.object({ kind: z.literal('hudHide'), playerId: pid.nullable(), key: z.string().max(LIMITS.maxHudKey) }),
  z.object({ kind: z.literal('npcEmote'), objectId: pid, emote: z.string().max(40) }),
  z.object({
    kind: z.literal('pose'),
    playerId: pid,
    emote: z.string().max(40),
    x: z.number().min(-200).max(200),
    z: z.number().min(-200).max(200),
    facing: z.number().int().min(-1).max(1),
    y: z.number().min(0).max(200).optional(),
    over: pid.optional(),
  }),
  z.object({ kind: z.literal('emote'), playerId: pid, emote: z.string().max(40), activity: z.enum(['build', 'write', 'read', 'type']).nullable(), seconds: z.number().min(0).max(600) }),
  z.object({ kind: z.literal('freeze'), playerId: pid, seconds: z.number().min(0).max(60) }),
  z.object({ kind: z.literal('lookAt'), playerId: pid, x: z.number().min(-200).max(200), y: z.number().min(-200).max(200), z: z.number().min(-200).max(200) }),
  z.object({ kind: z.literal('camera'), playerId: pid.nullable(), camera: roomCameraSchema.nullable(), instant: z.boolean() }),
]);

/** Whom an effect is for: one player, or everyone in the room (null). */
export function fxTarget(fx: Fx): string | null {
  return 'playerId' in fx ? fx.playerId : null;
}

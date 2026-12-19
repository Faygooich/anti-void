/**
 * Runtime validation of everything that arrives from outside: `.subspace` files, network peers,
 * IndexedDB rows from older versions. Every schema is annotated with the TypeScript interface it
 * guards, so the two can never drift apart silently.
 *
 * Unknown keys are stripped; numbers must be finite and within sane bounds.
 */
import { z } from 'zod';
import { CUSTOM_PARTICLES } from './particles';
import { MAX_SHEET_FRAMES, NAME_MAX_LENGTH, PART_PIXEL_LIMITS, REDRAW } from '../config/character';
import { SURFACE } from '../config/render';
import type { SpriteAsset, SpriteSheet } from '../types/assets';
import type { AnimationProfile, BodyPartData, CharacterData, CharacterProportions, ExtraPartData, PartNumber } from '../types/character';
import { ACTIVITIES, BODY_PART_IDS, EMOTE_IDS, EXTRA_NAME_MAX, FRAME_STATES, MAX_EXTRA_PARTS, MOTION_PARTS, MOTION_STYLE_IDS, TUNE_PARTS } from '../types/character';
import type { InteractionAction, InteractionCondition, InteractionRule, InteractionTrigger, MatiaTarget, ObjectTarget, VarDef, VarValue } from '../types/interaction';
import type { LogicSleep } from '../types/subspace';
import type { Achievement } from '../types/subspace';
import type { NpcBrain, NpcLive } from '../types/npc';
import { standingBrain } from './npc';
import { CAMERA_LIMITS } from './roomCamera';
import type { AmbienceFog, AmbienceLight, AmbienceParticles, ColliderShape, GroupObject, Hitbox, HitRect, MusicPlayback, MusicTrack, NpcObject, ObjectGlow, RoomAmbience, RoomCamera, RoomSurfaces, SkyLook, SpatialObject, SubspaceData, SubspaceMusic, SubspaceObject, SurfaceLook, WallObject } from '../types/subspace';
import { GLOW_FLICKERS, PARTICLE_KINDS, REMOVABLE_SURFACES, ROOM_CAMERA_MODES, CAMERA_SIDES, SKY_FACES, SURFACE_IDS, WALL_IDS, isGroup, isThing } from '../types/subspace';
import { groupAnchor } from './groups';
import { newGroupObject, tidyParents } from './tree';
import { createAmbience, createFog, createLight, createParticles } from './ambience';
import { signSchema, windowLookSchema } from './look';
import { fontRefSchema } from './profile';
import { defaultPart } from './character';
import { CELL, FULL_ROW, GRID } from './roomShape';
import { migrateText } from '../interaction/substitutions';
import type { PlayerInfo, PlayerState } from '../types/player';

export const LIMITS = {
  /** Objects with a picture (groups don't count: they have `maxGroups` of their own). */
  maxObjects: 413,
  maxGroups: 100,
  /** NPCs one room may hold (each is drawn as a live Матия). */
  maxNpcs: 6,
  maxRules: 32,
  maxConditions: 12,
  maxActions: 24,
  maxRuleName: 60,
  maxSignalName: 40,
  maxTag: 30,
  maxTags: 8,
  maxMenuButtons: 6,
  maxRepeat: 20,
  maxItemName: 40,
  /** Things in one stack on a Матия's head. */
  maxItemStack: 30,
  maxAchievements: 50,
  maxAchievementName: 60,
  maxAchievementText: 200,
  maxBoardTop: 10,
  /** Temporary copies one room may hold at once. */
  maxCopies: 50,
  maxRoutePoints: 32,
  /** Points of a walk as kept: an NPC's route with the corners around what's in the way. */
  maxPathPoints: 400,
  /** An NPC's logic: states, arrows between them, patrol stops. */
  maxNpcStates: 12,
  maxNpcTransitions: 32,
  maxNpcStops: 16,
  maxNpcStateName: 40,
  maxNpcDialogues: 16,
  maxNpcLines: 40,
  maxNpcAnswers: 6,
  maxNpcAnswer: 80,
  maxHudKey: 30,
  maxHudLabel: 120,
  /** Pauses a sleeping room keeps. */
  maxSleepingWaits: 200,
  maxMenuLabel: 60,
  maxMenuPrice: 20,
  maxMenuTitle: 60,
  maxChatWords: 200,
  maxVarDescription: 200,
  /** Longest answer a player may type into "Спросить у игрока". */
  maxAnswer: 100,
  maxVars: 200,
  maxText: 500,
  /** A sum in braces kept in a number field (`{Random(1, 5)}`). */
  maxSum: 120,
  maxVarName: 40,
  worldCoord: 100,
  /** A player's position: out in the void past a room's walls a Матия may wander this far (the way to Lowerspace). */
  voidCoord: 250,
  /** A player's position on the wire: Lowerspace reaches this far (rooms take only `voidCoord`). */
  lowerCoord: 5000,
  /** An object's rotation, degrees either way. */
  maxRotation: 1e6,
  maxHitRects: 16,
  maxColliderShapes: 16,
  maxTracks: 50,
  maxUrl: 1000,
  maxChat: 200,
  maxGuestbookText: 500,
  /** Entries sent when a guestbook opens (newest first). */
  maxGuestbookEntries: 200,
} as const;

function defaultMusic(): SubspaceMusic {
  return { playing: false, mode: 'list', volume: 0.6, tracks: [], playback: { trackId: null, startedAt: 0, pausedAt: null } };
}

const finite = (min: number, max: number) => z.number().min(min).max(max);
/** A number a rule's step or an NPC's point may also hold as a sum in braces: `{Random(1, 5)}`, `{player.pos.x} + 1` (see resolveNumbers). */
const ex = <T extends z.ZodType<number>>(n: T) => z.union([n, z.string().max(LIMITS.maxSum).includes('{')]);
const coord = finite(-LIMITS.worldCoord, LIMITS.worldCoord);
export const vec2 = z.object({ x: coord, y: coord });
/** A room's spawn point: the floor spot and, optionally, the height they appear at (they fall from there if nothing holds them). */
export const spawnSchema = vec2.extend({ h: finite(0, 100).optional() });
/** A room's size and floor plan (see `RoomDimensions`, `model/roomShape.ts`). */
export const roomDimensionsSchema = z.object({
  width: finite(2, GRID * CELL),
  depth: finite(2, GRID * CELL),
  height: finite(2, 20),
  cells: z.array(z.number().int().min(0).max(FULL_ROW)).length(GRID).optional(),
});
const vec3 = z.object({ x: coord, y: coord, z: coord });
const lowerCoord = finite(-LIMITS.lowerCoord, LIMITS.lowerCoord);
const playerPosition = z.object({ x: lowerCoord, y: lowerCoord, z: lowerCoord });
const assetId = z.string().regex(/^[0-9a-f]{64}$/);
const name = z.string().max(NAME_MAX_LENGTH * 2);
const iso = z.string().max(40);
const id = z.string().min(1).max(64);
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i);

export const varValueSchema: z.ZodType<VarValue> = z.union([z.number().min(-1e9).max(1e9), z.boolean(), z.string().max(200)]);
const varName = z.string().min(1).max(LIMITS.maxVarName);
const varRecord = z.record(varName, varValueSchema).refine((r) => Object.keys(r).length <= LIMITS.maxVars, 'too many variables');

export const spriteAssetSchema: z.ZodType<SpriteAsset> = z.object({
  id: assetId,
  kind: z.enum(['image', 'audio']),
  mime: z.string().max(80),
  size: z.number().int().min(0),
  width: z.number().int().min(0).max(16384),
  height: z.number().int().min(0).max(16384),
  name: z.string().max(200),
});

export const spriteSheetSchema: z.ZodType<SpriteSheet> = z.object({
  assetId: assetId.nullable(),
  frameWidth: z.number().int().min(PART_PIXEL_LIMITS.min).max(PART_PIXEL_LIMITS.max * 4),
  frameHeight: z.number().int().min(PART_PIXEL_LIMITS.min).max(PART_PIXEL_LIMITS.max * 4),
  frameCount: z.number().int().min(1).max(MAX_SHEET_FRAMES),
  fps: finite(0.5, 60),
  pixelArt: z.boolean(),
  vertical: z.boolean().optional(),
});

const frameList = z.array(z.number().int().min(0).max(MAX_SHEET_FRAMES - 1)).max(MAX_SHEET_FRAMES);

export const bodyPartSchema: z.ZodType<BodyPartData> = z.object({
  id: z.enum(BODY_PART_IDS),
  enabled: z.boolean(),
  sprite: spriteSheetSchema,
  anchor: z.object({ x: finite(-1, 2), y: finite(-1, 2) }),
  pivot: z.object({ x: finite(-1, 2), y: finite(-1, 2) }).optional(),
  tilt: finite(-180, 180).optional(),
  offset: z.object({ x: finite(-2000, 2000), y: finite(-2000, 2000), z: finite(-2000, 2000).optional() }),
  scale: finite(0.05, 10),
  flipX: z.boolean(),
  mirrorOf: z.enum(BODY_PART_IDS).nullable(),
  layer: z.number().int().min(-20).max(20),
  still: z.boolean().optional(),
  frames: z.object(Object.fromEntries(FRAME_STATES.map((s) => [s, frameList])) as Record<(typeof FRAME_STATES)[number], typeof frameList>),
});

export const extraPartSchema: z.ZodType<ExtraPartData> = z.object({
  id: z.string().regex(/^x_[a-z0-9]{1,24}$/),
  name: z.string().max(EXTRA_NAME_MAX),
  enabled: z.boolean(),
  sprite: spriteSheetSchema,
  follows: z.enum(BODY_PART_IDS).nullable(),
  swing: finite(0, 2),
  pivot: z.object({ x: finite(-1, 2), y: finite(-1, 2) }).optional(),
  offset: z.object({ x: finite(-2000, 2000), y: finite(-2000, 2000), z: finite(-2000, 2000).optional() }),
  scale: finite(0.05, 10),
  tilt: finite(-180, 180).optional(),
  flipX: z.boolean(),
  layer: z.number().int().min(-20).max(20),
  still: z.boolean().optional(),
});

export const proportionsSchema: z.ZodType<CharacterProportions> = z.object({
  height: finite(0.1, 10),
  bodySize: finite(0.1, 10),
  headSize: finite(0.1, 10),
  armSize: finite(0.1, 10),
  legSize: finite(0.1, 10),
  armLength: finite(0.1, 10),
  legLength: finite(0.1, 10),
  tailSize: finite(0.1, 10),
});

const localized = z.object({ ru: z.string().max(200), en: z.string().max(200) });

/** A temperament's schema for a given set of emote and style ids (the animation studio has its own). */
/** A temperament's tunable numbers and their limits (the profile's own and its parts' alike). */
const profileNumbers = {
  idleSpeed: finite(0, 10),
  amplitude: finite(0, 5),
  walkSpeed: finite(0.1, 5),
  stepRate: finite(0.1, 5),
  armSwing: finite(0, 3),
  armSpread: finite(-1, 2),
  headMotion: finite(0, 2),
  bodySway: finite(0, 2),
  bounce: finite(0, 1),
  lean: finite(-1, 1),
  jitter: finite(0, 1),
  inertia: finite(0, 1),
} satisfies Record<PartNumber, z.ZodNumber>;

const profilePart = z.object({ from: id, tune: z.object(profileNumbers).partial().optional() });
const profileParts = z.object({
  idle: profilePart.optional(),
  walk: profilePart.optional(),
  run: profilePart.optional(),
  jump: profilePart.optional(),
  activity: z.object({ from: id }).optional(),
  build: z.object({ from: id }).optional(),
  write: z.object({ from: id }).optional(),
  read: z.object({ from: id }).optional(),
  type: z.object({ from: id }).optional(),
  carry: z.object({ from: id }).optional(),
  home: z.object({ from: id }).optional(),
});

/** The ranges of «Анимации» → «Части» (AnimationProfile.bodyTune; tilt in radians). */
export const PART_TUNE = { amp: { min: 0, max: 2 }, tilt: { min: -Math.PI / 4, max: Math.PI / 4 }, lag: { min: 0, max: 1 }, jitter: { min: 0, max: 1 }, speed: { min: 0.5, max: 2 } } as const;
const partTune = z.object({
  amp: finite(PART_TUNE.amp.min, PART_TUNE.amp.max).optional(),
  tilt: finite(PART_TUNE.tilt.min, PART_TUNE.tilt.max).optional(),
  lag: finite(PART_TUNE.lag.min, PART_TUNE.lag.max).optional(),
  jitter: finite(PART_TUNE.jitter.min, PART_TUNE.jitter.max).optional(),
  speed: finite(PART_TUNE.speed.min, PART_TUNE.speed.max).optional(),
});
const bodyTune = z.partialRecord(z.enum(TUNE_PARTS), z.partialRecord(z.enum(MOTION_PARTS), partTune));

/** How much slower or faster a character may play an emote (AnimationProfile.emoteSpeed). */
export const EMOTE_SPEED = { min: 0.5, max: 2 } as const;

export const makeAnimationProfileSchema = (emoteIds: readonly [string, ...string[]], styleIds: readonly [string, ...string[]]) =>
  z.object({
    id: id,
    name: localized,
    description: localized,
    ...profileNumbers,
    idleEmoteChance: finite(0, 1),
    emotes: z.array(z.enum(emoteIds)).max(emoteIds.length),
    idleGags: z.array(z.enum(emoteIds)).max(emoteIds.length).optional(),
    emoteSpeed: z.partialRecord(z.enum(emoteIds), finite(EMOTE_SPEED.min, EMOTE_SPEED.max)).optional(),
    style: z.enum(styleIds).optional(),
    parts: profileParts.optional(),
    leftHanded: z.boolean().optional(),
    bodyTune: bodyTune.optional(),
  });

export const animationProfileSchema = makeAnimationProfileSchema(EMOTE_IDS, MOTION_STYLE_IDS) as unknown as z.ZodType<AnimationProfile>;

export const characterSchema: z.ZodType<CharacterData> = z.object({
  id: id,
  name: name,
  createdAt: iso,
  modifiedAt: iso,
  pixelsPerUnit: finite(10, 10000),
  parts: z.object({
    ...(Object.fromEntries(BODY_PART_IDS.filter((p) => p !== 'hat' && p !== 'kolpak').map((p) => [p, bodyPartSchema])) as Record<Exclude<(typeof BODY_PART_IDS)[number], 'hat' | 'kolpak'>, typeof bodyPartSchema>),
    // Files, rows and players from before headwear existed: an empty, switched-off slot.
    hat: bodyPartSchema.default(() => defaultPart('hat')),
    // The same for the New Year колпак (model/kolpak.ts): off until the gift puts it on.
    kolpak: bodyPartSchema.default(() => defaultPart('kolpak')),
  }),
  proportions: proportionsSchema,
  profileId: id,
  customProfile: animationProfileSchema.nullable(),
  // Files and rows from before the facing setting: the default art looks to the right.
  artFacing: z.enum(['left', 'right']).default('right'),
  particles: z.partialRecord(z.enum(CUSTOM_PARTICLES), assetId).optional(),
  redraw: z.object({ color: hexColor.optional(), width: finite(REDRAW.width.min, REDRAW.width.max).optional() }).optional(),
  unlocked: z.boolean().optional(),
  extras: z.array(extraPartSchema).max(MAX_EXTRA_PARTS).optional(),
});

const radius = finite(0.1, 50);

const signalName = z.string().max(LIMITS.maxSignalName);

/** Rules from before zones: "Матия рядом" and "Вход в зону" are an entering circle, "Выход из зоны" a leaving one. */
function migrateTrigger(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const t = raw as { type?: unknown; radius?: unknown };
  if (t.type !== 'proximity' && t.type !== 'enterArea' && t.type !== 'leaveArea') return raw;
  const r = typeof t.radius === 'number' ? t.radius : 1.5;
  return { type: 'zone', edge: t.type === 'leaveArea' ? 'out' : 'in', shape: 'circle', radius: r, w: r * 2, d: r * 2 };
}

export const triggerSchema: z.ZodType<InteractionTrigger> = z.preprocess(
  migrateTrigger,
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('click') }),
    z.object({ type: z.literal('interact') }),
    z.object({ type: z.literal('touch') }),
    z.object({
      type: z.literal('zone'),
      edge: z.enum(['in', 'out']),
      shape: z.enum(['circle', 'rect']),
      radius,
      w: finite(0.2, 100),
      d: finite(0.2, 100),
      height: finite(0.1, 100).optional(),
      offset: z.object({ x: finite(-100, 100), y: finite(-50, 100), z: finite(-100, 100) }).optional(),
      yaw: finite(-360, 360).optional(),
    }),
    z.object({ type: z.literal('signal'), name: signalName }),
    z.object({ type: z.literal('chat'), words: z.string().max(LIMITS.maxChatWords), radius }),
    z.object({ type: z.literal('roomStart') }),
    z.object({ type: z.literal('every'), seconds: finite(1, 86_400) }),
    z.object({ type: z.literal('clock'), hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59) }),
    z.object({ type: z.literal('varChanged'), scope: z.enum(['local', 'subspace', 'player', 'group']), name: z.string().min(1).max(LIMITS.maxVarName) }),
    z.object({ type: z.literal('playerJoin') }),
    z.object({ type: z.literal('playerLeave') }),
    z.object({ type: z.literal('useItem'), item: z.string().max(LIMITS.maxItemName) }),
    z.object({ type: z.literal('itemDropped'), item: z.string().max(LIMITS.maxItemName) }),
    z.object({ type: z.literal('arrived') }),
  ]),
) as unknown as z.ZodType<InteractionTrigger>;

const compareOp = z.enum(['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'contains']);
const varScope = z.enum(['local', 'subspace', 'player', 'group']);
const varRef = z.object({ scope: varScope, name: varName });
const not = z.boolean().optional();

export const conditionSchema: z.ZodType<InteractionCondition> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('always'), not }),
  z.object({ type: z.literal('playerState'), state: z.enum(['moving', 'standing', 'owner', 'guest', 'crew']), not }),
  z.object({ type: z.literal('holdsItem'), item: z.string().max(LIMITS.maxItemName), not }),
  z.object({ type: z.literal('objectEnabled'), not }),
  z.object({ type: z.literal('objectDisabled'), not }),
  z.object({ type: z.literal('npcState'), state: z.string().max(64), not }),
  z.object({ type: z.literal('variable'), scope: varScope, name: varName, op: compareOp, value: varValueSchema, useVar: z.boolean().optional(), from: varRef.optional(), not }),
  z.object({ type: z.literal('distance'), op: z.enum(['lt', 'gt']), value: finite(0, 100), not }),
  z.object({ type: z.literal('chance'), percent: finite(0, 100), not }),
  z.object({ type: z.literal('hasAchievement'), achievement: z.string().max(64), not }),
]);

const toggleMode = z.enum(['on', 'off', 'toggle']);
const ease = z.enum(['linear', 'smooth', 'in', 'out', 'bounce']);
const floorPoint = z.object({ x: coord, z: coord });
const varOp = z.enum(['set', 'add', 'sub', 'mul', 'toggle', 'random']);

/** Rules from before the one "Изменить переменную": the object's and the subspace's own steps. */
function migrateAction(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const a = raw as { type?: unknown };
  if (a.type === 'setLocalVar') return { ...a, type: 'setVar', scope: 'local' };
  if (a.type === 'setSubspaceVar') return { ...a, type: 'setVar', scope: 'subspace' };
  return raw;
}

const menuButton = z.object({ label: z.string().max(LIMITS.maxMenuLabel), price: z.string().max(LIMITS.maxMenuPrice), image: assetId.nullable(), signal: signalName });
const seconds = ex(finite(0.2, 120));
const unitRange = ex(finite(0, 1));
const fade = ex(finite(0, 60));
const audience = z.enum(['all', 'self']);

/** Up to 26w48a «Кому: группа» named a group mark; the mark became a group object of the same id. */
const migrateTarget = (raw: unknown): unknown => (raw && typeof raw === 'object' && (raw as { kind?: unknown }).kind === 'group' ? { ...raw, kind: 'object' } : raw);
const objectTarget = z.preprocess(
  migrateTarget,
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('self') }),
    z.object({ kind: z.literal('object'), id }),
    z.object({ kind: z.literal('tag'), tag: z.string().max(LIMITS.maxTag) }),
    z.object({ kind: z.literal('all') }),
  ]),
) as unknown as z.ZodType<ObjectTarget>;
const matiaTarget: z.ZodType<MatiaTarget> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('trigger') }),
  z.object({ kind: z.literal('near'), radius }),
  z.object({ kind: z.literal('room') }),
]);
/** Whom an action works on: every action may carry both, each reads the one it needs. */
const addressed = { target: objectTarget.optional(), who: matiaTarget.optional() };

export const actionSchema: z.ZodType<InteractionAction> = z.preprocess(migrateAction, z.discriminatedUnion('type', [
  z.object({
    type: z.literal('showText'),
    text: z.string().max(LIMITS.maxText),
    seconds,
    vars: z.boolean().optional(),
    atPoint: z.boolean().optional(),
    relative: z.boolean().optional(),
    x: ex(coord).optional(),
    y: ex(coord).optional(),
    z: ex(coord).optional(),
    ...addressed,
  }),
  z.object({ type: z.literal('playAnimation'), mode: z.enum(['play', 'stop', 'toggle', 'once']), ...addressed }),
  z.object({ type: z.literal('setSprite'), assetId: assetId.nullable(), frameCount: ex(z.number().int().min(1).max(MAX_SHEET_FRAMES)), ...addressed }),
  z.object({ type: z.literal('setVisibility'), mode: toggleMode, ...addressed }),
  z.object({ type: z.literal('setCollision'), mode: toggleMode, ...addressed }),
  z.object({ type: z.literal('setEnabled'), mode: toggleMode, ...addressed }),
  z.object({ type: z.literal('moveObject'), relative: z.boolean(), x: ex(coord), y: ex(coord), z: ex(coord), seconds: ex(finite(0, 600)).optional(), ease: ease.optional(), ...addressed }),
  z.object({ type: z.literal('turnObject'), relative: z.boolean(), degrees: ex(finite(-3600, 3600)), tiltX: ex(finite(-3600, 3600)).optional(), tiltZ: ex(finite(-3600, 3600)).optional(), turnCollider: z.boolean().optional(), seconds: ex(finite(0, 600)), ease, ...addressed }),
  z.object({ type: z.literal('resizeObject'), multiply: z.boolean(), scale: ex(finite(0.05, 20)), seconds: ex(finite(0, 600)), ease, ...addressed }),
  z.object({ type: z.literal('fadeObject'), opacity: ex(finite(0, 1)), seconds: ex(finite(0, 600)), ease, ...addressed }),
  z.object({ type: z.literal('walkRoute'), points: z.array(floorPoint).max(LIMITS.maxRoutePoints), loop: z.boolean(), speed: ex(finite(0.1, 20)), ...addressed }),
  z.object({ type: z.literal('walkTo'), relative: z.boolean(), x: ex(coord), z: ex(coord), speed: ex(finite(0.1, 20)), ...addressed }),
  z.object({ type: z.literal('stopWalking'), ...addressed }),
  z.object({ type: z.literal('npcEmote'), emote: z.string().max(40), ...addressed }),
  z.object({ type: z.literal('startDialogue'), dialogue: z.string().max(64), ...addressed }),
  z.object({ type: z.literal('setNpcState'), state: z.string().max(64), ...addressed }),
  z.object({
    type: z.literal('sitOn'),
    pose: z.enum(['sit', 'lie']),
    facing: z.number().int().min(-1).max(1),
    atPoint: z.boolean().optional(),
    relative: z.boolean().optional(),
    x: ex(coord).optional(),
    y: ex(coord).optional(),
    z: ex(coord).optional(),
    layer: z.enum(['over', 'auto']).optional(),
    ...addressed,
  }),
  z.object({ type: z.literal('matiaEmote'), emote: z.string().max(40), activity: z.enum(['', 'build', 'write', 'read', 'type']), seconds: ex(finite(0, 600)), ...addressed }),
  z.object({ type: z.literal('freezePlayer'), seconds: ex(finite(0.1, 60)), ...addressed }),
  z.object({ type: z.literal('lookAt'), ...addressed }),
  z.object({ type: z.literal('moveMatia'), x: ex(coord), y: ex(finite(0, 100)).optional(), z: ex(coord), relative: z.boolean().optional(), ...addressed }),
  z.object({ type: z.literal('setSpawn'), mode: z.enum(['room', 'player', 'reset']), x: ex(coord), y: ex(finite(0, 100)).optional(), z: ex(coord), relative: z.boolean().optional(), ...addressed }),
  z.object({ type: z.literal('playSound'), assetId: assetId.nullable(), volume: ex(finite(0, 1)), ...addressed }),
  z.object({ type: z.literal('showImage'), assetId: assetId.nullable(), seconds, size: ex(finite(1, 1000)).optional(), offsetX: ex(finite(-100, 100)).optional(), offsetY: ex(finite(-100, 100)).optional(), caption: z.string().max(LIMITS.maxText).optional(), captionFont: fontRefSchema.optional(), captionColor: z.string().regex(/^#[0-9a-f]{6}$/i).transform((c) => c.toLowerCase()).nullable().optional(), ...addressed }),
  z.object({ type: z.literal('setVar'), scope: varScope, name: varName, op: varOp, value: varValueSchema, max: ex(finite(-1e9, 1e9)).optional(), useVar: z.boolean().optional(), from: varRef.optional(), ...addressed }),
  z.object({ type: z.literal('showMenu'), title: z.string().max(LIMITS.maxMenuTitle), text: z.string().max(LIMITS.maxText), buttons: z.array(menuButton).min(1).max(LIMITS.maxMenuButtons), speaker: z.boolean().optional(), look: windowLookSchema.optional(), image: assetId.nullable().optional(), imageSize: ex(finite(1, 1000)).optional(), imageOffsetX: ex(finite(-100, 100)).optional(), imageOffsetY: ex(finite(-100, 100)).optional(), ...addressed }),
  z.object({ type: z.literal('askPlayer'), text: z.string().max(LIMITS.maxText), scope: varScope, name: varName, signal: signalName, look: windowLookSchema.optional(), image: assetId.nullable().optional(), ...addressed }),
  z.object({ type: z.literal('openGuestbook'), ...addressed }),
  z.object({ type: z.literal('goToSubspace'), handle: z.string().max(40), customArrival: z.boolean(), x: ex(coord), z: ex(coord), toMenu: z.boolean().optional(), ...addressed }),
  z.object({ type: z.literal('wait'), seconds: ex(finite(0.1, 120)), ...addressed }),
  z.object({ type: z.literal('setFog'), mode: z.enum(['off', 'linear', 'dense']), color: hexColor.nullable(), density: unitRange, near: ex(finite(0, 100)), fade, audience, ...addressed }),
  z.object({ type: z.literal('setLight'), brightness: unitRange, tint: hexColor, vignette: unitRange, fade, audience, ...addressed }),
  // The room camera's schema comes further down this file.
  z.object({ type: z.literal('setCamera'), camera: z.lazy(() => roomCameraSchema).nullable(), instant: z.boolean(), audience, ...addressed }),
  z.object({
    type: z.literal('setParticles'),
    kind: z.enum(PARTICLE_KINDS),
    density: unitRange,
    color: hexColor.nullable(),
    speed: ex(finite(0.1, 3)),
    wind: ex(finite(-1, 1)),
    texture: assetId.nullable().default(null),
    size: ex(finite(0.2, 5)).default(1),
    fade,
    audience,
    ...addressed,
  }),
  z.object({ type: z.literal('resetAmbience'), fade, ...addressed }),
  z.object({ type: z.literal('setGlow'), mode: toggleMode, color: hexColor.nullable(), audience, ...addressed }),
  z.object({ type: z.literal('flash'), color: hexColor, seconds: ex(finite(0.05, 10)), strength: unitRange, audience, ...addressed }),
  z.object({ type: z.literal('lightning'), strikes: ex(z.number().int().min(1).max(5)), audience, ...addressed }),
  z.object({ type: z.literal('shake'), strength: unitRange, seconds: ex(finite(0.05, 10)), audience, ...addressed }),
  z.object({ type: z.literal('sendSignal'), name: signalName, ...addressed }),
  z.object({ type: z.literal('repeat'), times: ex(z.number().int().min(1).max(LIMITS.maxRepeat)), ...addressed }),
  z.object({ type: z.literal('oneOf'), count: ex(z.number().int().min(1).max(LIMITS.maxActions)), ...addressed }),
  z.object({ type: z.literal('cancelWaits'), ...addressed }),
  z.object({ type: z.literal('giveAchievement'), achievement: z.string().max(64), ...addressed }),
  z.object({
    type: z.literal('showHud'),
    key: z.string().max(LIMITS.maxHudKey),
    label: z.string().max(LIMITS.maxHudLabel),
    mode: z.enum(['variable', 'text', 'countdown', 'progress']),
    seconds: ex(finite(0, 3600)),
    audience,
    var: varRef.optional(),
    ...addressed,
  }),
  z.object({ type: z.literal('hideHud'), key: z.string().max(LIMITS.maxHudKey), audience, ...addressed }),
  z.object({ type: z.literal('setLoopSound'), mode: toggleMode, ...addressed }),
  z.object({ type: z.literal('giveItem'), name: z.string().max(LIMITS.maxItemName), image: assetId.nullable(), droppable: z.boolean(), slot: z.enum(['hand', 'head']).optional(), pixelArt: z.boolean().optional(), stack: z.boolean().optional(), ...addressed }),
  z.object({ type: z.literal('takeItem'), item: z.string().max(LIMITS.maxItemName), ...addressed }),
  z.object({ type: z.literal('spawnCopy'), template: z.string().max(64), relative: z.boolean(), x: ex(coord), y: ex(coord), z: ex(coord), minutes: ex(finite(0.1, 1440)), ...addressed }),
  z.object({ type: z.literal('deleteCopy'), ...addressed }),
])) as unknown as z.ZodType<InteractionAction>;

export const ruleSchema: z.ZodType<InteractionRule> = z.object({
  id: id,
  enabled: z.boolean(),
  name: z.string().max(LIMITS.maxRuleName).optional(),
  trigger: triggerSchema,
  match: z.enum(['all', 'any']).optional(),
  conditions: z.array(conditionSchema).max(LIMITS.maxConditions),
  actions: z.array(actionSchema).max(LIMITS.maxActions),
  else: z.array(actionSchema).max(LIMITS.maxActions).optional(),
  cooldown: finite(0, 600),
  sharedCooldown: z.boolean().optional(),
});

const unit = finite(0, 1);
export const hitRectSchema: z.ZodType<HitRect> = z.object({ x: unit, y: unit, w: finite(0.001, 1), h: finite(0.001, 1) });

export const hitboxSchema: z.ZodType<Hitbox> = z.object({
  mode: z.enum(['sprite', 'auto', 'manual']),
  rects: z.array(hitRectSchema).max(LIMITS.maxHitRects),
});

const shapeLen = finite(0.02, 50);
const shapeAt = { x: finite(-50, 50), y: finite(-50, 50), z: finite(-50, 50) };
export const colliderShapeSchema: z.ZodType<ColliderShape> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('box'), ...shapeAt, w: shapeLen, h: shapeLen, d: shapeLen, yaw: finite(-360, 360) }),
  z.object({ kind: z.literal('cylinder'), ...shapeAt, r: finite(0.01, 25), h: shapeLen }),
]);

export const glowSchema: z.ZodType<ObjectGlow> = z.object({
  on: z.boolean(),
  color: hexColor,
  radius: finite(0.2, 30),
  intensity: finite(0, 2),
  flicker: z.enum(GLOW_FLICKERS),
  unlit: z.boolean(),
  halo: z.boolean(),
});

const objectBase = {
  id: id,
  name: name,
  sprite: spriteSheetSchema,
  size: z.object({ w: finite(0.05, 50), h: finite(0.05, 50) }),
  scale: finite(0.05, 20),
  flipX: z.boolean(),
  // Wide: a rule turning an object "by N°" adds up turn after turn (the engine folds it back long before this).
  rotation: finite(-LIMITS.maxRotation, LIMITS.maxRotation),
  visible: z.boolean(),
  enabled: z.boolean(),
  animation: z.object({ playing: z.boolean(), loop: z.boolean() }),
  rules: z.array(ruleSchema).max(LIMITS.maxRules),
  localVars: varRecord,
  // Objects from before hitboxes behave exactly as they used to: the whole sprite.
  hitbox: hitboxSchema.default({ mode: 'sprite', rects: [] }),
  glow: glowSchema.optional(),
  unbounded: z.boolean().optional(),
  locked: z.boolean().optional(),
  parent: id.optional(),
  tags: z.array(z.string().min(1).max(LIMITS.maxTag)).max(LIMITS.maxTags).optional(),
  sign: signSchema(LIMITS.maxText).optional(),
  loop: z.object({ assetId: assetId.nullable(), on: z.boolean(), volume: finite(0, 1), radius: finite(0.5, 60) }).optional(),
  temp: z.object({ until: z.number().min(0), from: z.string().max(64) }).optional(),
  link: id.optional(),
  board: z.object({ name: varName, title: z.string().max(LIMITS.maxAchievementName), top: z.number().int().min(1).max(LIMITS.maxBoardTop), order: z.enum(['desc', 'asc']) }).optional(),
  opacity: finite(0, 1).optional(),
  glide: z.object({ seconds: finite(0, 600), ease, at: z.number().min(0) }).optional(),
  path: z
    .object({
      points: z.array(floorPoint).min(1).max(LIMITS.maxPathPoints),
      start: z.number().min(0),
      speed: finite(0.1, 20),
      loop: z.boolean(),
      lead: z.number().int().min(0).max(LIMITS.maxPathPoints).optional(),
      pausedAt: z.number().min(0).optional(),
    })
    .optional(),
  push: z.object({ weight: z.enum(['light', 'heavy']) }).optional(),
};

export const wallObjectSchema: z.ZodType<WallObject> = z.object({
  ...objectBase,
  kind: z.literal('wall'),
  wallId: z.enum(SURFACE_IDS),
  part: z.number().int().min(0).max(GRID * GRID).optional(),
  local: vec2,
  depthOffset: finite(0, 5),
  cutout: z.object({ mask: assetId.nullable(), invert: z.boolean() }).optional(),
  pivot: z.object({ x: finite(0, 1), y: finite(0, 1) }).optional(),
  tilt: z.object({ x: finite(-3600, 3600), y: finite(-3600, 3600) }).optional(),
});

const standingFields = {
  ...objectBase,
  position: vec3,
  anchor: z.object({ x: finite(-1, 2), y: finite(-1, 2) }),
  billboard: z.enum(['full', 'yaw', 'none']),
  tilt: z.object({ x: finite(-3600, 3600), z: finite(-3600, 3600) }).default({ x: 0, z: 0 }),
  collision: z.object({ enabled: z.boolean(), width: finite(0, 50), depth: finite(0, 50), yaw: finite(-3600, 3600).optional(), shapes: z.array(colliderShapeSchema).max(LIMITS.maxColliderShapes).optional() }),
  shadow: z
    .object({ on: z.boolean(), opacity: finite(0, 1), width: finite(0, 10), depth: finite(0, 10), x: finite(-20, 20), z: finite(-20, 20) })
    .optional(),
};

export const spatialObjectSchema: z.ZodType<SpatialObject> = z.object({ ...standingFields, kind: z.literal('spatial') });

const gait = z.enum(['walk', 'run']);
const pause = finite(0, 600);
const exprPoint = z.object({ x: ex(coord), z: ex(coord) });
const npcActivitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stand') }),
  z.object({ kind: z.literal('wander'), center: exprPoint, radius: finite(0.5, 30), pauseMin: pause, pauseMax: pause, gait }),
  z.object({
    kind: z.literal('patrol'),
    stops: z.array(z.object({ x: ex(coord), z: ex(coord), pauseMin: pause, pauseMax: pause, emote: z.string().max(40).nullable() })).max(LIMITS.maxNpcStops),
    mode: z.enum(['loop', 'pingpong']),
    gait,
  }),
  z.object({ kind: z.literal('follow'), distance: finite(0.5, 10), gait, notice: finite(1, 60).optional() }),
  z.object({ kind: z.literal('sit'), pose: z.enum(['sit', 'lie']), objectId: id.nullable(), gait }),
  z.object({ kind: z.literal('goTo'), point: exprPoint, gait }),
]);
const npcWhenSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('playerNear'), radius: finite(0.3, 30) }),
  z.object({ type: z.literal('playerLeft'), radius: finite(0.3, 30) }),
  z.object({ type: z.literal('click') }),
  z.object({ type: z.literal('interact') }),
  z.object({ type: z.literal('arrived') }),
  z.object({ type: z.literal('after'), seconds: finite(0, 3600) }),
  z.object({ type: z.literal('signal'), name: z.string().max(LIMITS.maxSignalName) }),
  z.object({ type: z.literal('var'), scope: z.enum(['subspace', 'local']), name: varName, op: compareOp, value: varValueSchema }),
  z.object({ type: z.literal('clock'), hours: z.number().int().min(0).max(23), minutes: z.number().int().min(0).max(59) }),
  z.object({ type: z.literal('dialogueEnd'), dialogue: id }),
]);
const npcDialogueSchema = z.object({
  id,
  name: z.string().max(LIMITS.maxNpcStateName),
  start: id,
  lines: z
    .array(
      z.object({
        id,
        text: z.string().max(LIMITS.maxText),
        emote: z.string().max(40).nullable(),
        image: assetId.nullable().optional(),
        answers: z
          .array(
            z.object({
              id,
              text: z.string().max(LIMITS.maxNpcAnswer),
              conditions: z.array(conditionSchema).max(LIMITS.maxConditions),
              actions: z.array(actionSchema).max(LIMITS.maxActions),
              next: id.nullable(),
              toState: id.nullable(),
            }),
          )
          .max(LIMITS.maxNpcAnswers),
        button: z.string().max(LIMITS.maxNpcAnswer),
        next: id.nullable(),
      }),
    )
    .min(1)
    .max(LIMITS.maxNpcLines),
});
export const npcBrainSchema: z.ZodType<NpcBrain> = z.object({
  states: z
    .array(
      z.object({
        id,
        name: z.string().max(LIMITS.maxNpcStateName),
        at: z.object({ x: finite(-1e5, 1e5), y: finite(-1e5, 1e5) }),
        activity: npcActivitySchema,
        onEnter: z.array(actionSchema).max(LIMITS.maxActions),
        lookAtPlayer: z.boolean(),
        lookRadius: finite(0.5, 30),
      }),
    )
    .min(1)
    .max(LIMITS.maxNpcStates),
  start: id,
  transitions: z.array(z.object({ id, from: id, to: id, when: npcWhenSchema })).max(LIMITS.maxNpcTransitions),
  dialogues: z.array(npcDialogueSchema).max(LIMITS.maxNpcDialogues).default([]),
}) as unknown as z.ZodType<NpcBrain>;
const npcLiveSchema: z.ZodType<NpcLive> = z.object({
  state: id,
  since: z.number().min(0),
  by: z.string().max(64).optional(),
  goal: z.object({ x: coord, z: coord }).optional(),
  phase: z.enum(['walk', 'rest', 'done']),
  until: z.number().min(0).optional(),
  step: z.number().int().min(0).max(LIMITS.maxNpcStops).optional(),
  back: z.boolean().optional(),
  pose: z.enum(['sit', 'lie']).optional(),
  talk: z.string().max(64).optional(),
});

export const npcObjectSchema: z.ZodType<NpcObject> = z.object({
  ...standingFields,
  kind: z.literal('npc'),
  npc: z.object({
    character: z.lazy(() => characterSchema),
    showName: z.boolean().default(true),
    idle: z.boolean().default(true),
    // NPCs from before their own logic just stand.
    brain: npcBrainSchema.default(() => standingBrain()),
    live: npcLiveSchema.optional(),
  }),
});

/**
 * Up to 26w42b an NPC was a spatial object carrying `npc: { character }`. Such an object turns into
 * an NPC of its own kind, its rules and place kept, its name shown over its head.
 */
function migrateObject(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const o = raw as { kind?: unknown; npc?: unknown };
  if (o.kind === 'spatial' && o.npc && typeof o.npc === 'object') return { ...o, kind: 'npc', npc: { showName: true, ...(o.npc as object) } };
  return raw;
}

export const groupObjectSchema: z.ZodType<GroupObject> = z.object({
  kind: z.literal('group'),
  id,
  name,
  parent: id.optional(),
  position: vec3,
  rotation: finite(-LIMITS.maxRotation, LIMITS.maxRotation),
  scale: finite(0.05, 20),
  visible: z.boolean(),
  enabled: z.boolean(),
  locked: z.boolean().optional(),
  rules: z.array(ruleSchema).max(LIMITS.maxRules),
  localVars: varRecord,
  tags: z.array(z.string().min(1).max(LIMITS.maxTag)).max(LIMITS.maxTags).optional(),
  unbounded: z.boolean().optional(),
});

export const objectSchema: z.ZodType<SubspaceObject> = z.preprocess(
  migrateObject,
  z.union([wallObjectSchema, spatialObjectSchema, npcObjectSchema, groupObjectSchema]),
) as unknown as z.ZodType<SubspaceObject>;

export const musicTrackSchema: z.ZodType<MusicTrack> = z.object({
  id: id,
  name: z.string().max(120),
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('asset'), assetId }),
    z.object({ kind: z.literal('url'), url: z.string().max(LIMITS.maxUrl).regex(/^https?:\/\//i) }),
  ]),
});

export const musicPlaybackSchema: z.ZodType<MusicPlayback> = z.object({
  trackId: z.string().max(64).nullable(),
  startedAt: z.number().min(0),
  pausedAt: z.number().min(0).nullable(),
});

export const musicSchema: z.ZodType<SubspaceMusic> = z.object({
  playing: z.boolean(),
  mode: z.enum(['one', 'list', 'shuffle']),
  volume: unit,
  tracks: z.array(musicTrackSchema).max(LIMITS.maxTracks),
  playback: musicPlaybackSchema,
});

export const surfaceLookSchema: z.ZodType<SurfaceLook> = z.object({
  color: hexColor.nullable(),
  texture: assetId.nullable(),
  repeat: z.number().int().min(SURFACE.minRepeat).max(SURFACE.maxRepeat),
  pixelArt: z.boolean(),
  frames: z.number().int().min(1).max(MAX_SHEET_FRAMES).optional(),
  vertical: z.boolean().optional(),
  fps: finite(0.5, 60).optional(),
});

function defaultSky(): SkyLook {
  return { kind: 'color', color: null, panorama: null, cube: { east: null, west: null, top: null, bottom: null, south: null, north: null } };
}

function defaultSurfaces(): RoomSurfaces {
  const look = (): SurfaceLook => ({ color: null, texture: null, repeat: 4, pixelArt: false });
  return { floor: look(), ceiling: look(), walls: look(), wallOverrides: {}, removed: [], sky: defaultSky() };
}

export const skySchema: z.ZodType<SkyLook> = z.object({
  kind: z.enum(['color', 'panorama', 'cube']),
  color: hexColor.nullable(),
  panorama: assetId.nullable(),
  cube: z.object(Object.fromEntries(SKY_FACES.map((f) => [f, assetId.nullable()])) as Record<(typeof SKY_FACES)[number], z.ZodNullable<typeof assetId>>),
});

export const roomSurfacesSchema: z.ZodType<RoomSurfaces> = z.object({
  floor: surfaceLookSchema,
  ceiling: surfaceLookSchema,
  walls: surfaceLookSchema,
  wallOverrides: z.partialRecord(z.enum(WALL_IDS), surfaceLookSchema),
  // Rooms from before these kept every wall and the white void around.
  removed: z.array(z.enum(REMOVABLE_SURFACES)).max(REMOVABLE_SURFACES.length).default([]),
  sky: skySchema.default(defaultSky),
});

export const fogSchema: z.ZodType<AmbienceFog> = z.object({
  mode: z.enum(['off', 'linear', 'dense']),
  color: hexColor.nullable(),
  near: finite(0, 100),
  density: finite(0, 1),
});

export const lightSchema: z.ZodType<AmbienceLight> = z.object({
  brightness: finite(0, 1),
  tint: hexColor,
  vignette: finite(0, 1),
  sky: z.boolean(),
});

export const particlesSchema: z.ZodType<AmbienceParticles> = z.object({
  kind: z.enum(PARTICLE_KINDS),
  density: finite(0, 1),
  color: hexColor.nullable(),
  speed: finite(0.1, 3),
  wind: finite(-1, 1),
  texture: assetId.nullable().default(null),
  size: finite(0.2, 5).default(1),
});

export const roomCameraSchema: z.ZodType<RoomCamera> = z.object({
  mode: z.enum(ROOM_CAMERA_MODES),
  side: z.enum(CAMERA_SIDES).optional(),
  tilt: finite(CAMERA_LIMITS.tilt.min, CAMERA_LIMITS.tilt.max).optional(),
  turn: z.boolean().optional(),
  zoom: z
    .object({ min: finite(CAMERA_LIMITS.zoom.min, CAMERA_LIMITS.zoom.max), max: finite(CAMERA_LIMITS.zoom.min, CAMERA_LIMITS.zoom.max) })
    .refine((z) => z.min <= z.max)
    .optional(),
  firstPerson: z.boolean().optional(),
  yaw: finite(-180, 180).optional(),
  pitch: finite(CAMERA_LIMITS.pitch.min, CAMERA_LIMITS.pitch.max).optional(),
  distance: finite(CAMERA_LIMITS.distance.min, CAMERA_LIMITS.distance.max).optional(),
  look: z.object({ x: finite(-200, 200), z: finite(-200, 200) }).optional(),
  follow: z.boolean().optional(),
  fov: finite(CAMERA_LIMITS.fov.min, CAMERA_LIMITS.fov.max).optional(),
});

export const ambienceSchema: z.ZodType<RoomAmbience> = z.object({
  fog: fogSchema.default(createFog),
  light: lightSchema.default(createLight),
  particles: particlesSchema.default(createParticles),
  shadeBan: z.object({ corners: z.boolean(), ssao: z.boolean() }).optional(),
  camera: roomCameraSchema.optional(),
});

export const varDefSchema: z.ZodType<VarDef> = z.object({
  name: varName,
  scope: varScope,
  initial: varValueSchema,
  description: z.string().max(LIMITS.maxVarDescription).optional(),
  remember: z.boolean().optional(),
});

export const achievementSchema: z.ZodType<Achievement> = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  name: z.string().min(1).max(LIMITS.maxAchievementName),
  description: z.string().max(LIMITS.maxAchievementText),
  image: assetId.nullable(),
  pixelated: z.boolean().optional(),
  look: windowLookSchema.optional(),
});

export const logicSleepSchema: z.ZodType<LogicSleep> = z.object({
  savedAt: z.number().min(0),
  waits: z
    .array(
      z.object({
        at: z.number().min(0),
        key: z.string().max(200),
        ruleId: id,
        objectId: id,
        actions: z.array(actionSchema).max(LIMITS.maxActions * LIMITS.maxRepeat),
        depth: z.number().int().min(0).max(64),
        player: z.object({
          id: z.string().max(64),
          // Not a room point: a wait the room itself started keeps NOBODY, far outside any room.
          position: z.object({ x: z.number(), y: z.number(), z: z.number() }),
          moving: z.boolean(),
          isOwner: z.boolean(),
          username: z.string().max(64).optional(),
          name: z.string().max(200).optional(),
        }),
      }),
    )
    .max(LIMITS.maxSleepingWaits),
});

/** A variable a raw (not yet parsed) step, condition or trigger names: its scope, or null. */
function rawVarScope(o: Record<string, unknown>): string | null {
  if (typeof o.name !== 'string') return null;
  if (o.type === 'setLocalVar') return 'local';
  if (o.type === 'setSubspaceVar') return 'subspace';
  return o.scope === 'local' || o.scope === 'subspace' || o.scope === 'player' || o.scope === 'group' ? o.scope : null;
}

/** Each string anywhere in `v` run through `fill`; `seen` hears of every {scope, name} record on the way. */
function walkRaw(v: unknown, fill: ((s: string) => string) | null, seen?: (scope: string, name: string) => void): unknown {
  if (typeof v === 'string') return fill ? fill(v) : v;
  if (Array.isArray(v)) return v.map((x) => walkRaw(x, fill, seen));
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  const scope = rawVarScope(o);
  if (scope && seen) seen(scope, o.name as string);
  const out: Record<string, unknown> = {};
  // A variable's own name is a name, never words to fill in.
  for (const [k, x] of Object.entries(o)) out[k] = scope && k === 'name' ? x : walkRaw(x, fill, seen);
  return out;
}

/**
 * Up to 26w43a texts said {игрок.ник}, {сейчас.время} and a bare {счёт}; they are read in the
 * words of src/interaction/substitutions.ts, so a room shows the same as before.
 */
function migrateSubstitutions(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const d = raw as { objects?: unknown; variables?: unknown; varDefs?: unknown; achievements?: unknown };
  if (!Array.isArray(d.objects) || !(JSON.stringify(d.objects).includes('{') || JSON.stringify(d.achievements ?? '').includes('{'))) return raw;
  const room = new Set<string>(d.variables && typeof d.variables === 'object' ? Object.keys(d.variables) : []);
  const localByDef = new Set<string>();
  for (const def of Array.isArray(d.varDefs) ? (d.varDefs as { scope?: unknown; name?: unknown }[]) : []) {
    if (typeof def?.name !== 'string') continue;
    if (def.scope === 'subspace') room.add(def.name);
    if (def.scope === 'local') localByDef.add(def.name);
  }
  const locals = new Map<unknown, Set<string>>();
  for (const o of d.objects as Record<string, unknown>[]) {
    const own = new Set<string>([...localByDef, ...(o?.localVars && typeof o.localVars === 'object' ? Object.keys(o.localVars) : [])]);
    walkRaw(o, null, (scope, name) => (scope === 'local' ? own.add(name) : scope === 'subspace' ? room.add(name) : undefined));
    locals.set(o, own);
  }
  const objects = (d.objects as Record<string, unknown>[]).map((o) => {
    const own = locals.get(o)!;
    return walkRaw(o, (t) => migrateText(t, (n) => own.has(n), (n) => room.has(n)));
  });
  const achievements = Array.isArray(d.achievements) ? walkRaw(d.achievements, (t) => migrateText(t, () => false, (n) => room.has(n))) : d.achievements;
  return { ...d, objects, ...(achievements !== undefined ? { achievements } : {}) };
}

/**
 * Up to 26w48a a group was only a mark `group: { id, name }` on each of its objects (two or more).
 * Each such group becomes a group object of the same id and name, standing where its X/Y/Z were
 * (the middle of its members, at their lowest point), placed in the list where its first member
 * was; its members name it as their parent. A mark left on one object alone just goes.
 */
function migrateGroupMarks(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const d = raw as { objects?: unknown; room?: unknown };
  if (!Array.isArray(d.objects)) return raw;
  const markOf = (o: unknown): { id: string; name: string } | null => {
    const g = o && typeof o === 'object' ? (o as { group?: unknown }).group : undefined;
    return g && typeof g === 'object' && typeof (g as { id?: unknown }).id === 'string' ? { id: (g as { id: string }).id, name: String((g as { name?: unknown }).name ?? '').slice(0, 80) || '...' } : null;
  };
  if (!d.objects.some((o) => o && typeof o === 'object' && 'group' in o)) return raw;
  const members = new Map<string, unknown[]>();
  for (const o of d.objects) {
    const m = markOf(o);
    if (m) members.set(m.id, [...(members.get(m.id) ?? []), o]);
  }
  const room = roomDimensionsSchema.safeParse(d.room);
  const anchor = (list: unknown[]) => {
    const things = list.map((o) => objectSchema.safeParse(o)).flatMap((p) => (p.success && isThing(p.data) ? [p.data] : []));
    return room.success && things.length ? groupAnchor(things, room.data) : { x: 0, y: 0, z: 0 };
  };
  const made = new Set<string>();
  const objects: unknown[] = [];
  for (const o of d.objects) {
    const m = markOf(o);
    if (!o || typeof o !== 'object' || !('group' in o)) {
      objects.push(o);
      continue;
    }
    const rest = { ...(o as Record<string, unknown>) };
    delete rest.group;
    const list = m ? (members.get(m.id) ?? []) : [];
    if (!m || list.length < 2) {
      objects.push(rest);
      continue;
    }
    if (!made.has(m.id)) {
      made.add(m.id);
      objects.push(newGroupObject(m.id, m.name, anchor(list)));
    }
    objects.push({ ...rest, parent: m.id });
  }
  return { ...d, objects };
}

/** A room's tree kept sound (see `tidyParents`), and no more groups and objects than it may hold. */
const objectList = z
  .array(objectSchema)
  .max(LIMITS.maxObjects + LIMITS.maxGroups)
  .transform((list) => tidyParents(list))
  .refine((list) => list.filter(isThing).length <= LIMITS.maxObjects, { message: 'too many objects' })
  .refine((list) => list.filter(isGroup).length <= LIMITS.maxGroups, { message: 'too many groups' });

export const subspaceSchema: z.ZodType<SubspaceData> = z.preprocess((raw) => migrateGroupMarks(migrateSubstitutions(raw)), z.object({
  id: id,
  name: name,
  createdAt: iso,
  modifiedAt: iso,
  room: roomDimensionsSchema,
  objects: objectList,
  variables: varRecord,
  varDefs: z.array(varDefSchema).max(LIMITS.maxVars).optional(),
  achievements: z.array(achievementSchema).max(LIMITS.maxAchievements).optional(),
  windowLook: windowLookSchema.optional(),
  logic: logicSleepSchema.optional(),
  spawn: spawnSchema,
  music: musicSchema.default(defaultMusic),
  // Worlds from before painted surfaces keep their white box.
  surfaces: roomSurfacesSchema.default(defaultSurfaces),
  // Rooms from before the ambience keep their clear, fully lit air.
  ambience: ambienceSchema.default(createAmbience),
})) as unknown as z.ZodType<SubspaceData>;

export const playerStateSchema: z.ZodType<PlayerState> = z.object({
  position: playerPosition,
  velocity: vec3,
  facing: z.union([z.literal(1), z.literal(-1)]),
  motion: z.enum(['idle', 'walk', 'run', 'jump']),
  emote: z.enum(EMOTE_IDS).nullable(),
  solo: z.boolean().optional().catch(undefined),
  rep: z.boolean().optional().catch(undefined),
  scale: z.number().min(0.3).max(4).optional(),
  // An activity this build doesn't know (a newer peer's) is dropped, not the whole move.
  activity: z.enum(ACTIVITIES).optional().catch(undefined),
  over: id.optional().catch(undefined),
});

export const playerInfoSchema: z.ZodType<PlayerInfo> = z.object({
  id: id,
  name: name,
  username: z.string().max(40),
  role: z.enum(['owner', 'admin', 'editor', 'guest']),
  characterId: id,
  rank: z.enum(['admin', 'moderator']).optional(),
  hidden: z.boolean().optional(),
});

/**
 * A stored room that no longer passes its schema (a number a rule ran past its limit, a stale
 * sleep, one broken object) made valid with the least change: numbers back into their range
 * (a rotation folded by whole turns), long strings and lists cut, a broken variable or the logic
 * sleep dropped, and only as the last resort a broken object removed. Null if that is not enough.
 */
export function repairSubspace(raw: unknown): { subspace: SubspaceData; fixes: string[] } | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = structuredClone(raw) as Record<string, unknown>;
  const fixes: string[] = [];
  for (let pass = 0; pass < 20; pass++) {
    const parsed = subspaceSchema.safeParse(data);
    if (parsed.success) return { subspace: parsed.data, fixes };
    const dropObjects = new Set<number>();
    for (const issue of parsed.error.issues) {
      const path = issue.path;
      const where = path.join('.');
      const parent = path.slice(0, -1).reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<PropertyKey, unknown>)[k as PropertyKey] : undefined), data) as Record<PropertyKey, unknown> | undefined;
      const key = path[path.length - 1] as PropertyKey | undefined;
      const value = parent && key !== undefined ? parent[key] : undefined;
      const bound = (issue as { maximum?: unknown; minimum?: unknown }).maximum ?? (issue as { minimum?: unknown }).minimum;
      if (path[0] === 'logic') {
        delete data.logic;
        fixes.push(`${where}: sleep dropped`);
      } else if (path[0] === 'room' && path[1] === 'cells' && data.room && typeof data.room === 'object') {
        // A broken floor plan: the room falls back to its rectangle (width × depth).
        delete (data.room as Record<string, unknown>).cells;
        fixes.push(`${where}: floor plan dropped`);
      } else if (parent && key !== undefined && (issue.code === 'too_big' || issue.code === 'too_small') && typeof bound === 'number') {
        if (typeof value === 'number') parent[key] = key === 'rotation' ? value % 360 : bound;
        else if (typeof value === 'string' && issue.code === 'too_big') parent[key] = value.slice(0, bound);
        else if (Array.isArray(value) && issue.code === 'too_big') value.length = bound;
        else if (path[0] === 'objects' && typeof path[1] === 'number') dropObjects.add(path[1]);
        else return null;
        fixes.push(`${where}: ${JSON.stringify(value)?.slice(0, 40)} → ${JSON.stringify(parent[key])?.slice(0, 40)}`);
      } else if (parent && key !== undefined && (path.at(-2) === 'variables' || path.at(-2) === 'localVars')) {
        delete parent[key];
        fixes.push(`${where}: variable dropped`);
      } else if (path[0] === 'objects' && typeof path[1] === 'number') dropObjects.add(path[1]);
      else return null;
    }
    const objects = data.objects as unknown[];
    for (const i of [...dropObjects].sort((a, b) => b - a)) {
      fixes.push(`objects.${i}: removed (${String((objects[i] as { name?: unknown } | undefined)?.name ?? '?')})`);
      objects.splice(i, 1);
    }
  }
  return null;
}

/** Human-readable first issue of a failed parse, for calm error messages. */
export function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'invalid';
  const path = issue.path.join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

/**
 * Runtime validation of everything that arrives from outside: `.subspace` files, network peers,
 * IndexedDB rows from older versions. Every schema is annotated with the TypeScript interface it
 * guards, so the two can never drift apart silently.
 *
 * Unknown keys are stripped; numbers must be finite and within sane bounds.
 */
import { z } from 'zod';
import { CUSTOM_PARTICLES } from './particles';
import { MAX_SHEET_FRAMES, NAME_MAX_LENGTH, PART_PIXEL_LIMITS } from '../config/character';
import { SURFACE } from '../config/render';
import type { SpriteAsset, SpriteSheet } from '../types/assets';
import type { AnimationProfile, BodyPartData, CharacterData, CharacterProportions } from '../types/character';
import { ACTIVITIES, BODY_PART_IDS, EMOTE_IDS, FRAME_STATES, MOTION_STYLE_IDS } from '../types/character';
import type { InteractionAction, InteractionCondition, InteractionRule, InteractionTrigger, VarValue } from '../types/interaction';
import type { AmbienceFog, AmbienceLight, AmbienceParticles, Hitbox, HitRect, MusicPlayback, MusicTrack, ObjectGlow, RoomAmbience, RoomSurfaces, SkyLook, SpatialObject, SubspaceData, SubspaceMusic, SubspaceObject, SurfaceLook, WallObject } from '../types/subspace';
import { GLOW_FLICKERS, PARTICLE_KINDS, REMOVABLE_SURFACES, SKY_FACES, SURFACE_IDS, WALL_IDS } from '../types/subspace';
import { createAmbience, createFog, createLight, createParticles } from './ambience';
import { defaultPart } from './character';
import type { PlayerInfo, PlayerState } from '../types/player';

export const LIMITS = {
  maxObjects: 400,
  maxRules: 24,
  maxConditions: 12,
  maxActions: 16,
  maxVars: 200,
  maxText: 500,
  maxVarName: 40,
  worldCoord: 100,
  maxHitRects: 16,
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
const coord = finite(-LIMITS.worldCoord, LIMITS.worldCoord);
export const vec2 = z.object({ x: coord, y: coord });
const vec3 = z.object({ x: coord, y: coord, z: coord });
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

const frameList = z.array(z.number().int().min(0).max(MAX_SHEET_FRAMES - 1)).max(64);

export const bodyPartSchema: z.ZodType<BodyPartData> = z.object({
  id: z.enum(BODY_PART_IDS),
  enabled: z.boolean(),
  sprite: spriteSheetSchema,
  anchor: z.object({ x: finite(-1, 2), y: finite(-1, 2) }),
  offset: z.object({ x: finite(-2000, 2000), y: finite(-2000, 2000) }),
  scale: finite(0.05, 10),
  flipX: z.boolean(),
  mirrorOf: z.enum(BODY_PART_IDS).nullable(),
  layer: z.number().int().min(-20).max(20),
  frames: z.object(Object.fromEntries(FRAME_STATES.map((s) => [s, frameList])) as Record<(typeof FRAME_STATES)[number], typeof frameList>),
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
export const makeAnimationProfileSchema = (emoteIds: readonly [string, ...string[]], styleIds: readonly [string, ...string[]]) =>
  z.object({
    id: id,
    name: localized,
    description: localized,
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
    idleEmoteChance: finite(0, 1),
    inertia: finite(0, 1),
    emotes: z.array(z.enum(emoteIds)).max(emoteIds.length),
    idleGags: z.array(z.enum(emoteIds)).max(emoteIds.length).optional(),
    style: z.enum(styleIds).optional(),
  });

export const animationProfileSchema = makeAnimationProfileSchema(EMOTE_IDS, MOTION_STYLE_IDS) as unknown as z.ZodType<AnimationProfile>;

export const characterSchema: z.ZodType<CharacterData> = z.object({
  id: id,
  name: name,
  createdAt: iso,
  modifiedAt: iso,
  pixelsPerUnit: finite(10, 10000),
  parts: z.object({
    ...(Object.fromEntries(BODY_PART_IDS.filter((p) => p !== 'hat').map((p) => [p, bodyPartSchema])) as Record<Exclude<(typeof BODY_PART_IDS)[number], 'hat'>, typeof bodyPartSchema>),
    // Files, rows and players from before headwear existed: an empty, switched-off slot.
    hat: bodyPartSchema.default(() => defaultPart('hat')),
  }),
  proportions: proportionsSchema,
  profileId: id,
  customProfile: animationProfileSchema.nullable(),
  // Files and rows from before the facing setting: the default art looks to the right.
  artFacing: z.enum(['left', 'right']).default('right'),
  particles: z.partialRecord(z.enum(CUSTOM_PARTICLES), assetId).optional(),
});

const radius = finite(0.1, 50);

export const triggerSchema: z.ZodType<InteractionTrigger> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('click') }),
  z.object({ type: z.literal('interact') }),
  z.object({ type: z.literal('touch') }),
  z.object({ type: z.literal('proximity'), radius }),
  z.object({ type: z.literal('enterArea'), radius }),
  z.object({ type: z.literal('leaveArea'), radius }),
]);

const compareOp = z.enum(['eq', 'neq', 'gt', 'lt', 'gte', 'lte']);

export const conditionSchema: z.ZodType<InteractionCondition> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('always') }),
  z.object({ type: z.literal('playerState'), state: z.enum(['moving', 'standing', 'owner', 'guest']) }),
  z.object({ type: z.literal('objectEnabled') }),
  z.object({ type: z.literal('objectDisabled') }),
  z.object({ type: z.literal('variable'), scope: z.enum(['local', 'subspace']), name: varName, op: compareOp, value: varValueSchema }),
  z.object({ type: z.literal('distance'), op: z.enum(['lt', 'gt']), value: finite(0, 100) }),
]);

const toggleMode = z.enum(['on', 'off', 'toggle']);
const varOp = z.enum(['set', 'add', 'toggle']);
const seconds = finite(0.2, 120);
const unitRange = finite(0, 1);
const fade = finite(0, 60);
const audience = z.enum(['all', 'self']);

export const actionSchema: z.ZodType<InteractionAction> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('showText'),
    text: z.string().max(LIMITS.maxText),
    seconds,
    vars: z.boolean().optional(),
    atPoint: z.boolean().optional(),
    relative: z.boolean().optional(),
    x: coord.optional(),
    y: coord.optional(),
    z: coord.optional(),
  }),
  z.object({ type: z.literal('playAnimation'), mode: z.enum(['play', 'stop', 'toggle', 'once']) }),
  z.object({ type: z.literal('setSprite'), assetId: assetId.nullable(), frameCount: z.number().int().min(1).max(MAX_SHEET_FRAMES) }),
  z.object({ type: z.literal('setVisibility'), mode: toggleMode }),
  z.object({ type: z.literal('setCollision'), mode: toggleMode }),
  z.object({ type: z.literal('setEnabled'), mode: toggleMode }),
  z.object({ type: z.literal('moveObject'), relative: z.boolean(), x: coord, y: coord, z: coord }),
  z.object({ type: z.literal('moveMatia'), x: coord, z: coord, relative: z.boolean().optional() }),
  z.object({ type: z.literal('playSound'), assetId: assetId.nullable(), volume: finite(0, 1) }),
  z.object({ type: z.literal('showImage'), assetId: assetId.nullable(), seconds }),
  z.object({ type: z.literal('setLocalVar'), name: varName, op: varOp, value: varValueSchema }),
  z.object({ type: z.literal('setSubspaceVar'), name: varName, op: varOp, value: varValueSchema }),
  z.object({ type: z.literal('openGuestbook') }),
  z.object({ type: z.literal('goToSubspace'), handle: z.string().max(40), customArrival: z.boolean(), x: coord, z: coord, toMenu: z.boolean().optional() }),
  z.object({ type: z.literal('wait'), seconds: finite(0.1, 120) }),
  z.object({ type: z.literal('setFog'), mode: z.enum(['off', 'linear', 'dense']), color: hexColor.nullable(), density: unitRange, near: finite(0, 100), fade, audience }),
  z.object({ type: z.literal('setLight'), brightness: unitRange, tint: hexColor, vignette: unitRange, fade, audience }),
  z.object({
    type: z.literal('setParticles'),
    kind: z.enum(PARTICLE_KINDS),
    density: unitRange,
    color: hexColor.nullable(),
    speed: finite(0.1, 3),
    wind: finite(-1, 1),
    texture: assetId.nullable().default(null),
    size: finite(0.2, 5).default(1),
    fade,
    audience,
  }),
  z.object({ type: z.literal('resetAmbience'), fade }),
  z.object({ type: z.literal('setGlow'), mode: toggleMode, color: hexColor.nullable(), audience }),
  z.object({ type: z.literal('flash'), color: hexColor, seconds: finite(0.05, 10), strength: unitRange, audience }),
  z.object({ type: z.literal('lightning'), strikes: z.number().int().min(1).max(5), audience }),
  z.object({ type: z.literal('shake'), strength: unitRange, seconds: finite(0.05, 10), audience }),
]);

export const ruleSchema: z.ZodType<InteractionRule> = z.object({
  id: id,
  enabled: z.boolean(),
  trigger: triggerSchema,
  conditions: z.array(conditionSchema).max(LIMITS.maxConditions),
  actions: z.array(actionSchema).max(LIMITS.maxActions),
  cooldown: finite(0, 600),
});

const unit = finite(0, 1);
export const hitRectSchema: z.ZodType<HitRect> = z.object({ x: unit, y: unit, w: finite(0.001, 1), h: finite(0.001, 1) });

export const hitboxSchema: z.ZodType<Hitbox> = z.object({
  mode: z.enum(['sprite', 'auto', 'manual']),
  rects: z.array(hitRectSchema).max(LIMITS.maxHitRects),
});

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
  rotation: finite(-3600, 3600),
  visible: z.boolean(),
  enabled: z.boolean(),
  animation: z.object({ playing: z.boolean(), loop: z.boolean() }),
  rules: z.array(ruleSchema).max(LIMITS.maxRules),
  localVars: varRecord,
  // Objects from before hitboxes behave exactly as they used to: the whole sprite.
  hitbox: hitboxSchema.default({ mode: 'sprite', rects: [] }),
  glow: glowSchema.optional(),
  unbounded: z.boolean().optional(),
  group: z.object({ id: id, name: name }).optional(),
};

export const wallObjectSchema: z.ZodType<WallObject> = z.object({
  ...objectBase,
  kind: z.literal('wall'),
  wallId: z.enum(SURFACE_IDS),
  local: vec2,
  depthOffset: finite(0, 5),
  cutout: z.object({ mask: assetId.nullable(), invert: z.boolean() }).optional(),
  pivot: z.object({ x: finite(0, 1), y: finite(0, 1) }).optional(),
});

export const spatialObjectSchema: z.ZodType<SpatialObject> = z.object({
  ...objectBase,
  kind: z.literal('spatial'),
  position: vec3,
  anchor: z.object({ x: finite(-1, 2), y: finite(-1, 2) }),
  billboard: z.enum(['full', 'yaw', 'none']),
  tilt: z.object({ x: finite(-3600, 3600), z: finite(-3600, 3600) }).default({ x: 0, z: 0 }),
  collision: z.object({ enabled: z.boolean(), width: finite(0, 50), depth: finite(0, 50) }),
  shadow: z
    .object({ on: z.boolean(), opacity: finite(0, 1), width: finite(0, 10), depth: finite(0, 10), x: finite(-20, 20), z: finite(-20, 20) })
    .optional(),
});

export const objectSchema: z.ZodType<SubspaceObject> = z.union([wallObjectSchema, spatialObjectSchema]);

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

export const ambienceSchema: z.ZodType<RoomAmbience> = z.object({
  fog: fogSchema.default(createFog),
  light: lightSchema.default(createLight),
  particles: particlesSchema.default(createParticles),
});

export const subspaceSchema: z.ZodType<SubspaceData> = z.object({
  id: id,
  name: name,
  createdAt: iso,
  modifiedAt: iso,
  room: z.object({ width: finite(2, 60), depth: finite(2, 60), height: finite(2, 20) }),
  objects: z.array(objectSchema).max(LIMITS.maxObjects),
  variables: varRecord,
  spawn: vec2,
  music: musicSchema.default(defaultMusic),
  // Worlds from before painted surfaces keep their white box.
  surfaces: roomSurfacesSchema.default(defaultSurfaces),
  // Rooms from before the ambience keep their clear, fully lit air.
  ambience: ambienceSchema.default(createAmbience),
});

export const playerStateSchema: z.ZodType<PlayerState> = z.object({
  position: vec3,
  velocity: vec3,
  facing: z.union([z.literal(1), z.literal(-1)]),
  motion: z.enum(['idle', 'walk', 'run', 'jump']),
  emote: z.enum(EMOTE_IDS).nullable(),
  scale: z.number().min(0.3).max(4).optional(),
  // An activity this build doesn't know (a newer peer's) is dropped, not the whole move.
  activity: z.enum(ACTIVITIES).optional().catch(undefined),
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

/** Human-readable first issue of a failed parse, for calm error messages. */
export function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'invalid';
  const path = issue.path.join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

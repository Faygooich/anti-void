import { z } from 'zod';
import type { CharacterData } from '../types/character';
import type { SubspaceData } from '../types/subspace';
import { insideWithMargin, shapeOf } from './roomShape';

/**
 * The New Year 2027 group photo: one shared picture of the copy of @novyy_god_podgotovka, where every
 * holder of the badge «2027» puts one Матия of theirs, where and how they like, until 5.01 00:00
 * Moscow; then it freezes for good and shows inside the badge. Design:
 * artifacts/new-year-2027/group-photo/plan.md.
 */

/** Most Матии on the photo. */
export const GROUP_PHOTO_MAX = 40;
/** The frame, px: one size everywhere (3:2), so the picture is the same on a phone and a computer. */
export const PHOTO_W = 1500;
export const PHOTO_H = 1000;
/** The final picture is drawn this many times sharper. */
export const PHOTO_FINAL_SCALE = 2;
/** The subspace whose copy is the photo's backdrop. */
export const PHOTO_ROOM_HANDLE = 'novyy_god_podgotovka';
/** How far a Матия keeps from the walls, metres. */
export const PHOTO_WALL_MARGIN = 0.3;

/**
 * The pose a player gives their Матия: the same channels her emotes move (CharacterAnimator's Pose),
 * as they are with facing `F = +1`; a mirrored Матия gets them through `mirrorPose`. Limits keep
 * every limb in the shapes the animations themselves reach.
 */
export const PHOTO_POSE_LIMITS = {
  bodyRot: 0.5,
  headRot: 0.6,
  // the IK swings an arm through the front, up to three quarters of a turn
  armL: 1.5 * Math.PI,
  armR: 1.5 * Math.PI,
  armLBend: 1.4,
  armRBend: 1.4,
  legL: 0.9,
  legR: 0.9,
  legLBend: 1.2,
  legRBend: 1.2,
} as const;
export type PhotoPoseChannel = keyof typeof PHOTO_POSE_LIMITS;
export const PHOTO_POSE_CHANNELS = Object.keys(PHOTO_POSE_LIMITS) as PhotoPoseChannel[];

export type PhotoPose = Record<PhotoPoseChannel, number>;

export const restPhotoPose = (): PhotoPose => Object.fromEntries(PHOTO_POSE_CHANNELS.map((c) => [c, 0])) as PhotoPose;

const channel = (c: PhotoPoseChannel) =>
  z
    .number()
    .finite()
    .transform((v) => Math.max(-PHOTO_POSE_LIMITS[c], Math.min(PHOTO_POSE_LIMITS[c], v)));

/** Anything out of range is pulled back to the limit rather than refused (a hand dragged too far). */
export const photoPoseSchema = z.object(Object.fromEntries(PHOTO_POSE_CHANNELS.map((c) => [c, channel(c).default(0)])) as Record<PhotoPoseChannel, z.ZodDefault<ReturnType<typeof channel>>>);

/** The camera the author chose, in the room's metres; fov = vertical degrees. */
export const photoCameraSchema = z.object({
  pos: z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() }),
  target: z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() }),
  fov: z.number().min(10).max(100),
});
export type PhotoCamera = z.infer<typeof photoCameraSchema>;

/** What a player sends for their own Матия. `baseVersion` = the version they last saw (null = none yet). */
export const photoPutSchema = z.object({
  characterId: z.string().min(1).max(80),
  x: z.number().finite(),
  z: z.number().finite(),
  facing: z.union([z.literal(1), z.literal(-1)]),
  pose: photoPoseSchema,
  baseVersion: z.number().int().min(0).nullable(),
});
export type PhotoPut = z.infer<typeof photoPutSchema>;

export interface PhotoEntry {
  username: string;
  /** A copy of the Матия as she was when last placed (later edits to her don't change the photo). */
  character: CharacterData;
  x: number;
  z: number;
  facing: 1 | -1;
  pose: PhotoPose;
  version: number;
  updatedMs: number;
}

export interface PhotoScene {
  /** The copy of the room, frozen at `takenMs`. */
  subspace: SubspaceData;
  camera: PhotoCamera | null;
  takenMs: number;
  /** The room drawn once from the camera (no Матии), for the editor; null until the admin's browser draws it. */
  backdrop?: PhotoBackdrop | null;
}

/** Most lamps the snapshot of the light keeps (the game lights a room with this many at once). */
export const PHOTO_LIGHT_LAMPS = 8;
const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

/**
 * The room's light and fog as they were when the backdrop was drawn (the game's ambience uniforms):
 * the Матии over the flat picture are lit with it, so they sit in the room's light without the room.
 */
export const photoLightSchema = z.object({
  ambient: vec3,
  lamps: z.array(z.object({ pos: vec3, color: vec3, radius: z.number().finite().positive() })).max(PHOTO_LIGHT_LAMPS),
  fog: z.object({ mode: z.number().int().min(0).max(2), color: vec3, center: vec3, near: z.number().finite(), density: z.number().finite().min(0) }),
  snow: z.number().min(0).max(1),
});
export type PhotoLight = z.infer<typeof photoLightSchema>;

/** The editor's backdrop: the picture (asset id, WebP), which copy and camera it was drawn for, and its light. */
export const photoBackdropSchema = z.object({
  image: z.string().regex(/^[0-9a-f]{64}$/),
  key: z.string().max(400),
  light: photoLightSchema,
});
export type PhotoBackdrop = z.infer<typeof photoBackdropSchema>;

/** What a backdrop was drawn for: this copy of the room from this camera (another one = drawn again). */
export const photoBackdropKey = (scene: Pick<PhotoScene, 'takenMs' | 'camera'>): string => `${scene.takenMs}|${JSON.stringify(scene.camera)}`;

/** The scene's backdrop, if it was drawn for the scene as it is now. */
export const backdropOf = (scene: PhotoScene | null | undefined): PhotoBackdrop | null =>
  scene?.camera && scene.backdrop && scene.backdrop.key === photoBackdropKey(scene) ? scene.backdrop : null;

/** What GET /api/event/ny2027/photo answers. */
export interface PhotoState {
  /** Changes with every saved move of anyone's Матия; `since` with the same number answers `same`. */
  rev: number;
  /** The photo is frozen (5.01 00:00 has passed). */
  frozen: boolean;
  /** The gift and the photo are open now (server time). */
  open: boolean;
  /** Whether the asking player has the badge «2027» (may place a Матия). */
  member: boolean;
  scene: PhotoScene | null;
  entries: PhotoEntry[];
  /** The final picture (asset id, WebP) once drawn. */
  finalImage: string | null;
  /** The season clock of the server, ms (with a test shift, if any: never learnt as the real clock). */
  now: number;
}

/** Whether a point is on the photo room's floor, clear of its walls. */
export function onPhotoFloor(subspace: Pick<SubspaceData, 'room'>, x: number, z: number): boolean {
  return insideWithMargin(shapeOf(subspace.room), x, z, PHOTO_WALL_MARGIN);
}

/** Same entry content (to answer a repeated request with the same version). */
export function samePlacement(a: Pick<PhotoEntry, 'x' | 'z' | 'facing' | 'pose'> & { characterId: string }, b: Pick<PhotoEntry, 'x' | 'z' | 'facing' | 'pose'> & { characterId: string }): boolean {
  if (a.characterId !== b.characterId || a.x !== b.x || a.z !== b.z || a.facing !== b.facing) return false;
  return PHOTO_POSE_CHANNELS.every((c) => a.pose[c] === b.pose[c]);
}

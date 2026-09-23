import type { SpriteSheet } from './assets';

export const BODY_PART_IDS = ['torso', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'tail'] as const;
export type BodyPartId = (typeof BODY_PART_IDS)[number];

/** Bone names of the simple skeleton. `root` sits between the feet. */
export type BoneId = 'root' | BodyPartId;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Motion states a part can have dedicated sprite-sheet frames for. */
export const FRAME_STATES = ['idle', 'walk', 'run', 'jump'] as const;
export type FrameState = (typeof FRAME_STATES)[number];

export interface BodyPartData {
  id: BodyPartId;
  /** Only the tail can be switched off. */
  enabled: boolean;
  /** One source frame is `sprite.frameWidth × sprite.frameHeight` px; uploads must match. */
  sprite: SpriteSheet;
  /**
   * Pivot inside the part, normalised: (0,0) bottom-left, (1,1) top-right. The joint rotates
   * around this point (an arm pivots at the shoulder, so its anchor is near the top).
   */
  anchor: Vec2;
  /** Extra joint offset from the parent's attach point, in source px. */
  offset: Vec2;
  scale: number;
  /** Flip this part's own image horizontally (UV flip, no second file). */
  flipX: boolean;
  /**
   * Mirror mode: draw the opposite part's image flipped instead of an own upload
   * (right arm = mirrored left arm). Only for symmetric parts.
   */
  mirrorOf: BodyPartId | null;
  /** Draw order inside the character; higher is in front. */
  layer: number;
  /** Frame indices of the sheet used per motion state; empty = frame 0. */
  frames: Record<FrameState, number[]>;
}

export interface CharacterProportions {
  height: number;
  bodySize: number;
  headSize: number;
  armSize: number;
  legSize: number;
  armLength: number;
  legLength: number;
  tailSize: number;
}

export const EMOTE_IDS = ['wave', 'hop', 'nod', 'shiver', 'wiggle', 'stretch', 'shrug', 'spin'] as const;
export type EmoteId = (typeof EMOTE_IDS)[number];

/**
 * A character's temperament as numbers. The animator reads only this, so a new temperament is
 * a new object — no engine changes.
 */
export interface AnimationProfile {
  id: string;
  name: { ru: string; en: string };
  description: { ru: string; en: string };
  /** Breathing / idle cycle speed multiplier. */
  idleSpeed: number;
  /** Global motion amplitude multiplier. */
  amplitude: number;
  /** Movement speed multiplier. */
  walkSpeed: number;
  /** Step frequency multiplier. */
  stepRate: number;
  /** Arm swing while walking, radians. */
  armSwing: number;
  /** Resting arm spread away from the body, radians. */
  armSpread: number;
  /** Head bob and tilt, radians. */
  headMotion: number;
  /** Torso sway, radians. */
  bodySway: number;
  /** Vertical bounce per step, metres. */
  bounce: number;
  /** Forward lean while moving, radians. */
  lean: number;
  /** High-frequency restlessness (nervous twitching), 0..1. */
  jitter: number;
  /** Chance per second of a random idle emote while standing. */
  idleEmoteChance: number;
  /** How much the body keeps swinging after a stop, 0..1. */
  inertia: number;
  emotes: EmoteId[];
}

export interface CharacterData {
  id: string;
  name: string;
  createdAt: string;
  modifiedAt: string;
  pixelsPerUnit: number;
  parts: Record<BodyPartId, BodyPartData>;
  proportions: CharacterProportions;
  /** Id of a built-in AnimationProfile, or of `customProfile`. */
  profileId: string;
  customProfile: AnimationProfile | null;
  /**
   * Which way the Матия looks in the uploaded artwork. The renderer mirrors the whole body so the
   * Матия always faces where it walks, whichever way the artist drew it.
   */
  artFacing: ArtFacing;
}

export type ArtFacing = 'left' | 'right';

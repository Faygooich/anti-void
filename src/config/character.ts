import type { BodyPartId, CharacterProportions } from '../types/character';

/**
 * How many source pixels make one metre in the world. Parts are authored in pixels (so the
 * artist knows exactly what canvas to draw on) and converted to world size with this ratio.
 * The default sizes below are big enough for smooth, painterly artwork — not pixel art.
 */
export const DEFAULT_PIXELS_PER_UNIT = 400;
export const PIXELS_PER_UNIT_RANGE = { min: 50, max: 2000 } as const;

/** Source frame size limits (one frame, in px). */
export const PART_PIXEL_LIMITS = { min: 4, max: 2048 } as const;
/** Maximum frames in one horizontal sprite sheet. */
export const MAX_SHEET_FRAMES = 32;
/** Maximum uploaded image dimension on either side. */
export const MAX_IMAGE_SIDE = 8192;
/** Largest uploadable image. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** Largest asset of any kind (background music is the big one). */
export const MAX_ASSET_BYTES = 24 * 1024 * 1024;

export const DEFAULT_PART_SIZES: Record<BodyPartId, { w: number; h: number }> = {
  head: { w: 256, h: 240 },
  torso: { w: 240, h: 280 },
  leftArm: { w: 88, h: 240 },
  rightArm: { w: 88, h: 240 },
  leftLeg: { w: 104, h: 232 },
  rightLeg: { w: 104, h: 232 },
  tail: { w: 200, h: 120 },
  hat: { w: 240, h: 110 },
};

interface Range {
  min: number;
  max: number;
  step: number;
  default: number;
}

/**
 * Proportion sliders. Each value is a multiplier. The ranges keep every combination readable:
 * the largest head is still smaller than the room and limbs can't detach visually.
 */
export const PROPORTION_LIMITS: Record<keyof CharacterProportions, Range> = {
  height: { min: 0.6, max: 1.5, step: 0.01, default: 1 },
  bodySize: { min: 0.7, max: 1.4, step: 0.01, default: 1 },
  headSize: { min: 0.6, max: 1.6, step: 0.01, default: 1 },
  armSize: { min: 0.6, max: 1.4, step: 0.01, default: 1 },
  legSize: { min: 0.6, max: 1.4, step: 0.01, default: 1 },
  armLength: { min: 0.6, max: 1.5, step: 0.01, default: 1 },
  legLength: { min: 0.5, max: 1.5, step: 0.01, default: 1 },
  tailSize: { min: 0.4, max: 1.8, step: 0.01, default: 1 },
};

/**
 * Part offsets are clamped to this share of the part's own (scaled) frame size on each axis,
 * so a part can be nudged into place but never flies off the body.
 */
export const PART_OFFSET_LIMIT_RATIO = 0.5;
/** Floor of the offset limit (px), so tiny parts can still be moved a little. */
export const PART_OFFSET_MIN_LIMIT_PX = 8;
export const PART_SCALE_RANGE = { min: 0.25, max: 3 } as const;
/** With the editor's lock open: as far as the character format goes (see model/schemas). */
export const UNLOCKED_PROPORTION_RANGE = { min: 0.1, max: 10 } as const;
export const UNLOCKED_PART_SCALE_RANGE = { min: 0.05, max: 10 } as const;
export const UNLOCKED_OFFSET_PX = 2000;
/** Anchor points: usually inside the picture (0-1), with the lock open up to a picture's width/height beyond it. */
export const ANCHOR_RANGE = { min: 0, max: 1 } as const;
export const UNLOCKED_ANCHOR_RANGE = { min: -1, max: 2 } as const;
/** Accounts that see the lock in the Матия editor. */
export const UNLOCK_USERNAMES = ['faygooich', 'taisiyatem'];
export const SHEET_FPS_RANGE = { min: 1, max: 30 } as const;
export const NAME_MAX_LENGTH = 32;

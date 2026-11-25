import { KOLPAK_ART } from '../content/season/kolpak.gen';
import type { BodyPartId, CharacterProportions, Vec2 } from '../types/character';

/**
 * The Матия skeleton. Every part hangs from a parent at a normalised attach point of the
 * parent's rectangle, so animation is a handful of joint rotations rather than absolute
 * coordinates. `root` is the point between the feet; the torso's vertical placement is solved
 * so the lowest foot touches the floor.
 *
 * Left/right are screen-left/screen-right: the billboard always faces the camera.
 */
export interface BoneDef {
  parent: 'root' | BodyPartId;
  /** Where on the parent this joint sits (0..1 of parent width/height, y up). */
  attach: Vec2;
  /** Default pivot inside this part. */
  anchor: Vec2;
  /** Default draw order. */
  layer: number;
  /** The paired part a mirror toggle copies from, if the part is symmetric. */
  pair: BodyPartId | null;
  /** Which proportion sliders scale this part: [uniform size, extra vertical length]. */
  sizeProp: keyof CharacterProportions;
  lengthProp: keyof CharacterProportions | null;
}

export const SKELETON: Record<BodyPartId, BoneDef> = {
  torso: { parent: 'root', attach: { x: 0.5, y: 0 }, anchor: { x: 0.5, y: 0 }, layer: 2, pair: null, sizeProp: 'bodySize', lengthProp: null },
  head: { parent: 'torso', attach: { x: 0.5, y: 0.93 }, anchor: { x: 0.5, y: 0.06 }, layer: 5, pair: null, sizeProp: 'headSize', lengthProp: null },
  leftArm: { parent: 'torso', attach: { x: 0.14, y: 0.86 }, anchor: { x: 0.5, y: 0.92 }, layer: 4, pair: 'rightArm', sizeProp: 'armSize', lengthProp: 'armLength' },
  rightArm: { parent: 'torso', attach: { x: 0.86, y: 0.86 }, anchor: { x: 0.5, y: 0.92 }, layer: 4, pair: 'leftArm', sizeProp: 'armSize', lengthProp: 'armLength' },
  leftLeg: { parent: 'torso', attach: { x: 0.32, y: 0.1 }, anchor: { x: 0.5, y: 0.94 }, layer: 1, pair: 'rightLeg', sizeProp: 'legSize', lengthProp: 'legLength' },
  rightLeg: { parent: 'torso', attach: { x: 0.68, y: 0.1 }, anchor: { x: 0.5, y: 0.94 }, layer: 1, pair: 'leftLeg', sizeProp: 'legSize', lengthProp: 'legLength' },
  tail: { parent: 'torso', attach: { x: 0.8, y: 0.22 }, anchor: { x: 0.08, y: 0.4 }, layer: 0, pair: null, sizeProp: 'tailSize', lengthProp: null },
  // Headwear sits on the crown of the head and grows with it; layer 6 is over the head, 4 behind it.
  hat: { parent: 'head', attach: { x: 0.5, y: 0.88 }, anchor: { x: 0.5, y: 0.2 }, layer: 6, pair: null, sizeProp: 'headSize', lengthProp: null },
  // The New Year колпак (gift 1, model/kolpak.ts): the author's picture, over the head and any headwear.
  kolpak: { parent: 'head', attach: { x: 0.5, y: 0.88 }, anchor: { x: KOLPAK_ART.anchor.x, y: KOLPAK_ART.anchor.y }, layer: 7, pair: null, sizeProp: 'headSize', lengthProp: null },
};

/** Parents before children — the order transforms are resolved in. */
export const BONE_ORDER: readonly BodyPartId[] = ['torso', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'tail', 'hat', 'kolpak'];

export const SYMMETRIC_PARTS: readonly BodyPartId[] = ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

/**
 * The spider-legged gift (New Year 2026-27) is put together from pictures, one per part, as the
 * drawing kit lists them (artifacts/new-year-2027/kit/README.md, section 4; templates in kit/gift/).
 * The author's PNG `src/content/season/gift/<name>.png` replaces a part as it is; until it exists
 * the part is drawn by code in the season's pencil (giftPencil.ts).
 *
 * Sizes and points are the template's, in its pixels: 8 px per rig unit (one rig unit = one CSS
 * pixel at scale 1), so the box (58×44 units) is about 60 px on screen.
 */

export const PX_PER_UNIT = 8;

export type GiftPartName =
  | 'body'
  | 'lid'
  | 'bow-loop-left'
  | 'bow-loop-right'
  | 'bow-tail-left'
  | 'bow-tail-right'
  | 'bow-knot'
  | 'slot'
  | 'eyes-open'
  | 'eyes-blink'
  | 'eyes-wide'
  | 'eyes-happy'
  | 'eyes-tired'
  | 'leg-front-upper'
  | 'leg-front-lower'
  | 'leg-back-upper'
  | 'leg-back-lower'
  | 'knee'
  | 'body-flat'
  | 'badge-2027';

export interface GiftPart {
  /** Canvas size, template px. */
  w: number;
  h: number;
  /** The point the rig hangs the part by (template px). */
  pivot: [number, number];
  /** A second point (a leg's other end, the lid's hinge), template px. */
  end?: [number, number];
  /** What it is, for the kit's list. */
  note: string;
}

export const GIFT_PARTS: Record<GiftPartName, GiftPart> = {
  // Cut from the author's drawings by tools/gift-cut/cut.py (2026-11-25): its numbers.
  body: { w: 473, h: 360, pivot: [236.2, 347.1], note: 'корпус с лентой; точка: низ-середина коробки' },
  lid: { w: 534, h: 110, pivot: [270, 88.8], note: 'крышка с лентой; точка: середина верха закрытой коробки' },
  'bow-loop-left': { w: 125, h: 100, pivot: [120.4, 95.8], note: 'левая петля банта, точка у узла' },
  'bow-loop-right': { w: 125, h: 108, pivot: [4.2, 103.5], note: 'правая петля банта, точка у узла' },
  'bow-tail-left': { w: 105, h: 142, pivot: [100.7, 4.2], note: 'левый хвостик ленты' },
  'bow-tail-right': { w: 110, h: 138, pivot: [4.2, 4.2], note: 'правый хвостик ленты' },
  'bow-knot': { w: 50, h: 50, pivot: [24.6, 24.6], note: 'узел банта' },
  slot: { w: 397, h: 95, pivot: [190.5, 423.9], note: 'чёрная щель под крышкой; точка: низ-середина коробки' },
  'eyes-open': { w: 192, h: 49, pivot: [91.9, 403.4], note: 'глаза-звёздочки в щели; точка: низ-середина коробки' },
  'eyes-blink': { w: 240, h: 80, pivot: [120, 40], note: 'глаза: моргнул' },
  'eyes-wide': { w: 240, h: 80, pivot: [120, 40], note: 'глаза: испуг, широко' },
  'eyes-happy': { w: 240, h: 80, pivot: [120, 40], note: 'глаза: радость, ^^' },
  'eyes-tired': { w: 240, h: 80, pivot: [120, 40], note: 'глаза: устал, полуприкрыты' },
  // A left leg (its knee bends to the left); the right-hand legs draw it mirrored.
  'leg-front-upper': { w: 61, h: 216, pivot: [30, 187], end: [30, 27], note: 'лапка, верх: бедро внизу, коленка вверху' },
  'leg-front-lower': { w: 105, h: 298, pivot: [52, 28], end: [52, 269], note: 'лапка, низ: коленка вверху, кончик внизу' },
  'leg-back-upper': { w: 61, h: 216, pivot: [30, 187], end: [30, 27], note: 'лапка заднего ряда, верх' },
  'leg-back-lower': { w: 105, h: 298, pivot: [52, 28], end: [52, 269], note: 'лапка заднего ряда, низ' },
  knee: { w: 50, h: 50, pivot: [25, 25], note: 'коленка, прячет стык' },
  'body-flat': { w: 600, h: 140, pivot: [300, 120], note: 'сложенная плоская коробка (конец финала)' },
  'badge-2027': { w: 512, h: 512, pivot: [256, 256], note: 'лицо значка «2027» в финале' },
};

/** Where the bow's knot sits on the lid, rig units from the lid's point (the author's drawing). */
export const BOW_AT: [number, number] = [-3.21, -9.07];
/** The middle of the eyes, rig units above the box's bottom (negative = up). */
export const EYES_MID_Y = -47.35;
/** How far the lid lifts at its most (the slot's height), rig units. */
export const LID_OPEN = 9.5;

export const GIFT_PART_NAMES = Object.keys(GIFT_PARTS) as GiftPartName[];

/** A leg segment's length in rig units (between its two points). */
export function segLength(name: 'leg-front-upper' | 'leg-front-lower' | 'leg-back-upper' | 'leg-back-lower'): number {
  const p = GIFT_PARTS[name];
  return Math.hypot(p.end![0] - p.pivot[0], p.end![1] - p.pivot[1]) / PX_PER_UNIT;
}

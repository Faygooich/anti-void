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
  body: { w: 520, h: 400, pivot: [260, 380], note: 'корпус: обёртка, горошек, лента-полоса, дальняя сторона на тон темнее' },
  lid: { w: 580, h: 140, pivot: [290, 120], end: [26, 120], note: 'крышка с полосой ленты; низ-центр и шарнир слева' },
  'bow-loop-left': { w: 200, h: 160, pivot: [180, 140], note: 'левая петля банта, точка у узла' },
  'bow-loop-right': { w: 200, h: 160, pivot: [20, 140], note: 'правая петля банта, точка у узла' },
  'bow-tail-left': { w: 120, h: 140, pivot: [100, 14], note: 'левый хвостик ленты' },
  'bow-tail-right': { w: 120, h: 140, pivot: [20, 14], note: 'правый хвостик ленты' },
  'bow-knot': { w: 100, h: 90, pivot: [50, 45], note: 'узел банта' },
  'eyes-open': { w: 240, h: 80, pivot: [120, 40], note: 'глаза в щели: обычные' },
  'eyes-blink': { w: 240, h: 80, pivot: [120, 40], note: 'глаза: моргнул' },
  'eyes-wide': { w: 240, h: 80, pivot: [120, 40], note: 'глаза: испуг, широко' },
  'eyes-happy': { w: 240, h: 80, pivot: [120, 40], note: 'глаза: радость, ^^' },
  'eyes-tired': { w: 240, h: 80, pivot: [120, 40], note: 'глаза: устал, полуприкрыты' },
  'leg-front-upper': { w: 70, h: 420, pivot: [35, 400], end: [35, 20], note: 'ножка переднего ряда, верх: бедро внизу, коленка вверху' },
  'leg-front-lower': { w: 70, h: 540, pivot: [35, 20], end: [35, 520], note: 'ножка переднего ряда, низ: коленка вверху, кончик внизу' },
  'leg-back-upper': { w: 70, h: 420, pivot: [35, 400], end: [35, 20], note: 'ножка заднего ряда, верх' },
  'leg-back-lower': { w: 70, h: 540, pivot: [35, 20], end: [35, 520], note: 'ножка заднего ряда, низ' },
  knee: { w: 50, h: 50, pivot: [25, 25], note: 'коленка, прячет стык' },
  'body-flat': { w: 600, h: 140, pivot: [300, 120], note: 'сложенная плоская коробка (конец финала)' },
  'badge-2027': { w: 512, h: 512, pivot: [256, 256], note: 'лицо значка «2027» в финале' },
};

export const GIFT_PART_NAMES = Object.keys(GIFT_PARTS) as GiftPartName[];

/** A leg segment's length in rig units (between its two points). */
export function segLength(name: 'leg-front-upper' | 'leg-front-lower' | 'leg-back-upper' | 'leg-back-lower'): number {
  const p = GIFT_PARTS[name];
  return Math.hypot(p.end![0] - p.pivot[0], p.end![1] - p.pivot[1]) / PX_PER_UNIT;
}

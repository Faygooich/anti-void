/** A wall sticker's width at scale 1, px. Bigger than a profile sticker: the wall is the whole screen. */
export const WALL_STICKER_WIDTH = 150;
/** How far a sticker can be resized by its corner, as on a profile. */
export const WALL_SCALE_MIN = 0.5;
export const WALL_SCALE_MAX = 1.6;
/** Air kept around the receipt: a sticker never goes on it or under it. */
const RECEIPT_MARGIN = 14;
/** Stickers may touch a little at their edges, as cut-outs do, but never lie on each other. */
const TOUCH = 10;
const EDGE = 8;

/**
 * The phone's wall: no room beside the receipt there, so a row of stickers above it and the rest below.
 * Each sticker has a spot of its own there (the payer's choice on a phone, found by itself otherwise),
 * in units of a wall 360 wide, scaled to the screen.
 */
export const PHONE_BREAK = 760;
export const PHONE_WALL_W = 360;
export const PHONE_STICKER_WIDTH = 90;
/** Where the receipt starts on a phone: room for one row of stickers above it. */
export const PHONE_TOP = 120;

/** A sticker's middle (x from the wall's middle line, y from its top), turn and size. */
export interface Spot {
  x: number;
  y: number;
  rot: number;
  scale: number;
}

/** A spot on the phone's wall: above the receipt (y from the wall's top) or below it (y from the receipt's bottom). */
export interface PhoneSpot extends Spot {
  zone: 'top' | 'bottom';
}

export interface WallArea {
  /** The receipt: its width (it stands in the middle) and where it runs from top to bottom. */
  receipt: { w: number; top: number; h: number };
  /** The wall's width, px. */
  wallW: number;
  /** The stickers already there. */
  others: readonly { x: number; y: number; scale: number }[];
  /** A sticker's width at scale 1 here (the phone's are smaller); WALL_STICKER_WIDTH when left out. */
  base?: number;
}

/** How much room a sticker takes: the round it covers whatever way it is turned, a little inside its corners. */
export const reach = (scale: number, base = WALL_STICKER_WIDTH) => ((base * scale) / 2) * 0.92;

/** Why a spot is no good, or null when the sticker may go there. */
export function blockedBy(s: Spot, a: WallArea): 'receipt' | 'sticker' | 'edge' | null {
  const r = reach(s.scale, a.base);
  if (s.y - r < EDGE || Math.abs(s.x) + r > a.wallW / 2 - EDGE) return 'edge';
  const half = a.receipt.w / 2 + RECEIPT_MARGIN;
  const dx = Math.max(-half - s.x, 0, s.x - half);
  const dy = Math.max(a.receipt.top - RECEIPT_MARGIN - s.y, 0, s.y - (a.receipt.top + a.receipt.h + RECEIPT_MARGIN));
  if (Math.hypot(dx, dy) < r) return 'receipt';
  for (const o of a.others) if (Math.hypot(o.x - s.x, o.y - s.y) < r + reach(o.scale, a.base) - TOUCH) return 'sticker';
  return null;
}

/** Whether a sticker would lie on one already on the wall (the server's check: it knows no receipt or screen). */
export function overlapsSticker(s: Spot, others: WallArea['others'], base = WALL_STICKER_WIDTH): boolean {
  const r = reach(s.scale, base);
  return others.some((o) => Math.hypot(o.x - s.x, o.y - s.y) < r + reach(o.scale, base) - TOUCH);
}

/**
 * The first free spot for a new sticker: beside the receipt from the top down, right side first,
 * then left; below everything when the sides are full (the wall grows to make room).
 */
export function freeSpot(a: WallArea, scale = 1, rot = -4): Spot {
  const r = reach(scale, a.base);
  const lowest = Math.max(a.receipt.top + a.receipt.h, ...a.others.map((o) => o.y + reach(o.scale, a.base)));
  for (let y = a.receipt.top + r; y <= lowest + r; y += 30) {
    for (const side of [1, -1]) {
      for (let off = a.receipt.w / 2 + RECEIPT_MARGIN + r + 16; off + r <= a.wallW / 2 - EDGE; off += 40) {
        const s = { x: side * off, y, rot, scale };
        if (!blockedBy(s, a)) return s;
      }
    }
  }
  // No room beside it: under the lowest sticker, by the receipt's side.
  return { x: a.receipt.w / 2 + RECEIPT_MARGIN + r + 16, y: lowest + r + 24, rot, scale };
}

/**
 * The first free spot on a phone's wall: the row above the receipt from the left, then below it row
 * by row, as far down as it takes (that wall grows too).
 */
export function freeSpotPhone(a: WallArea, scale = 1, rot = -4): Spot {
  const r = reach(scale, a.base);
  // A little more air at the very top of the screen than the edge rule asks.
  for (let y = EDGE + r + 8; ; y += 12) {
    for (let x = -a.wallW / 2 + EDGE + r; x + r <= a.wallW / 2 - EDGE; x += 12) {
      const s = { x, y, rot, scale };
      if (!blockedBy(s, a)) return s;
    }
  }
}

/** A phone wall's own units, with the receipt this high (in those units): where a spot stands from the wall's top. */
export function phoneAbs(p: PhoneSpot, receiptH: number): Spot {
  return { x: p.x, y: p.zone === 'top' ? p.y : PHONE_TOP + receiptH + p.y, rot: p.rot, scale: p.scale };
}

/** The other way round: a spot from the wall's top as a phone spot, above or below the receipt. */
export function phoneZoned(s: Spot, receiptH: number): PhoneSpot {
  return s.y < PHONE_TOP ? { ...s, zone: 'top' } : { ...s, y: s.y - PHONE_TOP - receiptH, zone: 'bottom' };
}

/** The phone wall for the server's check, which knows no receipt: the two zones far apart. */
export const phoneApart = (p: PhoneSpot): Spot => phoneAbs(p, 100_000);

/**
 * The phone's wall as a WallArea in its own units with the receipt this high, and every sticker's
 * spot there: its own, or (made on a computer before phones had their own) found by itself, in order.
 */
export function phoneLayout(stickers: readonly { phone?: PhoneSpot | null; rot?: number }[], receiptH: number): { area: WallArea; spots: Spot[] } {
  const area: WallArea = { receipt: { w: PHONE_WALL_W - 2 * EDGE, top: PHONE_TOP, h: receiptH }, wallW: PHONE_WALL_W, others: [], base: PHONE_STICKER_WIDTH };
  const spots: Spot[] = [];
  for (const s of stickers) {
    const at = s.phone ? phoneAbs(s.phone, receiptH) : freeSpotPhone({ ...area, others: spots }, 1, s.rot ?? -4);
    spots.push(at);
  }
  return { area: { ...area, others: spots }, spots };
}

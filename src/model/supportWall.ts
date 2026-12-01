/** A wall sticker's width at scale 1, px. Bigger than a profile sticker: the wall is the whole screen. */
export const WALL_STICKER_WIDTH = 150;
/** How far a sticker can be resized by its corner, as on a profile. */
export const WALL_SCALE_MIN = 0.5;
export const WALL_SCALE_MAX = 1.6;
/** Air kept around the receipt: a sticker never goes on it or under it. */
const RECEIPT_MARGIN = 14;
const EDGE = 8;

/**
 * A sticker's real shape: which cells of a MASK_N × MASK_N grid over its square have something drawn
 * in them (hex, 4 cells a digit, row by row from the top left). Two stickers may lie on each other's
 * see-through corners, never on what is drawn. None: the whole square (a paper slip, or not known yet).
 */
export const MASK_N = 24;
export const MASK_HEX = (MASK_N * MASK_N) / 4;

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
  /** Its drawn shape (see MASK_N); none = the whole square. */
  mask?: string | null;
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
  others: readonly Shape[];
  /** A sticker's width at scale 1 here (the phone's are smaller); WALL_STICKER_WIDTH when left out. */
  base?: number;
}

/** A sticker on the wall as far as room goes: where, how turned and big, and its drawn shape. */
export interface Shape {
  x: number;
  y: number;
  scale: number;
  rot?: number;
  mask?: string | null;
}

/** How far a sticker can take room from its middle: the round round its square, whatever way it is turned. */
export const reach = (scale: number, base = WALL_STICKER_WIDTH) => ((base * scale) / 2) * Math.SQRT2;

const maskBit = (mask: string | null | undefined, i: number) => !mask || ((parseInt(mask[i >> 2] ?? '0', 16) >> (3 - (i & 3))) & 1) === 1;

/**
 * A shape read once: the middles (x, y pairs) of its outline cells (drawn ones beside an empty one or
 * the square's edge: two shapes can only meet there first) and the box round them, in sticker sides
 * from its middle (-0.5..0.5).
 */
interface Ink {
  cells: Float32Array;
  box: [number, number, number, number];
  /** 1 where something is drawn, row by row. */
  bits: Uint8Array;
}
const inkCache = new Map<string, Ink>();
function ink(mask?: string | null): Ink {
  const key = mask ?? '';
  const known = inkCache.get(key);
  if (known) return known;
  const out: number[] = [];
  const box: Ink['box'] = [0.5, 0.5, -0.5, -0.5];
  const bits = new Uint8Array(MASK_N * MASK_N);
  for (let i = 0; i < MASK_N * MASK_N; i++) bits[i] = maskBit(mask, i) ? 1 : 0;
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < MASK_N && j < MASK_N && bits[j * MASK_N + i] === 1;
  const cell = 1 / MASK_N;
  for (let i = 0; i < MASK_N * MASK_N; i++) {
    if (!bits[i]) continue;
    const ci = i % MASK_N;
    const cj = Math.floor(i / MASK_N);
    const u = ci * cell - 0.5;
    const v = cj * cell - 0.5;
    if (on(ci - 1, cj) && on(ci + 1, cj) && on(ci, cj - 1) && on(ci, cj + 1)) continue;
    out.push(u + cell / 2, v + cell / 2);
    box[0] = Math.min(box[0], u);
    box[1] = Math.min(box[1], v);
    box[2] = Math.max(box[2], u + cell);
    box[3] = Math.max(box[3], v + cell);
  }
  const made = { cells: new Float32Array(out), box, bits };
  if (inkCache.size > 400) inkCache.clear();
  inkCache.set(key, made);
  return made;
}
/** The outline cells' middles as x, y pairs, in sticker sides from its middle (-0.5..0.5). */
export const maskCells = (mask?: string | null): Float32Array => ink(mask).cells;

/** The wall's box (left, top, right, bottom, px) round what a sticker has drawn, turned as it is. */
function inkBounds(s: Shape, base: number): [number, number, number, number] {
  const side = base * s.scale;
  const [u0, v0, u1, v1] = ink(s.mask).box;
  const a = ((s.rot ?? 0) * Math.PI) / 180;
  const c = Math.cos(a);
  const n = Math.sin(a);
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const [u, v] of [
    [u0, v0],
    [u1, v0],
    [u0, v1],
    [u1, v1],
  ] as const) {
    const x = s.x + (u * c - v * n) * side;
    const y = s.y + (u * n + v * c) * side;
    l = Math.min(l, x);
    t = Math.min(t, y);
    r = Math.max(r, x);
    b = Math.max(b, y);
  }
  return [l, t, r, b];
}

/** Scratch room for a sticker's drawn cells on the wall: every check reuses it. */
const scratch = new Float32Array(MASK_N * MASK_N * 2);

/** Every drawn cell's middle on the wall (x, y pairs, px, in `scratch` up to `n`), and half a cell. */
function drawnPoints(s: Shape, base: number): { n: number; half: number } {
  const side = base * s.scale;
  const cells = ink(s.mask).cells;
  const a = ((s.rot ?? 0) * Math.PI) / 180;
  const c = Math.cos(a) * side;
  const n = Math.sin(a) * side;
  for (let k = 0; k < cells.length; k += 2) {
    const u = cells[k]!;
    const v = cells[k + 1]!;
    scratch[k] = s.x + u * c - v * n;
    scratch[k + 1] = s.y + u * n + v * c;
  }
  return { n: cells.length, half: side / MASK_N / 2 };
}

/** Whether some of a's drawn cells fall on b's drawing. */
function lands(a: Shape, b: Shape, base: number): boolean {
  const k0 = MASK_N / (base * b.scale);
  const r = ((b.rot ?? 0) * Math.PI) / 180;
  const c = Math.cos(r) * k0;
  const n = Math.sin(r) * k0;
  const bits = ink(b.mask).bits;
  const h = MASK_N / 2;
  const { n: count } = drawnPoints(a, base);
  for (let k = 0; k < count; k += 2) {
    const dx = scratch[k]! - b.x;
    const dy = scratch[k + 1]! - b.y;
    const i = Math.floor(dx * c + dy * n + h);
    const j = Math.floor(-dx * n + dy * c + h);
    if (i >= 0 && j >= 0 && i < MASK_N && j < MASK_N && bits[j * MASK_N + i]) return true;
  }
  return false;
}

/** Whether two stickers lie on each other's drawings (their see-through parts may overlap). */
export function shapesOverlap(a: Shape, b: Shape, base = WALL_STICKER_WIDTH): boolean {
  if (Math.hypot(a.x - b.x, a.y - b.y) >= reach(a.scale, base) + reach(b.scale, base)) return false;
  const [al, at, ar, ab] = inkBounds(a, base);
  const [bl, bt, br, bb] = inkBounds(b, base);
  if (al >= br || bl >= ar || at >= bb || bt >= ab) return false;
  return lands(a, b, base) || lands(b, a, base);
}

/** Why a spot is no good, or null when the sticker may go there. Only what is drawn counts, not the square round it. */
export function blockedBy(s: Spot, a: WallArea): 'receipt' | 'sticker' | 'edge' | null {
  const base = a.base ?? WALL_STICKER_WIDTH;
  const rx = a.receipt.w / 2 + RECEIPT_MARGIN;
  const top = a.receipt.top - RECEIPT_MARGIN;
  const bottom = a.receipt.top + a.receipt.h + RECEIPT_MARGIN;
  // The box round what is drawn first: only when it touches the edge or the receipt, cell by cell.
  const [l, t, r, b] = inkBounds(s, base);
  const nearEdge = t < EDGE || l < -a.wallW / 2 + EDGE || r > a.wallW / 2 - EDGE;
  const nearReceipt = l < rx && r > -rx && b > top && t < bottom;
  if (nearEdge || nearReceipt) {
    const { n, half } = drawnPoints(s, base);
    let receipt = false;
    for (let k = 0; k < n; k += 2) {
      const x = scratch[k]!;
      const y = scratch[k + 1]!;
      if (y - half < EDGE || Math.abs(x) + half > a.wallW / 2 - EDGE) return 'edge';
      if (Math.abs(x) - half < rx && y + half > top && y - half < bottom) {
        if (!nearEdge) return 'receipt';
        receipt = true;
      }
    }
    if (receipt) return 'receipt';
  }
  for (const o of a.others) if (shapesOverlap(s, o, base)) return 'sticker';
  return null;
}

/** Whether a sticker would lie on one already on the wall (the server's check: it knows no receipt or screen). */
export function overlapsSticker(s: Shape, others: readonly Shape[], base = WALL_STICKER_WIDTH): boolean {
  return others.some((o) => shapesOverlap(s, o, base));
}

/** A spot found by itself keeps a little air between its drawing and the others' (one put by hand may come right up to them). */
const freeHere = (s: Spot, a: WallArea): boolean => !blockedBy(s, a) && !a.others.some((o) => shapesOverlap({ ...s, scale: s.scale * 1.12 }, o, a.base));

/**
 * The first free spot for a new sticker: beside the receipt from the top down, right side first,
 * then left; below everything when the sides are full (the wall grows to make room).
 */
export function freeSpot(a: WallArea, scale = 1, rot = -4, mask?: string | null): Spot {
  const r = ((a.base ?? WALL_STICKER_WIDTH) * scale) / 2;
  const lowest = Math.max(a.receipt.top + a.receipt.h, ...a.others.map((o) => o.y + ((a.base ?? WALL_STICKER_WIDTH) * o.scale) / 2));
  for (let y = a.receipt.top + r / 2; y <= lowest + r; y += 16) {
    for (const side of [1, -1]) {
      // From right by the receipt outwards: what is drawn may come close to it, the see-through corners may not count.
      for (let off = a.receipt.w / 2 + RECEIPT_MARGIN + r / 3; off <= a.wallW / 2 - EDGE; off += 16) {
        const s = { x: side * off, y, rot, scale, mask };
        if (freeHere(s, a)) return s;
      }
    }
  }
  // No room beside it: under the lowest sticker, by the receipt's side.
  return { x: a.receipt.w / 2 + RECEIPT_MARGIN + r + 16, y: lowest + r + 24, rot, scale, mask };
}

/**
 * The first free spot on a phone's wall: the row above the receipt from the left, then below it row
 * by row, as far down as it takes (that wall grows too).
 */
export function freeSpotPhone(a: WallArea, scale = 1, rot = -4, mask?: string | null): Spot {
  const r = ((a.base ?? WALL_STICKER_WIDTH) * scale) / 2;
  // Small steps: what is drawn may come close to the edges, the receipt and the others.
  for (let y = EDGE; ; y += 4) {
    // The receipt runs across a phone: no use trying beside it.
    if (y > a.receipt.top + r && y < a.receipt.top + a.receipt.h - r) y = a.receipt.top + a.receipt.h - r;
    for (let x = -a.wallW / 2 + EDGE; x <= a.wallW / 2 - EDGE; x += 6) {
      const s = { x, y, rot, scale, mask };
      if (freeHere(s, a)) return s;
    }
  }
}

/** A phone wall's own units, with the receipt this high (in those units): where a spot stands from the wall's top. */
export function phoneAbs(p: PhoneSpot, receiptH: number, mask?: string | null): Spot {
  return { x: p.x, y: p.zone === 'top' ? p.y : PHONE_TOP + receiptH + p.y, rot: p.rot, scale: p.scale, mask };
}

/** The other way round: a spot from the wall's top as a phone spot, above or below the receipt. */
export function phoneZoned(s: Spot, receiptH: number): PhoneSpot {
  return s.y < PHONE_TOP ? { ...s, zone: 'top' } : { ...s, y: s.y - PHONE_TOP - receiptH, zone: 'bottom' };
}

/** The phone wall for the server's check, which knows no receipt: the two zones far apart. */
export const phoneApart = (p: PhoneSpot, mask?: string | null): Spot => phoneAbs(p, 100_000, mask);

/**
 * The phone's wall as a WallArea in its own units with the receipt this high, and every sticker's
 * spot there: its own, or (made on a computer before phones had their own) found by itself, in order.
 */
export function phoneLayout(stickers: readonly { phone?: PhoneSpot | null; rot?: number; mask?: string | null }[], receiptH: number): { area: WallArea; spots: Spot[] } {
  const area: WallArea = { receipt: { w: PHONE_WALL_W - 2 * EDGE, top: PHONE_TOP, h: receiptH }, wallW: PHONE_WALL_W, others: [], base: PHONE_STICKER_WIDTH };
  const spots: Spot[] = [];
  for (const s of stickers) {
    const at = s.phone ? phoneAbs(s.phone, receiptH, s.mask) : freeSpotPhone({ ...area, others: spots }, 1, s.rot ?? -4, s.mask);
    spots.push(at);
  }
  return { area: { ...area, others: spots }, spots };
}

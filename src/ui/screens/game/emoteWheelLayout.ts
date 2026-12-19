/**
 * Where the words of the emote wheel go: each name made to fit inside its own sector (a smaller
 * size, two or three lines, a little nearer the centre or the rim), and the pointed one's name
 * made to fit the centre plate. Pure: the text is measured by the caller (a canvas in the game).
 */

/** The centre plate and the inner edge of the ring (the same for any number of emotes). */
export const PLATE = 80;
export const R0 = 92;

/**
 * The ring for n emotes: up to 7 as the author's sketch (outer radius 215 in a 460 box); 8 to 10
 * make thin wedges, so the ring grows outwards and a word still fits across one.
 */
export type Ring = { size: number; c: number; r1: number };
export function ringOf(n: number): Ring {
  const r1 = 215 + Math.max(0, n - 7) * 22;
  const size = 2 * (r1 + 15);
  return { size, c: size / 2, r1 };
}
/** The gap between two sectors, in radians on each side. */
export const GAP = 0.035;
/** How far the words keep from a sector's edges. */
const PAD = 8;
const KEY = 20;
const KEY_GAP = 6;
/** The pencil stroke under the pointed name: how far below the last line. */
export const UNDERLINE_DROP = 6;
/** The «цикл» plate of a looping emote, under the name (and its stroke): its height, the gap above. */
export const TAG_H = 15;
const TAG_GAP = 4;
export const TAG_SIZE = 10;

/** Width of `text` at `size` px (the label font). */
export type Measure = (text: string, size: number) => number;

export type Label = {
  size: number;
  lines: string[];
  /** The centre of the text, its first baseline, the line step. */
  x: number;
  y: number;
  step: number;
  /** The top of the key box, or null without one (touch). */
  keyTop: number | null;
  /** The widest line, for the stroke under it. */
  width: number;
  /** The «цикл» plate: its top and width (0 = none). */
  tagTop: number;
  tagW: number;
};

/** The middle of sector i of n, from the top, clockwise (key 1 at the top, as on a clock). */
export const mid = (i: number, n: number) => -Math.PI / 2 + (i * Math.PI * 2) / n;

/** Is a point inside the sector at `a` (half-width `half`), PAD from every edge? */
export function insideSector(ring: Ring, x: number, y: number, a: number, half: number): boolean {
  const dx = x - ring.c;
  const dy = y - ring.c;
  const d = Math.hypot(dx, dy);
  if (d < R0 + PAD || d > ring.r1 - PAD) return false;
  if (half >= Math.PI) return true;
  let da = Math.atan2(dy, dx) - a;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  return Math.abs(da) <= half - GAP - PAD / d;
}

/** The ways to split `words` into `k` lines, each a list of lines. */
function splits(words: string[], k: number): string[][] {
  if (k === 1) return [[words.join(' ')]];
  const out: string[][] = [];
  for (let i = 1; i <= words.length - k + 1; i++) for (const rest of splits(words.slice(i), k - 1)) out.push([words.slice(0, i).join(' '), ...rest]);
  return out;
}

/** The split into k lines whose widest line is narrowest, or null when there are too few words. */
function bestSplit(words: string[], k: number, size: number, measure: Measure): string[] | null {
  if (words.length < k) return null;
  let best: string[] | null = null;
  let bestW = Infinity;
  for (const lines of splits(words, k)) {
    // A short word («с», «в», «to») goes down with the next one, never left at the end of a line.
    if (lines.slice(0, -1).some((l) => (l.split(' ').at(-1) ?? '').length <= 2)) continue;
    const w = Math.max(...lines.map((l) => measure(l, size)));
    if (w < bestW) {
      bestW = w;
      best = lines;
    }
  }
  return best;
}

/** The tries in order: big and on one line first, then smaller, two lines, three. */
const TRIES: readonly [number, number][] = [
  [15, 1], [14, 1], [15, 2], [14, 2], [13, 1], [13, 2], [12, 1], [12, 2], [11, 1], [11, 2], [12, 3], [11, 3], [10, 2], [10, 3],
];
/** The middle of the ring first, then nearer the rim or the centre. */
const radii = (ring: Ring) => {
  const m = (R0 + ring.r1) / 2;
  return [m, m - 6, m + 6, m - 12, m + 12, m - 18, m + 18, m - 24, m + 24];
};

function place(ring: Ring, lines: string[], size: number, a: number, r: number, withKey: boolean, measure: Measure, tagW: number): Label {
  const step = Math.round(size * 1.22);
  const textH = size + step * (lines.length - 1);
  const tagRoom = tagW ? UNDERLINE_DROP + 2 + TAG_GAP + TAG_H - size * 0.2 : 0;
  const height = (withKey ? KEY + KEY_GAP : 0) + textH + tagRoom;
  const cx = ring.c + r * Math.cos(a);
  const cy = ring.c + r * Math.sin(a);
  const top = cy - height / 2;
  const keyTop = withKey ? top : null;
  const textTop = top + (withKey ? KEY + KEY_GAP : 0);
  const y = textTop + size * 0.8;
  const tagTop = y + step * (lines.length - 1) + UNDERLINE_DROP + 2 + TAG_GAP;
  return { size, lines, x: cx, y, step, keyTop, width: Math.max(...lines.map((l) => measure(l, size))), tagTop, tagW };
}

/** Do the boxes of the key and every line (and the stroke under the last) stay inside the sector? */
export function labelFits(ring: Ring, l: Label, a: number, half: number): boolean {
  const boxes: [number, number, number, number][] = [];
  if (l.keyTop !== null) boxes.push([l.x - KEY / 2, l.keyTop, KEY, KEY]);
  l.lines.forEach((_, i) => {
    const base = l.y + i * l.step;
    const last = i === l.lines.length - 1;
    boxes.push([l.x - l.width / 2 - 3, base - l.size * 0.8, l.width + 6, l.size + (last ? UNDERLINE_DROP + 2 - l.size * 0.2 : 0)]);
  });
  if (l.tagW) boxes.push([l.x - l.tagW / 2, l.tagTop, l.tagW, TAG_H]);
  return boxes.every(([x, y, w, h]) =>
    [
      [x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y], [x + w / 2, y + h],
    ].every(([px, py]) => insideSector(ring, px!, py!, a, half)),
  );
}

/** The name of sector i of n laid out to fit it (the smallest try if nothing fits). */
export function layoutLabel(name: string, i: number, n: number, withKey: boolean, measure: Measure, tag?: string): Label {
  const tagW = tag ? measure(tag, TAG_SIZE) + 16 : 0;
  const ring = ringOf(n);
  const a = mid(i, n);
  const half = Math.PI / n;
  const words = name.split(/\s+/).filter(Boolean);
  let last: Label | null = null;
  for (const [size, k] of TRIES) {
    const lines = bestSplit(words, k, size, measure);
    if (!lines) continue;
    for (const r of radii(ring)) {
      const l = place(ring, lines, size, a, r, withKey, measure, tagW);
      if (labelFits(ring, l, a, half)) return l;
      last ??= l;
    }
  }
  return last ?? place(ring, [name], 10, a, radii(ring)[0]!, withKey, measure, tagW);
}

export type Title = { size: number; lines: string[]; y: number; step: number };

/** The pointed name in the centre plate (heading font), with room under it for the key hint. */
export function layoutTitle(ring: Ring, name: string, withHint: boolean, measure: Measure): Title {
  const words = name.split(/\s+/).filter(Boolean);
  const room = (lines: number, size: number) => {
    // the plate is round: the more lines, the narrower its top and bottom
    const h = size * 1.1 * lines + (withHint ? 20 : 0);
    return 2 * Math.sqrt(Math.max(0, PLATE * PLATE - (h / 2) ** 2)) - 18;
  };
  for (const [size, k] of [[24, 1], [21, 1], [19, 1], [19, 2], [17, 2], [15, 2], [15, 3], [13, 3]] as const) {
    const lines = bestSplit(words, k, size, measure);
    if (!lines || Math.max(...lines.map((l) => measure(l, size))) > room(k, size)) continue;
    return center(ring, lines, size, withHint);
  }
  return center(ring, bestSplit(words, Math.min(3, words.length), 13, measure) ?? [name], 13, withHint);
}

function center(ring: Ring, lines: string[], size: number, withHint: boolean): Title {
  const step = Math.round(size * 1.1);
  const h = size + step * (lines.length - 1) + (withHint ? 20 : 0);
  return { size, lines, y: ring.c - h / 2 + size * 0.8, step };
}

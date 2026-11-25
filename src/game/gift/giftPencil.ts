import { pencil, pencilFilter, rng, r1, smoothClosed, walkClosed, walkOpen, type Pt } from '../../ui/season/pencil';
import { GIFT_PARTS, PX_PER_UNIT, type GiftPartName } from './giftParts';

/**
 * The gift's parts drawn by code in the season's pencil («Длинный штрих», ui/season/pencil.ts),
 * while the author's own drawings are not there yet. Each picture has the size and the points of
 * its template (giftParts.ts), drawn in rig units (the pencil's width and grain are the same as
 * the snow's at scale 1) and rasterised at `RES` px per unit, so it stays sharp when scaled up.
 *
 * Flat colours only: the pencil line goes first, wide, and the paper of the part lies over it, so
 * only the outer half of the line shows (as on the snow); the far side is one flat tone darker.
 */

export const RES = 4;

export interface Colorway {
  wrap: string;
  wrapDark: string;
  ribbon: string;
  dots: string;
}

/** A darker or lighter tone of a colour (flat: the far side, the dots). */
function tone(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

function colorway(wrap: string, ribbon: string): Colorway {
  return { wrap, wrapDark: tone(wrap, -0.14), ribbon, dots: tone(wrap, 0.4) };
}

/**
 * The three gifts, the author's colours (2026-11-19): box and ribbon. Clicked on the home screen
 * each jumps into the «Серфинг сабспейсов» button.
 */
export const COLORWAYS = {
  // the author's drawings (2026-11-25): gift 2 blue, gift 3 pink with a green ribbon
  gift1: colorway('#c3903f', '#9e42c1'),
  gift2: colorway('#687198', '#1e098c'),
  gift3: colorway('#b47cb9', '#428f49'),
} satisfies Record<string, Colorway>;

export type ColorwayId = keyof typeof COLORWAYS;

/** A wobbly rectangle (the pen wandering a little), corners `[x0,y0]`–`[x1,y1]`. */
function wobblyRect(r: () => number, x0: number, y0: number, x1: number, y1: number, amp: number): Pt[] {
  const c: Pt[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const pts: Pt[] = [];
  for (let i = 0; i < 4; i++) {
    const a = c[i]!;
    const b = c[(i + 1) % 4]!;
    const n = 5;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const j = k === 0 ? 0.35 : 1;
      pts.push([a[0] + (b[0] - a[0]) * t + (r() - 0.5) * amp * j, a[1] + (b[1] - a[1]) * t + (r() - 0.5) * amp * j]);
    }
  }
  return pts;
}

/** A cubic Bézier walked as points. */
function cubic(a: Pt, b: Pt, c: Pt, d: Pt, n = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]]);
  }
  return out;
}

/** A closed polyline as an SVG path (already walked: straight bits). */
const polyPath = (pts: readonly Pt[]) => 'M' + pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join('L') + 'Z';

interface Draw {
  /** Pencil lines (under the paper). */
  lines: string;
  /** Flat paper over them. */
  fill: string;
  /** Over the paper (inner lines, lighter strokes). */
  top: string;
}

function svgOf(name: GiftPartName, seed: number, d: Draw): string {
  const p = GIFT_PARTS[name];
  const w = p.w / PX_PER_UNIT;
  const h = p.h / PX_PER_UNIT;
  return (
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' width='${w * RES}' height='${h * RES}'><defs>${pencilFilter('p', seed, 0.8)}</defs>` +
    `<g filter='url(#p)' fill='none' stroke-linecap='round'>${d.lines}</g>${d.fill}<g filter='url(#p)' fill='none' stroke-linecap='round'>${d.top}</g></svg>`
  );
}

/** A filled shape outlined in pencil (closed line under the fill). */
function shape(r: () => number, pts: Pt[], fill: string, width = 1.6): { lines: string; fill: string } {
  return {
    lines: pencil(r, { line: walkClosed(pts, 1), closed: true, width, taper: 10, ink: true, cold: 0.7 }),
    fill: `<path d='${smoothClosed(pts)}' fill='${fill}'/>`,
  };
}

const u = (name: GiftPartName) => {
  const p = GIFT_PARTS[name];
  return { px: p.pivot[0] / PX_PER_UNIT, py: p.pivot[1] / PX_PER_UNIT, ex: (p.end?.[0] ?? 0) / PX_PER_UNIT, ey: (p.end?.[1] ?? 0) / PX_PER_UNIT };
};

const BOX_W = 58;
const BOX_H = 44;

function body(c: Colorway, seed: number): string {
  const r = rng(seed);
  const { px, py } = u('body');
  const x0 = px - BOX_W / 2;
  const x1 = px + BOX_W / 2;
  const y0 = py - BOX_H;
  const outline = wobblyRect(r, x0, y0, x1, py, 2.2);
  const s = shape(r, outline, c.wrap, 1.8);
  const clipD = smoothClosed(outline);
  let inner = `<rect x='${x1 - 10}' y='${y0 - 3}' width='14' height='${BOX_H + 6}' fill='${c.wrapDark}'/>`;
  // the polka dots: small soft blobs, not circles from a compass
  for (let i = 0; i < 9; i++) {
    const dx = x0 + 7 + r() * (BOX_W - 14);
    const dy = y0 + 5 + r() * (BOX_H - 10);
    if (Math.abs(dx - px) < 8) continue;
    const rr = 1.3 + r() * 1.2;
    const blob: Pt[] = Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2;
      const q = rr * (0.8 + r() * 0.4);
      return [dx + Math.cos(a) * q, dy + Math.sin(a) * q] as Pt;
    });
    inner += `<path d='${smoothClosed(blob)}' fill='${c.dots}'/>`;
  }
  inner += `<rect x='${px - 5}' y='${y0 - 3}' width='10' height='${BOX_H + 6}' fill='${c.ribbon}'/>`;
  const fill = `${s.fill}<defs><clipPath id='b'><path d='${clipD}'/></clipPath></defs><g clip-path='url(#b)'>${inner}</g>`;
  // the ribbon's edges, a lighter pencil
  let top = '';
  for (const x of [px - 5, px + 5]) top += pencil(r, { line: walkOpen([[x + (r() - 0.5), y0 + 1.5], [x + (r() - 0.5) * 1.5, (y0 + py) / 2], [x + (r() - 0.5), py - 1.5]], 1), closed: false, width: 0.8, taper: 8 });
  return svgOf('body', seed, { lines: s.lines, fill, top });
}

function lid(c: Colorway, seed: number): string {
  const r = rng(seed);
  const { px, py } = u('lid');
  const outline = wobblyRect(r, px - (BOX_W + 8) / 2, py - 12, px + (BOX_W + 8) / 2, py, 1.6);
  const s = shape(r, outline, c.wrap, 1.7);
  const fill = `${s.fill}<defs><clipPath id='l'><path d='${smoothClosed(outline)}'/></clipPath></defs><g clip-path='url(#l)'><rect x='${px - 5}' y='${py - 15}' width='10' height='17' fill='${c.ribbon}'/></g>`;
  return svgOf('lid', seed, { lines: s.lines, fill, top: '' });
}

/** The prototype's bow, in its own coordinates (knot at 0,0, side −1 = left). */
function loopPts(side: number): Pt[] {
  const a = cubic([0, 0], [6, -14], [22, -16], [20, -4]);
  const b = cubic([20, -4], [18, 4], [6, 2], [0, 0]);
  return [...a, ...b.slice(1, -1)].map(([x, y]) => [x * side, y] as Pt);
}

function tailPts(side: number): Pt[] {
  const q = (a: Pt, c: Pt, b: Pt, n = 8): Pt[] => Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const v = 1 - t;
    return [v * v * a[0] + 2 * v * t * c[0] + t * t * b[0], v * v * a[1] + 2 * v * t * c[1] + t * t * b[1]] as Pt;
  });
  return [...q([0, 0], [7, 6], [6, 12]), ...q([10, 10], [8, 4], [2, 0]).slice(0, -1)].map(([x, y]) => [x * side, y] as Pt);
}

function bowPart(name: GiftPartName, pts: Pt[], c: Colorway, seed: number): string {
  const r = rng(seed);
  const { px, py } = u(name);
  const at = pts.map(([x, y]) => [x + px, y + py] as Pt);
  return svgOf(name, seed, {
    lines: pencil(r, { line: at, closed: true, width: 1.4, taper: 8, ink: true, cold: 0.7 }),
    fill: `<path d='${polyPath(at)}' fill='${c.ribbon}'/>`,
    top: '',
  });
}

function knot(c: Colorway, seed: number): string {
  const r = rng(seed);
  const { px, py } = u('bow-knot');
  const pts: Pt[] = Array.from({ length: 8 }, (_, k) => {
    const a = (k / 8) * Math.PI * 2;
    return [px + Math.cos(a) * 4.2 * (0.92 + r() * 0.16), py - 1 + Math.sin(a) * 3.6 * (0.92 + r() * 0.16)] as Pt;
  });
  const s = shape(r, pts, c.ribbon, 1.4);
  return svgOf('bow-knot', seed, { lines: s.lines, fill: s.fill, top: '' });
}

const EYE_LIGHT = '#fbfaf8';

function eyes(name: GiftPartName, seed: number): string {
  const r = rng(seed);
  const { px, py } = u(name);
  let lines = '';
  let fill = '';
  let top = '';
  for (const side of [-1, 1]) {
    const cx = px + side * 8;
    const cy = py;
    if (name === 'eyes-open' || name === 'eyes-wide' || name === 'eyes-tired') {
      const rx = name === 'eyes-wide' ? 3.6 : 3;
      const ry = name === 'eyes-wide' ? 3.6 : name === 'eyes-tired' ? 1.6 : 3;
      const oy = name === 'eyes-tired' ? 0.9 : 0;
      const pts: Pt[] = Array.from({ length: 8 }, (_, k) => {
        const a = (k / 8) * Math.PI * 2;
        return [cx + Math.cos(a) * rx * (0.92 + r() * 0.16), cy + oy + Math.sin(a) * ry * (0.92 + r() * 0.16)] as Pt;
      });
      lines += pencil(r, { line: walkClosed(pts, 0.6), closed: true, width: 1, taper: 3, ink: true, cold: 0.6 });
      fill += `<path d='${smoothClosed(pts)}' fill='${EYE_LIGHT}'/>`;
      const pr = name === 'eyes-wide' ? 1.1 : 1.3;
      fill += `<circle cx='${r1(cx + side * 0.3)}' cy='${r1(cy + oy + (name === 'eyes-tired' ? 0.3 : 0.2))}' r='${pr}' fill='#3b3833'/>`;
    } else if (name === 'eyes-blink') {
      top += pencil(r, { line: walkOpen([[cx - 3, cy], [cx, cy + 0.7], [cx + 3, cy]], 0.6), closed: false, width: 1.2, taper: 2, ink: true, cold: 0.5 });
    } else {
      // happy: ^ ^
      top += pencil(r, { line: walkOpen([[cx - 3, cy + 1.6], [cx, cy - 2], [cx + 3, cy + 1.6]], 0.6), closed: false, width: 1.3, taper: 2, ink: true, cold: 0.5 });
    }
  }
  return svgOf(name, seed, { lines, fill, top });
}

function leg(name: GiftPartName, seed: number): string {
  const r = rng(seed);
  const { px, py, ex, ey } = u(name);
  const back = name.startsWith('leg-back');
  const lower = name.endsWith('lower');
  const width = back ? 1.15 : 1.45;
  // a shin ends in a small turned point; a thigh is one long stroke
  const pts: Pt[] = lower
    ? [[px, py], [px + (r() - 0.5) * 1.2, (py + ey) / 2], [ex, ey - 2.5], [ex + 0.7, ey]]
    : [[px, py], [px + (r() - 0.5) * 1.2, (py + ey) / 2], [ex, ey]];
  const line = pencil(r, { line: walkOpen(pts, 0.8), closed: false, width, taper: lower ? 14 : 5, ink: true, cold: 0.6, faint: 0.55 });
  return svgOf(name, seed, { lines: '', fill: '', top: line });
}

function knee(seed: number): string {
  const r = rng(seed);
  const { px, py } = u('knee');
  const pts: Pt[] = Array.from({ length: 6 }, (_, k) => {
    const a = (k / 6) * Math.PI * 2;
    return [px + Math.cos(a) * 1.3 * (0.85 + r() * 0.3), py + Math.sin(a) * 1.3 * (0.85 + r() * 0.3)] as Pt;
  });
  return svgOf('knee', seed, { lines: pencil(r, { line: walkClosed(pts, 0.5), closed: true, width: 1.2, taper: 2, ink: true, cold: 0.5 }), fill: `<path d='${smoothClosed(pts)}' fill='#55524d'/>`, top: '' });
}

function bodyFlat(c: Colorway, seed: number): string {
  const r = rng(seed);
  const { px, py } = u('body-flat');
  const outline = wobblyRect(r, px - 35, py - 6, px + 35, py, 1.4);
  const s = shape(r, outline, c.wrap, 1.6);
  const fill = `${s.fill}<defs><clipPath id='f'><path d='${smoothClosed(outline)}'/></clipPath></defs><g clip-path='url(#f)'><rect x='${px - 5}' y='${py - 8}' width='10' height='10' fill='${c.ribbon}'/></g>`;
  return svgOf('body-flat', seed, { lines: s.lines, fill, top: '' });
}

/** Hand-written digits as pencil strokes (no font gets into an SVG picture). */
const DIGITS: Record<string, Pt[][]> = {
  '2': [[[0, 3], [2, 0.3], [5, 0], [7.4, 2], [7, 5], [3.5, 9], [0, 13.5], [8, 13.3]]],
  '0': [[[4, 0], [0.8, 2.5], [0, 7], [1.2, 12], [4, 13.6], [7, 12], [8, 7], [7.2, 2.5], [4, 0], [3.4, 0.3]]],
  '7': [[[0, 0.4], [8, 0], [5.5, 5], [3.2, 13.6]], [[2.5, 7], [7, 6.6]]],
};

function badge(c: Colorway, seed: number): string {
  const r = rng(seed);
  const { px, py } = u('badge-2027');
  const pts: Pt[] = Array.from({ length: 12 }, (_, k) => {
    const a = (k / 12) * Math.PI * 2;
    return [px + Math.cos(a) * 27 * (0.98 + r() * 0.04), py + Math.sin(a) * 27 * (0.98 + r() * 0.04)] as Pt;
  });
  const s = shape(r, pts, '#fbfaf8', 2);
  let top = '';
  const text = '2027';
  const dw = 10.5;
  const x0 = px - (dw * text.length) / 2 + 1.2;
  [...text].forEach((ch, i) => {
    for (const stroke of DIGITS[ch]!) {
      const at = stroke.map(([x, y]) => [x0 + i * dw + x, py - 7 + y] as Pt);
      top += pencil(r, { line: walkOpen(at, 0.6), closed: false, width: 1.6, taper: 4, ink: true, cold: 0.5, faint: 0.6 }).replace(/stroke='rgb\([^)]*\)'/g, `stroke='${c.wrap}'`);
    }
  });
  return svgOf('badge-2027', seed, { lines: s.lines, fill: s.fill, top });
}

/** The placeholder picture of a part, as an SVG document. */
export function giftPartSvg(name: GiftPartName, colorway: ColorwayId = 'gift1'): string {
  const c = COLORWAYS[colorway];
  const seed = 900 + [...name].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 997;
  switch (name) {
    case 'body':
      return body(c, seed);
    case 'lid':
      return lid(c, seed);
    case 'bow-loop-left':
      return bowPart(name, loopPts(-1), c, seed);
    case 'bow-loop-right':
      return bowPart(name, loopPts(1), c, seed);
    case 'bow-tail-left':
      return bowPart(name, tailPts(-1), c, seed);
    case 'bow-tail-right':
      return bowPart(name, tailPts(1), c, seed);
    case 'bow-knot':
      return knot(c, seed);
    case 'slot':
      return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${GIFT_PARTS.slot.w} ${GIFT_PARTS.slot.h}' width='${GIFT_PARTS.slot.w}' height='${GIFT_PARTS.slot.h}'><rect width='100%' height='100%' fill='#2b2926'/></svg>`;
    case 'eyes-open':
    case 'eyes-blink':
    case 'eyes-wide':
    case 'eyes-happy':
    case 'eyes-tired':
      return eyes(name, seed);
    case 'leg-front-upper':
    case 'leg-front-lower':
    case 'leg-back-upper':
    case 'leg-back-lower':
      return leg(name, seed);
    case 'knee':
      return knee(seed);
    case 'body-flat':
      return bodyFlat(c, seed);
    case 'badge-2027':
      return badge(c, seed);
  }
}

/** The sticker on «Сёрфинг Сабспейсов» for a gift waiting in the subspaces: its size in units (kit: 104×104 px, centre). */
export const STICKER_UNITS = 26;

/**
 * The sticker's placeholder: the gift shut, small and flat, on a white sticker edge (kit
 * `gift/sticker.svg`; the author's `gift/<gift>/sticker.png` or `gift/sticker.png` replaces it).
 */
export function giftStickerSvg(colorway: ColorwayId = 'gift1'): string {
  const c = COLORWAYS[colorway];
  const seed = 1700 + Number(colorway.slice(4)) * 13;
  const r = rng(seed);
  const S = STICKER_UNITS;
  const cx = S / 2;
  // the sticker's white edge: a soft blob round the whole gift
  const edge: Pt[] = Array.from({ length: 10 }, (_, k) => {
    const a = (k / 10) * Math.PI * 2;
    return [cx + Math.cos(a) * 11.6 * (0.95 + r() * 0.08), 14 + Math.sin(a) * 10.6 * (0.95 + r() * 0.08)] as Pt;
  });
  const e = shape(r, edge, '#fbfaf8', 1.1);
  const box = wobblyRect(r, cx - 7.5, 12, cx + 7.5, 21.5, 0.7);
  const b = shape(r, box, c.wrap, 1);
  const lidPts = wobblyRect(r, cx - 8.6, 9, cx + 8.6, 12.6, 0.5);
  const l = shape(r, lidPts, c.wrap, 1);
  const ribbon = `<defs><clipPath id='sb'><path d='${smoothClosed(box)}'/></clipPath><clipPath id='sl'><path d='${smoothClosed(lidPts)}'/></clipPath></defs>` +
    `<g clip-path='url(#sb)'><rect x='${cx + 3.6}' y='11' width='5' height='12' fill='${c.wrapDark}'/><rect x='${cx - 1.4}' y='11' width='2.8' height='12' fill='${c.ribbon}'/></g>` +
    `<g clip-path='url(#sl)'><rect x='${cx - 1.4}' y='8' width='2.8' height='6' fill='${c.ribbon}'/></g>`;
  const loops = [-1, 1].map((side) => loopPts(side).map(([x, y]) => [cx + x * 0.26, 9 + y * 0.26] as Pt));
  let lines = b.lines + l.lines;
  let bow = '';
  for (const pts of loops) {
    lines += pencil(r, { line: pts, closed: true, width: 0.8, taper: 3, ink: true, cold: 0.7 });
    bow += `<path d='${polyPath(pts)}' fill='${c.ribbon}'/>`;
  }
  return (
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${S} ${S}' width='${S * RES}' height='${S * RES}'><defs>${pencilFilter('p', seed, 0.6)}</defs>` +
    `<g filter='url(#p)' fill='none' stroke-linecap='round'>${e.lines}</g>${e.fill}` +
    `<g filter='url(#p)' fill='none' stroke-linecap='round'>${lines}</g>${b.fill}${l.fill}${ribbon}${bow}</svg>`
  );
}

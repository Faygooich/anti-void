import { pencil, pencilFilter, rng, smoothClosed, walkClosed, walkOpen, type Pt } from './pencil';

/**
 * The New Year garland (from 13.12, instead of the paper chain). The author's pick (2026-11-20,
 * variant 3 «Бумажный ореол» of artifacts N9aq8Dpw6CA1AM4wE5xohz): round bulbs on a small socket,
 * a flat fill with an ink pencil outline, each on a cut-out circle of pale paper of its colour, like
 * an appliqué; pink, white and violet. The glow is not in this picture: Garland.tsx lays a halo and a
 * spot of coloured light over the paper while the garland is lit (only in the event), and a dull
 * shade over each glass while it is off. Pure string building, so it runs in tests.
 *
 * Where it hangs: across the top of the home screen in a few sags (only there: the author took it
 * off the menus' windows, 2026-11-25).
 */

export const BULB_COLOURS = [
  { fill: '#f2a9c8', paper: '#fbdbe9', glow: '#ff86bd' },
  { fill: '#fbfaf5', paper: '#fff3d6', glow: '#ffe7a6' },
  { fill: '#b9a1ea', paper: '#e3d8fa', glow: '#9a74ff' },
] as const;

export interface Bulb {
  /** The glass's middle in the box's px (the same box as the window or the screen). */
  x: number;
  y: number;
  /** The glass's radius, px. */
  r: number;
  colour: 0 | 1 | 2;
  /** Its light's colour when it isn't one of the pencil's three (the author's drawn garland). */
  glow?: string;
  /** Where it hangs on the cord (for the author's bulb drawing, hung by its top). */
  hx: number;
  hy: number;
}

/** The author's bulb drawings (kit decor/bulb-<name>.png, 60×100, hung by the top middle). */
export const BULB_NAMES = ['pink', 'white', 'violet'] as const;
/** A bulb from the socket's top to the glass's bottom, in glass sizes (its drawing is 0.6 of that wide). */
export const BULB_TALL = 1.6;

export interface GarlandArt {
  url: string;
  /** Where the picture's top-left lies in the box (it reaches out past the box's edges). */
  left: number;
  top: number;
  width: number;
  height: number;
  /** The picture's own width when the box cuts it (the drawn PC garland on a narrow window). */
  picWidth?: number;
  bulbs: Bulb[];
  /** Glass size, px (the glow is sized from it). */
  glass: number;
}

/** Points along a cord hanging between anchors, each span sagging `sag` px (a soft parabola). */
function sags(r: () => number, anchors: Pt[], sag: number): Pt[] {
  const out: Pt[] = [anchors[0]!];
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1]!;
    const b = anchors[i]!;
    const d = sag * (0.75 + r() * 0.5);
    for (const t of [0.25, 0.5, 0.75]) out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + d * 4 * t * (1 - t)]);
    out.push(b);
  }
  return out;
}

/** The cord's control points across a screen `w` wide. */
function cordOf(r: () => number, w: number, phone: boolean): Pt[] {
  const n = phone ? 3 : w > 1600 ? 5 : 4;
  const anchors: Pt[] = [];
  for (let i = 0; i <= n; i++) anchors.push([-12 + ((w + 24) * i) / n + (i > 0 && i < n ? (r() - 0.5) * 40 : 0), -3]);
  return sags(r, anchors, phone ? 34 : 48);
}

/** A slightly uneven circle (cut by hand). */
function roundish(r: () => number, cx: number, cy: number, rad: number, n: number, jit: number): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + (r() - 0.5) * jit * 2;
    return [cx + Math.cos(a) * rad * k, cy + Math.sin(a) * rad * k] as Pt;
  });
}

/**
 * The garland across a screen `w` wide. The same seed draws the same
 * garland, so it doesn't jump between renders. `drawn`: the colours the author has drawn; the pencil
 * leaves those bulbs out (Garland.tsx hangs the PNG), their paper circles stay.
 */
export function garlandArt(w: number, seed: number, phone = false, drawn: ReadonlySet<number> = new Set()): GarlandArt {
  const r = rng(Math.imul(seed, 2654435761) + 5);
  const g = phone ? 13 : 15;
  const cord = walkOpen(cordOf(r, w, phone), 1.5);
  // A bulb every `every` px along the cord, the colours in turn (pink, white, violet), never at the ends.
  let len = 0;
  const at: number[] = [0];
  for (let i = 1; i < cord.length; i++) at.push((len += Math.hypot(cord[i]![0] - cord[i - 1]![0], cord[i]![1] - cord[i - 1]![1])));
  const every = phone ? 44 : 52;
  const bulbs: Bulb[] = [];
  let lines = pencil(r, { line: cord, closed: false, width: 1.5, taper: 30, ink: true, cold: 0.5 });
  let papers = '';
  let paperLines = '';
  let fills = '';
  let colour = Math.floor(r() * 3);
  let j = 0;
  for (let s = every * 0.6; s < len - every * 0.4; s += every * (0.9 + r() * 0.2)) {
    while (j < at.length - 1 && at[j + 1]! < s) j++;
    const p = cord[j]!;
    const c = (colour++ % 3) as 0 | 1 | 2;
    const rad = g * 0.42;
    const cx = p[0] + (r() - 0.5) * 0.8;
    const cy = p[1] + g * 0.3 + rad;
    bulbs.push({ x: cx, y: cy, r: rad, colour: c, hx: p[0], hy: p[1] });
    // the cut-out paper circle behind it
    const ring = roundish(r, cx, cy, g * 1.05, 11, 0.1);
    papers += `<path d='${smoothClosed(ring)}' fill='${BULB_COLOURS[c].paper}'/>`;
    paperLines += pencil(r, { line: walkClosed(ring, 1.2), closed: true, width: 0.7, taper: 6, faint: 0.2, cold: 1 });
    const socket: Pt[] = [
      [p[0] - g * 0.22, p[1]],
      [p[0] + g * 0.22, p[1]],
      [p[0] + g * 0.2, p[1] + g * 0.3],
      [p[0] - g * 0.2, p[1] + g * 0.3],
    ];
    const glass = roundish(r, cx, cy, rad, 9, 0.05);
    // Drawn either way, so the pencil's randomness (and every bulb after this one) stays the same.
    const outline = pencil(r, { line: walkClosed(socket, 1), closed: true, width: 0.8, taper: 2, ink: true, cold: 0.3 }) + pencil(r, { line: walkClosed(glass, 1), closed: true, width: 1.2, taper: 4, ink: true, cold: 0.3 });
    if (drawn.has(c)) continue;
    fills += `<path d='${smoothClosed(socket)}' fill='#cfd2d9'/><path d='${smoothClosed(glass)}' fill='${BULB_COLOURS[c].fill}'/>`;
    lines += outline;
  }
  // The picture's box: the cord and every paper circle, with a margin for the pencil.
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const grow = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const p of cord) grow(p[0], p[1]);
  for (const b of bulbs) {
    grow(b.x - g * 1.2, b.y - g * 1.2);
    grow(b.x + g * 1.2, b.y + g * 1.2);
  }
  const m = 6;
  const left = Math.floor(x0 - m);
  const top = Math.floor(y0 - m);
  const width = Math.ceil(x1 + m) - left;
  const height = Math.ceil(y1 + m) - top;
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${left} ${top} ${width} ${height}' width='${width}' height='${height}'><defs>${pencilFilter('p', seed, 0.8)}</defs>` +
    `${papers}<g filter='url(#p)' fill='none' stroke-linecap='round'>${paperLines}</g>${fills}<g filter='url(#p)' fill='none' stroke-linecap='round'>${lines}</g></svg>`;
  return { url: `data:image/svg+xml,${encodeURIComponent(svg)}`, left, top, width, height, bulbs, glass: g };
}

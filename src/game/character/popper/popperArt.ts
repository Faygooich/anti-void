/**
 * «Хлопушка» (New Year 2027, the second gift): its pictures, drawn by code in the season's pencil
 * (ui/season/pencil.ts) so they share one hand with the snow, the garland and the gifts. Each one is
 * named like the kit's pieces and replaced by the author's own PNG (src/content/season/decor/<name>.png)
 * when there is one.
 *
 * The popper carries the second gift's colours (pink box, green ribbon); the paper inside it is the
 * garland's pink, white and violet, with gold sparks.
 */
import { pencil, pencilFilter, rng, smoothClosed, svgUrl, walkClosed, walkOpen, type Pt } from '../../../ui/season/pencil';
import { seasonArt } from '../../../ui/season/seasonArt';

/**
 * The confetti's colours: the garland's glow (garlandArt BULB_COLOURS `glow`), vivid enough to read on
 * the paper of a light room; one bit in five the garland's warm white.
 */
export const CONFETTI_COLOURS = ['#ff6fb0', '#8f63ff', '#ff86bd', '#a47bff', '#ff4f9e', '#7a4dff', '#ffe08a', '#ffd166', '#ff9ccb', '#fbfaf5'] as const;
/** Streamers: the garland's pink and violet a shade deeper (a white ribbon is lost on paper). */
export const STREAMER_COLOURS = ['#ff6fb0', '#8f63ff', '#ffd166', '#ff4f9e', '#a47bff'] as const;
/** The colours of one player's shot. */
export interface PopperPalette {
  confetti: readonly string[];
  streamers: readonly string[];
}

/** No @nick (an NPC, the guide, the editor's preview): the garland's own colours. */
export const GARLAND_PALETTE: PopperPalette = { confetti: CONFETTI_COLOURS, streamers: STREAMER_COLOURS };

/** FNV-1a over the nick: the same nick gives the same colours on every screen. */
function nickHash(nick: string): number {
  let h = 0x811c9dc5;
  for (const ch of nick.toLowerCase()) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** An HSL colour (h in degrees) as #rrggbb. */
function hsl(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * Each player's own confetti, from their @nick: a base hue anywhere on the wheel and a way of pairing
 * colours (close neighbours, opposites, three or four round the wheel), each hue in a vivid and a
 * lighter shade, and a bit of white. Yellows and greens are a little darker so they read on paper.
 */
export function popperPalette(nick: string | null | undefined): PopperPalette {
  if (!nick) return GARLAND_PALETTE;
  let x = nickHash(nick);
  const next = () => {
    // xorshift: more numbers from the one hash
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x100000000;
  };
  const base = next() * 360;
  const schemes: number[][] = [
    [0, 28, -28],
    [0, 180, 22],
    [0, 120, 240],
    [0, 150, 210],
    [0, 90, 180, 270],
    [0, 40, 180],
  ];
  const offsets = schemes[Math.floor(next() * schemes.length)]!;
  const hues = offsets.map((o) => base + o + (next() - 0.5) * 14);
  // Lightness by hue: yellow-green is bright already, blue-violet needs light to read.
  const light = (h: number) => {
    const d = ((h % 360) + 360) % 360;
    return d > 45 && d < 170 ? 0.5 : d > 200 && d < 290 ? 0.64 : 0.6;
  };
  const vivid = hues.map((h) => hsl(h, 0.92, light(h)));
  const soft = hues.map((h) => hsl(h + 6, 0.95, light(h) + 0.14));
  const deep = hues.map((h) => hsl(h - 4, 0.88, light(h) - 0.06));
  const white = next() < 0.5 ? '#fbfaf5' : hsl(base, 0.6, 0.93);
  return { confetti: [...vivid, ...vivid, ...soft, ...deep, white], streamers: [...vivid, ...deep] };
}

/** The sparks. */
export const SPARK_COLOUR = '#ffd36b';
/** The popper: the second gift's box and ribbon. */
const POP_PINK = '#aa6f9b';
const POP_PINK_LIGHT = '#c58fb6';
const POP_GREEN = '#47612e';
const FOIL = '#fbfaf5';

/** The popper's picture is this many units; its mouth's centre and its foot, as fractions of it. */
export const POPPER_SIZE = { w: 120, h: 230 } as const;
export const POPPER_MOUTH = { x: 0.5, y: 0.1 } as const;
export const POPPER_FOOT = { x: 0.5, y: 0.93 } as const;

const svg = (w: number, h: number, body: string, seed: number) =>
  `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'><defs>${pencilFilter('p', seed)}</defs>${body}</svg>`;

const line = (r: () => number, pts: Pt[], closed: boolean, width = 2.2) =>
  `<g filter='url(#p)' fill='none' stroke-linecap='round' stroke-linejoin='round'>${pencil(r, { line: closed ? walkClosed(pts) : walkOpen(pts), closed, width, ink: true, taper: 14, faint: 0.55 })}</g>`;

/**
 * The popper, mouth up: a cone in diagonal stripes, a paper cap of foil over its mouth while it is
 * full ('full'), the mouth open with a few torn ends of foil after the bang ('empty').
 */
export function popperSvg(state: 'full' | 'empty'): string {
  const r = rng(state === 'full' ? 2027 : 2028);
  const { w, h } = POPPER_SIZE;
  const top = 32;
  const foot = h * POPPER_FOOT.y;
  const cone: Pt[] = [
    [14, top],
    [w / 2, top - 6],
    [w - 14, top],
    [w / 2 + 16, foot - 8],
    [w / 2 + 10, foot],
    [w / 2 - 10, foot],
    [w / 2 - 16, foot - 8],
  ];
  // Stripes: bands across the cone, cut to it by a clip path.
  let stripes = '';
  for (let i = -3; i < 9; i++) {
    const y = top + i * 26;
    stripes += `<path d='M-10,${y + 40} L${w + 10},${y} L${w + 10},${y + 13} L-10,${y + 53} Z' fill='${i % 2 ? POP_GREEN : POP_PINK_LIGHT}'/>`;
  }
  const coneD = smoothClosed(cone);
  let body = `<clipPath id='c'><path d='${coneD}'/></clipPath><path d='${coneD}' fill='${POP_PINK}'/><g clip-path='url(#c)' opacity='0.85'>${stripes}</g>`;
  // The cord's knot at the foot.
  body += `<ellipse cx='${w / 2}' cy='${foot + 3}' rx='9' ry='5' fill='${POP_GREEN}'/>`;
  if (state === 'full') {
    // Foil cap over the mouth, gathered and frilled.
    const cap: Pt[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI + (i / 12) * Math.PI;
      const rr = i % 2 ? 1 : 0.86;
      cap.push([w / 2 + Math.cos(a) * (w / 2 - 10) * rr, top + 2 + Math.sin(a) * 26 * rr]);
    }
    cap.push([w - 12, top + 8], [12, top + 8]);
    body += `<path d='${smoothClosed(cap)}' fill='${FOIL}'/>`;
    body += line(r, cap, true, 2);
    body += line(r, [[16, top + 10], [w / 2, top + 16], [w - 16, top + 10]], false, 1.6);
  } else {
    // Open mouth: a dark inside, the rim, and torn ends of foil hanging over it.
    const rim: Pt[] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      rim.push([w / 2 + Math.cos(a) * (w / 2 - 14), top + Math.sin(a) * 9]);
    }
    body += `<path d='${smoothClosed(rim)}' fill='#4a3a48'/>`;
    body += line(r, rim, true, 1.8);
    body += `<path d='M22,${top + 2} q-6,14 2,24 q3,-10 6,-22 Z' fill='${FOIL}'/>`;
    body += `<path d='M${w - 30},${top + 4} q10,10 4,22 q-5,-8 -8,-20 Z' fill='${FOIL}'/>`;
    body += line(r, [[22, top + 2], [16, top + 16], [24, top + 26]], false, 1.4);
    body += line(r, [[w - 30, top + 4], [w - 20, top + 14], [w - 26, top + 26]], false, 1.4);
  }
  body += line(r, cone, true, 2.6);
  body += line(r, [[w / 2, foot + 6], [w / 2 + 3, foot + 14]], false, 1.6);
  return svg(w, h, body, state === 'full' ? 11 : 12);
}

export type ConfettiShape = 'square' | 'round' | 'strip' | 'tri';
export const CONFETTI_SHAPES: readonly ConfettiShape[] = ['square', 'round', 'strip', 'tri'];

/**
 * One bit of paper, white with a pencil edge (the game tints it): a little wonky square, a dot, a
 * long strip, a triangle. 64×64 units.
 */
export function confettiSvg(shape: ConfettiShape): string {
  const r = rng(300 + CONFETTI_SHAPES.indexOf(shape));
  const j = () => (r() - 0.5) * 4;
  let pts: Pt[];
  if (shape === 'square') pts = [[10 + j(), 12 + j()], [54 + j(), 10 + j()], [52 + j(), 54 + j()], [12 + j(), 52 + j()]];
  else if (shape === 'strip') pts = [[6 + j(), 22 + j()], [58 + j(), 18 + j()], [58 + j(), 40 + j()], [6 + j(), 44 + j()]];
  else if (shape === 'tri') pts = [[32 + j(), 6 + j()], [58 + j(), 54 + j()], [6 + j(), 54 + j()]];
  else {
    pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      pts.push([32 + Math.cos(a) * (22 + j() * 0.5), 32 + Math.sin(a) * (22 + j() * 0.5)]);
    }
  }
  // Sharp corners for the cut shapes: straight lines between corners walked as an open line.
  const walk: Pt[] = shape === 'round' ? pts : [...pts, pts[0]!];
  const d = shape === 'round' ? smoothClosed(pts) : `M${pts.map((p) => p.join(',')).join(' L')} Z`;
  const body = `<path d='${d}' fill='#ffffff'/><g filter='url(#p)' fill='none' stroke-linecap='round'>${pencil(r, { line: shape === 'round' ? walkClosed(walk) : straightWalk(walk), closed: true, width: 2.6, ink: true, taper: 6, faint: 0.6 })}</g>`;
  return svg(64, 64, body, 40 + CONFETTI_SHAPES.indexOf(shape));
}

function straightWalk(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

/** The streamer's paper along its length: white with pencil edges, 256×24, tiled along the ribbon. */
export function streamerSvg(): string {
  const r = rng(77);
  const w = 256;
  const body =
    `<rect x='0' y='4' width='${w}' height='16' fill='#ffffff'/>` +
    `<g filter='url(#p)' fill='none'>${pencil(r, { line: walkOpen([[-8, 5], [w / 2, 4], [w + 8, 5]]), closed: false, width: 1.8, ink: true, taper: 1, faint: 0.6 })}${pencil(r, { line: walkOpen([[-8, 19], [w / 2, 20], [w + 8, 19]]), closed: false, width: 1.8, ink: true, taper: 1, faint: 0.6 })}</g>`;
  return svg(w, 24, body, 77);
}

/** A spark: a four-pointed star in gold with a pale heart, 64×64. */
export function sparkSvg(): string {
  const r = rng(91);
  const pts: Pt[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? 7 : 28;
    pts.push([32 + Math.cos(a) * rr, 32 + Math.sin(a) * rr]);
  }
  const d = `M${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' L')} Z`;
  const body =
    `<circle cx='32' cy='32' r='16' fill='${SPARK_COLOUR}' opacity='0.35'/>` +
    `<path d='${d}' fill='${SPARK_COLOUR}'/><circle cx='32' cy='32' r='5' fill='#fffbe8'/>` +
    `<g filter='url(#p)' fill='none'>${pencil(r, { line: straightWalk([...pts, pts[0]!]), closed: true, width: 2, ink: true, taper: 4, faint: 0.6, cold: 0.1 })}</g>`;
  return svg(64, 64, body, 91);
}

/** The bang: a jagged pencil star, pale inside, the first frames of the shot. 128×128. */
export function burstSvg(): string {
  const r = rng(13);
  const pts: Pt[] = [];
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = i % 2 ? 26 + r() * 8 : 52 + r() * 10;
    pts.push([64 + Math.cos(a) * rr, 64 + Math.sin(a) * rr]);
  }
  const d = `M${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' L')} Z`;
  const body =
    `<path d='${d}' fill='#fff6d8'/><circle cx='64' cy='64' r='18' fill='#ffffff'/>` +
    `<g filter='url(#p)' fill='none'>${pencil(r, { line: straightWalk([...pts, pts[0]!]), closed: true, width: 2.4, ink: true, taper: 8, faint: 0.5 })}</g>`;
  return svg(128, 128, body, 13);
}

/** A puff of smoke from the mouth: a loose pencil curl, 64×64. */
export function puffSvg(): string {
  const r = rng(55);
  const pts: Pt[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const rr = 20 + (i % 2 ? 6 : 0) + r() * 3;
    pts.push([32 + Math.cos(a) * rr, 32 + Math.sin(a) * rr]);
  }
  const body = `<path d='${smoothClosed(pts)}' fill='#f1efea' opacity='0.85'/><g filter='url(#p)' fill='none'>${pencil(r, { line: walkClosed(pts), closed: true, width: 1.6, taper: 20, faint: 0.25 })}</g>`;
  return svg(64, 64, body, 55);
}

/** Where each picture comes from: the author's PNG when there is one, else the pencil. */
export function popperArtUrl(name: 'popper' | 'popper-empty' | 'confetti-square' | 'confetti-round' | 'confetti-strip' | 'confetti-tri' | 'streamer' | 'spark' | 'popper-burst' | 'popper-puff'): string {
  const own = seasonArt(`decor/${name}`);
  if (own) return own;
  switch (name) {
    case 'popper':
      return svgUrl(popperSvg('full'));
    case 'popper-empty':
      return svgUrl(popperSvg('empty'));
    case 'streamer':
      return svgUrl(streamerSvg());
    case 'spark':
      return svgUrl(sparkSvg());
    case 'popper-burst':
      return svgUrl(burstSvg());
    case 'popper-puff':
      return svgUrl(puffSvg());
    default:
      return svgUrl(confettiSvg(name.slice('confetti-'.length) as ConfettiShape));
  }
}

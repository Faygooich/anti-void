/**
 * The New Year's pencil: everything the season draws by itself (snow on plates, frost, the paper
 * things, the gift) goes through here, so it all has one hand. The author chose it on the snow
 * (artifacts/new-year-2027/snow-caps, round 5 «Длинный штрих» with blue undertones):
 *
 * - the line's pressure (width and opacity) follows a slow, uneven hand along it, not a tremble;
 * - the pencil leaves and meets the paper over a long taper, lifting once in a closed shape;
 * - the graphite drifts between grey and a cold blue;
 * - at the pixel scale its edge trembles and its tone is grainy (an SVG filter, `pencilFilter`).
 *
 * Pure string building (no DOM), so it also runs in tests.
 */

export type Pt = [number, number];

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const r1 = (n: number) => Math.round(n * 10) / 10;
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** The graphite's grey and its cold undertone. */
const LINE_GREY = [143, 141, 137] as const;
const LINE_BLUE = [128, 146, 166] as const;
/** Ink, for the things the template draws in ink (a dark pencil, not black). */
const LINE_INK = [70, 67, 63] as const;
/** The blue undertones inside snow (flat, two tones). */
export const SHADE = '#dde7f1';
export const SHADE_DEEP = '#cfdcea';
/** Snow's paper. */
export const SNOW = '#ffffff';

/** A closed smooth shape through control points (quadratics through the midpoints), as SVG. */
export function smoothClosed(pts: readonly Pt[]): string {
  const n = pts.length;
  const m = mid(pts[n - 1]!, pts[0]!);
  let d = `M${r1(m[0])},${r1(m[1])}`;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const q = mid(p, pts[(i + 1) % n]!);
    d += ` Q${r1(p[0])},${r1(p[1])} ${r1(q[0])},${r1(q[1])}`;
  }
  return d + ' Z';
}

/** The same closed shape walked as a polyline, a point every ~`step` px. */
export function walkClosed(pts: readonly Pt[], step = 2): Pt[] {
  const n = pts.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = mid(pts[(i + n - 1) % n]!, pts[i]!);
    const c = pts[i]!;
    const b = mid(c, pts[(i + 1) % n]!);
    quad(a, c, b, step, out);
  }
  out.push(out[0]!);
  return out;
}

/** An open smooth line through points (the ends exact), walked as a polyline. */
export function walkOpen(pts: readonly Pt[], step = 2): Pt[] {
  if (pts.length < 3) return straight(pts[0]!, pts[pts.length - 1]!, step);
  const out: Pt[] = [];
  let a = pts[0]!;
  for (let i = 1; i < pts.length - 1; i++) {
    const c = pts[i]!;
    const b = i === pts.length - 2 ? pts[i + 1]! : mid(c, pts[i + 1]!);
    quad(a, c, b, step, out);
    a = b;
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

function straight(a: Pt, b: Pt, step: number): Pt[] {
  const k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
  const out: Pt[] = [];
  for (let j = 0; j <= k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  return out;
}

function quad(a: Pt, c: Pt, b: Pt, step: number, out: Pt[]): void {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(b[0] - c[0], b[1] - c[1]);
  const k = Math.max(1, Math.round(len / step));
  for (let j = 0; j < k; j++) {
    const t = j / k;
    const u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
}

export interface PencilOpts {
  /** The walked line (walkClosed / walkOpen). */
  line: Pt[];
  /** A loop (it lifts once somewhere along it) or a line with two ends (it tapers in and out). */
  closed: boolean;
  /** Base width, px (the pressure takes it from 0.35× to 2×). */
  width?: number;
  /** How far the taper reaches, px. */
  taper?: number;
  /** 0 = grey graphite, 1 = as cold as it gets; it drifts along the line up to this. */
  cold?: number;
  /** A darker lead (for what the template draws in ink). */
  ink?: boolean;
  /** Lowest opacity of the line. */
  faint?: number;
}

function colourAt(t: number, ink: boolean): string {
  const from = ink ? LINE_INK : LINE_GREY;
  const c = from.map((g, i) => Math.round(g + (LINE_BLUE[i]! - g) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/**
 * One pencil line as SVG paths (to be drawn inside a group with `pencilFilter`). Neighbouring bits
 * of the same pressure and tone go into one path, so the picture stays small enough to carry in a style.
 */
export function pencil(r: () => number, o: PencilOpts): string {
  const line = o.line;
  const at: number[] = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  const len = at[at.length - 1]!;
  if (!len) return '';
  const base = o.width ?? 1;
  const taper = o.taper ?? 26;
  const coldMax = o.cold ?? 0.85;
  const faint = o.faint ?? 0.35;
  const ink = !!o.ink;
  // A loop lifts once; an open line starts and ends off the paper.
  const gapAt = o.closed ? r() * len : -1;
  const gapLen = o.closed ? 2 + r() * 4 : 0;
  const toEdge = (s: number) => {
    if (!o.closed) return Math.min(s, len - s);
    const a = Math.abs(s - gapAt);
    const b = Math.abs(s - (gapAt + gapLen));
    return Math.min(a, b, len - a, len - b);
  };
  const f1 = (0.8 + r() * 0.8) / 40;
  const f2 = (1.5 + r() * 1.5) / 40;
  const fc = (0.4 + r() * 0.5) / 40;
  const p1 = r() * 6.28;
  const p2 = r() * 6.28;
  const pc = r() * 6.28;
  let walk = r();
  let out = '';
  let run = '';
  let runKey = '';
  const flush = () => {
    if (run) out += `<path d='${run}' ${runKey}/>`;
    run = '';
    runKey = '';
  };
  for (let i = 1; i < line.length; i++) {
    const s = (at[i - 1]! + at[i]!) / 2;
    walk = Math.min(1, Math.max(0, walk + (r() - 0.5) * 0.18));
    if (o.closed && s >= gapAt && s <= gapAt + gapLen) {
      flush();
      continue;
    }
    const wave = 0.5 + 0.3 * Math.sin(s * f1 * 6.28 + p1) + 0.2 * Math.sin(s * f2 * 6.28 + p2);
    const tp = Math.min(1, toEdge(s) / taper);
    const press = Math.min(1, Math.max(0, wave * 0.7 + walk * 0.3)) * (0.35 + 0.65 * tp);
    const width = base * (0.35 + 1.65 * press);
    const alpha = faint + (1 - faint) * Math.min(1, press * 0.6 + tp * 0.4);
    const cold = (0.5 + 0.5 * Math.sin(s * fc * 6.28 + pc)) * coldMax;
    const p = line[i - 1]!;
    const q = line[i]!;
    const key = `stroke='${colourAt(Math.round(cold * 6) / 6, ink)}' stroke-width='${(Math.round(width * 4) / 4).toFixed(2)}' stroke-opacity='${(Math.round(alpha * 10) / 10).toFixed(1)}'`;
    if (key !== runKey) {
      flush();
      runKey = key;
      run = `M${r1(p[0])},${r1(p[1])}`;
    }
    run += `L${r1(q[0])},${r1(q[1])}`;
  }
  flush();
  return out;
}

/**
 * The graphite at the pixel scale: the edge of the line trembles (noise displacement) and its tone
 * is grainy (noise cut into its alpha). `id` is local to the picture it goes in.
 */
export function pencilFilter(id: string, seed: number, strength = 1): string {
  const n = Math.abs(seed) % 997;
  return (
    `<filter id='${id}' x='-10%' y='-60%' width='120%' height='220%' color-interpolation-filters='sRGB'>` +
    `<feTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='2' seed='${n}' result='n'/>` +
    `<feDisplacementMap in='SourceGraphic' in2='n' scale='${r1(1.8 * strength)}' xChannelSelector='R' yChannelSelector='G' result='d'/>` +
    `<feTurbulence type='fractalNoise' baseFrequency='1.2' numOctaves='1' seed='${n + 7}' result='g'/>` +
    `<feColorMatrix in='g' type='matrix' values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.1 1.55' result='ga'/>` +
    `<feComposite in='d' in2='ga' operator='in'/></filter>`
  );
}

/** An SVG image's data URL for CSS (`url(...)`) or an <img>. */
export function svgUrl(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

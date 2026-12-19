import { decorStore } from '../../app/season';
import { atLeast, type Season } from '../../model/season';
import { pencil, pencilFilter, rng, r1, SHADE, SHADE_DEEP, smoothClosed, walkClosed, type Pt } from './pencil';

/**
 * Snow lying on the plates of the interface (surfaces.ts draws it): see capSvg. Drawn as one more
 * layer of the plate's line (its ::after, stretched up over the snow, sketch.css), so the snow lies
 * over the plate's paper and edge and no new element goes into the page. Each plate's snow is a
 * pure function of its size and seed.
 *
 * The author's progression (2026-11-20): from 7.12 only the home screen's main buttons, from 15.12
 * every plate (the room's HUD too), the names over Матии only in the event; the controls that are
 * not plates (a switch's knob, a key slot) and fields to type in never get one.
 */

/** Plates that never wear snow: parts of a control, things that move under the pointer, fields. */
const NEVER = [
  '.toggle .track',
  '.toggle .knob',
  '.segmented-thumb',
  '.key-slot',
  '.bplate-stretch-grip',
  '.joy-base',
  '.touch-btn',
  '.collider-shape',
  '.draw-zoom',
  '.drop-overlay-card',
  // the full-screen drawing editor's canvas: snow lying on it gets in the way of drawing
  '.draw-full-stage',
  '.draw-full-stage *',
  '.subs-search',
  '.rec-pill',
  '.reconnect-pill',
  '.toast',
  // the look pickers' tiles: a grid of small choices under snow reads as noise
  '.pf-palette',
  '.pf-panel-style',
  // a player's own panels (a profile, a look's window): their design, not the interface's
  '.pf-panel',
  '.lt-panel',
  // the season's own test clock (local build only)
  '.season-dev',
  '.season-dev *',
].join(',');

/** The names over Матии in a room (only in the event, with the snow in the subspaces). */
const NAME_LABEL = '.label';

/** The home screen's main buttons, the first to wear snow (7.12). */
const HOME_MAIN = ['.home > .matia-chip', '.home .stack > .btn', '.home .gift-target > .btn', '.whats-new-btn', '.home-corners *'].join(',');

export type CapSize = 'small' | 'big';

/** Whether this plate wears snow in this season: null = no; 'small' under 40 px tall, else 'big'. */
export function capFor(el: HTMLElement, w: number, h: number, season: Season): CapSize | null {
  if (!atLeast(season, 'firstSnow') || w < 40 || h < 18) return null;
  if (el.matches(NEVER)) return null;
  if (el.matches(NAME_LABEL)) return season.event ? 'small' : null;
  if (!atLeast(season, 'tree') && !el.matches(HOME_MAIN)) return null;
  return h < 40 ? 'small' : 'big';
}

/** A soft lump on the edge: a low round hill, its top a little off-centre. */
function lump(r: () => number, cx: number, w: number, h: number): Pt[] {
  const lean = (r() - 0.5) * 0.35;
  const pts: Pt[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = Math.PI + (i / (n - 1)) * Math.PI;
    const x = cx + Math.cos(a) * w * 0.5 + Math.sin(Math.PI * (i / (n - 1))) * lean * w * 0.25;
    pts.push([x, Math.min(1, Math.sin(a) * h)]);
  }
  pts.push([cx + w * 0.5, 2], [cx - w * 0.5, 2]);
  return pts;
}

interface Stretch {
  shape: Pt[];
  /** The scallops' lowest points (for the blue undertone under them). */
  hangs: Pt[];
}

/** How the snow lies on a plate of some width: a window gets long heaps, a button shorter ones. */
interface Spread {
  /** Length of one unbroken stretch of the cornice, px. */
  stretch: [number, number];
  /** Chance of a bare gap after a stretch, and its length. */
  gapChance: number;
  gap: [number, number];
  /** A lump every this many px, and its width. */
  lumpEvery: number;
  lumpW: [number, number];
}

/** The cornice: a few long stretches along the edge hanging onto the face in wide, uneven scallops. */
function cornice(r: () => number, x0: number, x1: number, thick: number, hang: number, spread: Spread): Stretch[] {
  const out: Stretch[] = [];
  let x = x0;
  while (x < x1 - 10) {
    let len = Math.min(x1 - x, spread.stretch[0] + r() * (spread.stretch[1] - spread.stretch[0]));
    // never a sliver left over at the end: the last stretch takes the rest
    if (x1 - (x + len) < spread.stretch[0] * 0.5) len = x1 - x;
    const a = x;
    const b = x + len;
    const top: Pt[] = [];
    const nTop = Math.max(2, Math.round(len / (18 + r() * 12)));
    for (let k = 0; k <= nTop; k++) {
      const t = k / nTop;
      top.push([a + len * t, -thick * Math.pow(Math.sin(Math.PI * t), 0.5) * (0.6 + r() * 0.4)]);
    }
    const bottom: Pt[] = [];
    const hangs: Pt[] = [];
    let bx = b;
    while (bx > a + 2) {
      const sw = Math.min(bx - a, 12 + r() * 16);
      const low: Pt = [bx - sw * 0.5, hang * (0.45 + r() * 0.7)];
      bottom.push(low, [bx - sw, hang * 0.15]);
      hangs.push(low);
      bx -= sw;
    }
    out.push({ shape: [[a, 0.5], ...top, [b, 0.5], ...bottom], hangs });
    x = b + (r() < spread.gapChance ? spread.gap[0] + r() * (spread.gap[1] - spread.gap[0]) : 0);
  }
  return out;
}

/**
 * The plate's snow (artifacts/new-year-2027/snow-caps, round 5, the author's pick «Длинный штрих»
 * with blue undertones): a cornice of wide uneven scallops hanging over the edge, soft lumps grown
 * out of it, now and then a small one huddled against a big one, all one mass outlined in pencil.
 * Returns the picture for a box `w` × (`cap` + `h`), the plate's top edge `cap` px from its top.
 */
export function capSvg(w: number, h: number, radius: number, size: CapSize, seed: number): { svg: string; cap: number } {
  const r = rng(Math.imul(seed, 2654435761) + 17);
  const small = size === 'small';
  const rad = Math.min(radius, h / 2, w / 2);
  // Only over the straight part of the edge, with a little bare space before each rounded corner:
  // snow begun on the curve hung in the air over it.
  const x0 = rad + 2 + r() * 6;
  const x1 = w - rad - 2 - r() * 6;
  if (x1 - x0 < 16) return { svg: `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}'/>`, cap: 0 };
  // A wide plate (a window) gets long unbroken heaps and bigger lumps; a button, shorter ones.
  const wide = x1 - x0 > 420;
  const spread: Spread = wide
    ? { stretch: [180, 420], gapChance: 0.12, gap: [6, 18], lumpEvery: 150, lumpW: [34, 70] }
    : { stretch: [60, 170], gapChance: 0.15, gap: [10, 40], lumpEvery: small ? 110 : 120, lumpW: small ? [16, 28] : [24, 44] };
  const stretches = cornice(r, x0, x1, small ? 3 : wide ? 5 : 4, small ? 3.5 : wide ? 6.5 : 5.5, spread);
  const lumps: Pt[][] = [];
  const count = Math.max(1, Math.round(((x1 - x0) / spread.lumpEvery) * (0.75 + r() * 0.5)));
  for (let i = 0; i < count; i++) {
    const x = x0 + 12 + (x1 - x0 - 24) * ((i + 0.15 + r() * 0.7) / count);
    const lw = spread.lumpW[0] + r() * (spread.lumpW[1] - spread.lumpW[0]);
    lumps.push(lump(r, x, lw, lw * (0.26 + r() * 0.14)));
    // Now and then a small one huddles against the big one's side.
    if (r() < 0.45) {
      const sw = lw * (0.38 + r() * 0.17);
      const sx = x + (r() < 0.5 ? -1 : 1) * (lw * 0.5 + sw * 0.15);
      if (sx - sw / 2 > x0 && sx + sw / 2 < x1) lumps.push(lump(r, sx, sw, sw * (0.32 + r() * 0.12)));
    }
  }
  const shapes: Pt[][] = [...stretches.map((s) => s.shape), ...lumps];
  // How far the snow reaches above the edge, with room for the pencil's width and tremble.
  let top = 0;
  for (const s of shapes) for (const p of s) top = Math.min(top, p[1]);
  const cap = Math.ceil(-top + 3);

  // The pencil first, wide, then the snow's paper over it: only the outside half of the line shows,
  // so the lumps grow out of the cornice as one mass.
  let lines = '';
  for (const s of shapes) lines += pencil(r, { line: walkClosed(s, 2), closed: true, width: 2 });
  const paths = shapes.map(smoothClosed);
  const body = paths.map((d) => `<path d='${d}' fill='#fff'/>`).join('');
  // Blue undertones: under each hanging scallop, and a crescent at each lump's foot.
  let shade = '';
  for (const s of stretches) {
    for (const c of s.hangs) shade += `<ellipse cx='${r1(c[0])}' cy='${r1(c[1] - 0.8)}' rx='${r1(4 + r() * 4)}' ry='${r1(Math.max(1, c[1] * 0.45))}' fill='${SHADE}'/>`;
  }
  for (const l of lumps) {
    let lx = Infinity;
    let rx = -Infinity;
    let ly = 0;
    for (const p of l) {
      lx = Math.min(lx, p[0]);
      rx = Math.max(rx, p[0]);
      ly = Math.min(ly, p[1]);
    }
    shade += `<ellipse cx='${r1((lx + rx) / 2 + (r() - 0.5) * 3)}' cy='1' rx='${r1((rx - lx) * 0.42)}' ry='${r1(-ly * 0.38)}' fill='${r() < 0.5 ? SHADE : SHADE_DEEP}'/>`;
  }
  const clip = `<clipPath id='s'>${paths.map((d) => `<path d='${d}'/>`).join('')}</clipPath>`;
  const filter = pencilFilter('p', seed);
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 ${-cap} ${w} ${h + cap}' preserveAspectRatio='none'><defs>${filter}${clip}</defs>` +
    `<g filter='url(#p)' fill='none' stroke-linecap='round'>${lines}</g>${body}<g clip-path='url(#s)'>${shade}</g></svg>`;
  return { svg, cap };
}

/** The season now (surfaces.ts asks it as it paints). */
export function currentSeason(): Season {
  return decorStore.get();
}

/** Calls back when the snow on the plates may change (a new stage). */
export function onCapSeason(cb: () => void): () => void {
  let last = decorStore.get().stage;
  return decorStore.subscribe(() => {
    const now = decorStore.get().stage;
    if (now === last) return;
    last = now;
    cb();
  });
}

import { pencil, pencilFilter, rng, r1, SHADE, SNOW, smoothClosed, svgUrl, walkOpen, type Pt } from './pencil';

/**
 * Snow lying on the letters of «Анти-пустота» (from 29.12): only on the tops that face up and are
 * flat enough to hold it (serifs, the flat tops of letters), thickest in the middle of each top,
 * thinning to nothing at its ends, its foot exactly on the letter: it lies on the letters and covers
 * none of them. The pencil draws only its upper line. Drawn by the season's pencil.
 *
 * `tops[x]` is the y of the first inked pixel from above in column x (NaN = none), in px of the
 * picture; the snow is drawn for that same box.
 */
/** The letter's top at column x, or the nearest inked column's (just past a letter's edge). */
function topAt(tops: readonly number[], x: number): number {
  const i = Math.round(x);
  for (let d = 0; d < 8; d++) {
    const a = tops[i - d];
    if (a !== undefined && Number.isFinite(a)) return a;
    const b = tops[i + d];
    if (b !== undefined && Number.isFinite(b)) return b;
  }
  return 0;
}

/**
 * `amount` 0..1: how much snow has settled (4.12 a thin first layer, 29.12 the full heaps); a thinner
 * layer is lower and leaves more of the tops bare.
 */
export function titleSnowSvg(tops: readonly number[], height: number, fontPx: number, seed: number, dark = false, amount = 1): string | null {
  const r = rng(seed);
  const w = tops.length;
  // Runs of columns whose top is flat enough to hold snow.
  const runs: [number, number][] = [];
  let start = -1;
  const flat = (x: number) => {
    const a = tops[x]!;
    const b = tops[x + 1];
    return Number.isFinite(a) && b !== undefined && Number.isFinite(b) && Math.abs(b - a) <= 1.2;
  };
  for (let x = 0; x < w - 1; x++) {
    if (flat(x)) {
      if (start < 0) start = x;
    } else if (start >= 0) {
      runs.push([start, x]);
      start = -1;
    }
  }
  if (start >= 0) runs.push([start, w - 1]);
  const minRun = Math.max(4, fontPx * 0.12);
  const thick = Math.max(2, fontPx * 0.11 * (0.45 + 0.55 * amount));
  const shapes: Pt[][] = [];
  /** Each heap's upper line only: the pencil goes over the snow, never along the letter. */
  const hills: Pt[][] = [];
  /** Where each heap meets its letter (lined only on the event's light letters). */
  const feet: Pt[][] = [];
  for (const [a, b] of runs) {
    if (b - a < minRun) continue;
    // Not every flat top gets snow: some stay bare, the way snow sticks.
    if (r() < 0.12 + (1 - amount) * 0.15) continue;
    const len = b - a;
    const peak = thick * (0.7 + r() * 0.5) * Math.min(1, len / (fontPx * 0.35));
    const top: Pt[] = [];
    const n = Math.max(3, Math.round(len / Math.max(5, fontPx * 0.12)));
    const lean = (r() - 0.5) * 0.3;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = a + len * t;
      const ground = topAt(tops, x);
      const env = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t + lean * Math.sin(Math.PI * t)))), 0.6);
      top.push([x, ground - peak * env * (0.75 + r() * 0.25)]);
    }
    // The foot lies exactly on the letter's top (nothing of the letter is covered), back from right to left.
    const foot: Pt[] = [];
    for (let k = n; k >= 0; k--) {
      const x = a + (len * k) / n;
      foot.push([x, topAt(tops, x) + 0.3]);
    }
    shapes.push([...top, ...foot]);
    hills.push(top);
    feet.push(foot);
  }
  if (!shapes.length) return null;
  let lines = '';
  // On the event's dark page the letters are light: the snow's line goes dark so it doesn't melt into them.
  for (const t of hills) lines += pencil(r, { line: walkOpen(t, 1.5), closed: false, width: Math.max(1, fontPx / 34) * (dark ? 1.25 : 1), taper: Math.max(4, fontPx * 0.15), ink: dark, cold: dark ? 0.35 : 0.85 });
  // On light letters the snow's foot needs a line too, or snow and letter are one white shape:
  // a thin dark line along where the snow meets the letter (on the boundary, covering nothing).
  if (dark) for (const f of feet) lines += pencil(r, { line: walkOpen(f, 1.5), closed: false, width: Math.max(0.8, fontPx / 46), taper: Math.max(3, fontPx * 0.1), ink: true, cold: 0.35, faint: 0.5 });
  const paths = shapes.map(smoothClosed);
  let shade = '';
  for (const s of shapes) {
    const xs = s.map((p) => p[0]);
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    const ground = Math.max(...s.map((p) => p[1]));
    shade += `<ellipse cx='${r1((lo + hi) / 2 + (r() - 0.5) * 2)}' cy='${r1(ground)}' rx='${r1((hi - lo) * 0.4)}' ry='${r1(thick * 0.45)}' fill='${SHADE}'/>`;
  }
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${height}' width='${w}' height='${height}'><defs>${pencilFilter('p', seed, 0.8)}` +
    `<clipPath id='s'>${paths.map((d) => `<path d='${d}'/>`).join('')}</clipPath></defs>` +
    `<g filter='url(#p)' fill='none' stroke-linecap='round'>${lines}</g>${paths.map((d) => `<path d='${d}' fill='${SNOW}'/>`).join('')}` +
    `<g clip-path='url(#s)'>${shade}</g></svg>`;
  return svgUrl(svg);
}

/**
 * Where the letters' tops are: the text drawn on a canvas in the title's own font and size, its
 * columns scanned from above. The canvas's top is the text's line box top (as a DOM Range of the
 * text measures it), so the snow lands exactly on the letters on the page.
 */
export function letterTops(text: string, font: string, width: number, height: number): { tops: number[]; ascent: number } | null {
  const c = document.createElement('canvas');
  c.width = Math.ceil(width);
  c.height = Math.ceil(height);
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.font = font;
  const m = g.measureText(text);
  const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#000';
  g.fillText(text, 0, ascent);
  const data = g.getImageData(0, 0, c.width, c.height).data;
  const tops: number[] = [];
  for (let x = 0; x < c.width; x++) {
    let y = 0;
    while (y < c.height && data[(y * c.width + x) * 4 + 3]! < 128) y++;
    tops.push(y < c.height ? y : Number.NaN);
  }
  return { tops, ascent };
}

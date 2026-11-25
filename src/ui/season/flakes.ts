import { pencil, pencilFilter, rng, r1, SHADE, SNOW, smoothClosed, svgUrl, walkClosed, walkOpen, type Pt } from './pencil';
import { seasonArt } from './seasonArt';

/**
 * The season's snowflakes, drawn by the pencil: soft round lumps of snow with a blue underside, and
 * small cut flakes (six arms with a twig or two). Each is a little picture the snowfall stamps onto
 * its canvas. `decor/snowflake-1..6.png` drawn by the author replace them one by one.
 */

export interface FlakeArt {
  url: string;
  /** Size the picture is drawn for, px. */
  size: number;
  /** A cut flake (turns as it falls) or a lump (doesn't). */
  cut: boolean;
}

/** A soft lump of snow, `d` px across. */
function lumpFlake(seed: number, d: number): string {
  const r = rng(seed);
  const c = d / 2;
  const pts: Pt[] = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = (d * 0.36) * (0.86 + r() * 0.2);
    pts.push([c + Math.cos(a) * k, c + Math.sin(a) * k * 0.92]);
  }
  const shape = smoothClosed(pts);
  const line = pencil(r, { line: walkClosed(pts, 1.2), closed: true, width: 0.9, taper: 6 });
  return (
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${d} ${d}' width='${d}' height='${d}'><defs>${pencilFilter('p', seed, 0.5)}<clipPath id='c'><path d='${shape}'/></clipPath></defs>` +
    `<g filter='url(#p)' fill='none' stroke-linecap='round'>${line}</g><path d='${shape}' fill='${SNOW}'/>` +
    `<ellipse clip-path='url(#c)' cx='${r1(c)}' cy='${r1(c + d * 0.3)}' rx='${r1(d * 0.32)}' ry='${r1(d * 0.16)}' fill='${SHADE}'/></svg>`
  );
}

/** A small cut flake: six arms from the middle, each with a twig, `d` px across. */
function cutFlake(seed: number, d: number): string {
  const r = rng(seed);
  const c = d / 2;
  const arm = d * 0.42;
  let lines = '';
  const turn = r() * Math.PI;
  for (let i = 0; i < 6; i++) {
    const a = turn + (i / 6) * Math.PI * 2;
    const tip: Pt = [c + Math.cos(a) * arm * (0.85 + r() * 0.15), c + Math.sin(a) * arm * (0.85 + r() * 0.15)];
    lines += pencil(r, { line: walkOpen([[c, c], tip], 0.8), closed: false, width: 0.8, taper: 2.5, cold: 1 });
    // one twig each way, two thirds out
    const k = 0.55 + r() * 0.15;
    const at: Pt = [c + (tip[0] - c) * k, c + (tip[1] - c) * k];
    for (const side of [-1, 1]) {
      const b = a + side * 0.75;
      const tw: Pt = [at[0] + Math.cos(b) * arm * 0.3, at[1] + Math.sin(b) * arm * 0.3];
      lines += pencil(r, { line: walkOpen([at, tw], 0.8), closed: false, width: 0.65, taper: 1.5, cold: 1 });
    }
  }
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${d} ${d}' width='${d}' height='${d}'><defs>${pencilFilter('p', seed, 0.35)}</defs><g filter='url(#p)' fill='none' stroke-linecap='round'>${lines}</g></svg>`;
}

let cache: FlakeArt[] | null = null;

/** The six flakes the snowfall uses (4 lumps of two sizes, 2 cut flakes). */
export function flakeArts(): FlakeArt[] {
  if (cache) return cache;
  const own = (i: number) => seasonArt(`decor/snowflake-${i}`);
  const made: FlakeArt[] = [
    { url: svgUrl(lumpFlake(11, 10)), size: 10, cut: false },
    { url: svgUrl(lumpFlake(12, 8)), size: 8, cut: false },
    { url: svgUrl(lumpFlake(13, 7)), size: 7, cut: false },
    { url: svgUrl(lumpFlake(14, 12)), size: 12, cut: false },
    { url: svgUrl(cutFlake(15, 16)), size: 16, cut: true },
    { url: svgUrl(cutFlake(16, 20)), size: 20, cut: true },
  ];
  cache = made.map((m, i) => {
    const url = own(i + 1);
    return url ? { url, size: m.size, cut: m.cut } : m;
  });
  return cache;
}

/** The first snowflake of the season (it lands on the title): a bigger cut flake. */
export function firstFlakeArt(): string {
  return seasonArt('decor/snowflake-first') ?? svgUrl(cutFlake(21, 22));
}

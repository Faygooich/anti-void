import { pencil, pencilFilter, rng, r1, SHADE, SNOW, smoothClosed, svgUrl, walkClosed, type Pt } from './pencil';
import { seasonArt } from './seasonArt';

/**
 * Frost in the screen's corners: the author's pick «Комья по рамке» (artifacts/new-year-2027/
 * frost-corners). Snow lumps stuck along both edges out of the corner, like the snow on the buttons:
 * a big one in the corner, then lumps along the frame, now and then a small one beside a big one,
 * smaller and sparser further out; one mass outlined by the season's pencil, blue under each lump.
 * One picture per corner, drawn once. `decor/frost-<corner>.png` drawn by the author replaces it.
 */

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

function blob(r: () => number, cx: number, cy: number, rx: number, ry: number): Pt[] {
  const pts: Pt[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.9 + r() * 0.18;
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return pts;
}

/** A frost picture for a corner, `w` × `h` px, the corner at its own corner; `amount` 0..1 = how far along the frame. */
export function frostArt(corner: Corner, w: number, h: number, amount: number, seed: number): string {
  const own = seasonArt(`decor/frost-${corner}`);
  if (own) return own;
  const r = rng(seed);
  // Sizes were chosen on a 300 × 230 corner; a bigger corner gets bigger lumps.
  const k = Math.min(w, h) / 230;
  const shapes: Pt[][] = [blob(r, -4 * k, -4 * k, 26 * k, 24 * k)];
  for (const along of ['top', 'left'] as const) {
    let d = 22 * k;
    const max = (along === 'top' ? w : h) * (0.35 + amount * 0.5);
    while (d < max) {
      const near = 1 - d / max;
      const s = (6 + r() * 10) * (0.4 + near) * k;
      const put = (dd: number, ss: number) => shapes.push(along === 'top' ? blob(r, dd, -2 * k, ss * 1.2, ss) : blob(r, -2 * k, dd, ss, ss * 1.2));
      put(d, s);
      if (r() < 0.45) put(d + s * 1.1, s * 0.5);
      d += s * 2.2 + (r() * 16 + (1 - near) * 20) * k;
    }
  }
  // The pencil wide underneath, the snow over it: one mass outlined on the outside only.
  let lines = '';
  for (const s of shapes) lines += pencil(r, { line: walkClosed(s, 2), closed: true, width: 1.9, taper: 26, cold: 1 });
  const paths = shapes.map(smoothClosed);
  let shade = '';
  for (const s of shapes) {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of s) {
      x0 = Math.min(x0, p[0]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
    shade += `<ellipse cx='${r1(x1 - 3 * k)}' cy='${r1(y1 - 3 * k)}' rx='${r1((x1 - x0) * 0.3)}' ry='${r1(3 * k)}' fill='${SHADE}'/>`;
  }
  const sx = corner.includes('r') ? -1 : 1;
  const sy = corner.includes('b') ? -1 : 1;
  const place = `translate(${sx > 0 ? 0 : w},${sy > 0 ? 0 : h}) scale(${sx},${sy})`;
  return svgUrl(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' width='${w}' height='${h}'><defs>${pencilFilter('p', seed, 0.9)}<clipPath id='c'>${paths.map((d) => `<path d='${d}'/>`).join('')}</clipPath></defs>` +
      `<g transform='${place}'><g filter='url(#p)' fill='none' stroke-linecap='round'>${lines}</g>${paths.map((d) => `<path d='${d}' fill='${SNOW}'/>`).join('')}` +
      `<g clip-path='url(#c)'>${shade}</g></g></svg>`,
  );
}

/*
 * Ten kinds of frost for the screen's corners, drawn by the game's own pencil (src/ui/season/pencil.ts,
 * bundled into the page with esbuild), cartoon-like, in the spirit of the drawn snow. Each draws the
 * top-left corner of a `w` × `h` box; the page mirrors it into the other corners.
 */
import { pencil, pencilFilter, rng, r1, SHADE, SHADE_DEEP, SNOW, smoothClosed, walkClosed, walkOpen, type Pt } from '../../../src/ui/season/pencil';

type Draw = (w: number, h: number, seed: number) => string;

const wrap = (w: number, h: number, seed: number, body: string, defs = '') =>
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' width='${w}' height='${h}'><defs>${pencilFilter('p', seed, 0.9)}${defs}</defs>${body}</svg>`;
const pen = (inner: string) => `<g filter='url(#p)' fill='none' stroke-linecap='round'>${inner}</g>`;

/** A lump on a line from a to b's normal side (for heaps along an edge). */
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

/** Fills over wide pencil lines: one mass outlined on the outside only. */
function mass(r: () => number, shapes: Pt[][], width = 1.6, fill = SNOW): string {
  let lines = '';
  for (const s of shapes) lines += pencil(r, { line: walkClosed(s, 2), closed: true, width: width * 1.2, taper: 26, cold: 1 });
  return pen(lines) + shapes.map((s) => `<path d='${smoothClosed(s)}' fill='${fill}'/>`).join('');
}

function shadeIn(shapes: Pt[][], inner: string, id = 'c'): { defs: string; body: string } {
  return { defs: `<clipPath id='${id}'>${shapes.map((s) => `<path d='${smoothClosed(s)}'/>`).join('')}</clipPath>`, body: `<g clip-path='url(#${id})'>${inner}</g>` };
}

/** The scalloped crust out of the corner (the one shown first in the game). */
function crust(r: () => number, R: number, wide: number): Pt[] {
  const edge: Pt[] = [];
  const n = Math.max(8, Math.round(R / 13));
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2);
    const reach = R * (0.75 + 0.55 * Math.pow(Math.abs(Math.cos(2 * a)), 1.5)) * (0.86 + r() * 0.22);
    edge.push([Math.cos(a) * reach * wide, Math.sin(a) * reach]);
  }
  const out: Pt[] = [[-6, -6]];
  for (let i = 0; i < edge.length; i++) {
    const p = edge[i]!;
    out.push(p);
    const q = edge[i + 1];
    if (!q) continue;
    const m: Pt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const len = Math.hypot(m[0], m[1]) || 1;
    const bulge = Math.hypot(q[0] - p[0], q[1] - p[1]) * (0.22 + r() * 0.2);
    out.push([m[0] + (m[0] / len) * bulge, m[1] + (m[1] / len) * bulge]);
  }
  out[1] = [out[1]![0], -6];
  out[out.length - 1] = [-6, out[out.length - 1]![1]];
  return out;
}

function curl(r: () => number, cx: number, cy: number, size: number, width = 1.1): string {
  const pts: Pt[] = [];
  const turns = 1.3 + r() * 0.6;
  const dir = r() < 0.5 ? 1 : -1;
  const start = r() * 6.28;
  for (let k = 0; k <= 16; k++) {
    const t = k / 16;
    const ang = start + dir * t * turns * Math.PI * 2;
    const rr = size * (1 - t * 0.8);
    pts.push([cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr]);
  }
  return pencil(r, { line: walkOpen(pts, 1.5), closed: false, width, taper: size * 1.5, cold: 1, faint: 0.25 });
}

function sparkle(r: () => number, x: number, y: number, s: number): string {
  return pencil(r, { line: walkOpen([[x - s, y], [x + s, y]], 1), closed: false, width: 1, taper: s * 0.8, cold: 1 }) + pencil(r, { line: walkOpen([[x, y - s * 1.3], [x, y + s * 1.3]], 1), closed: false, width: 1, taper: s, cold: 1 });
}

/** A blue band just inside a crust's scalloped edge (the edge drawn again, pulled in, wide and soft). */
function edgeShade(r: () => number, outline: Pt[]): string {
  const inner = outline.map((p) => {
    const len = Math.hypot(p[0], p[1]) || 1;
    const k = Math.max(0, 1 - (7 + r() * 3) / len);
    return [p[0] * k, p[1] * k] as Pt;
  });
  return `<path d='${smoothClosed(inner)}' fill='none' stroke='${SHADE}' stroke-width='9' stroke-linejoin='round'/>` + `<path d='${smoothClosed(inner.map((p) => [p[0] * 0.97, p[1] * 0.97] as Pt))}' fill='none' stroke='${SHADE_DEEP}' stroke-width='2.5' opacity='0.6'/>`;
}

/** Icicles hanging from a band along the top. */
function icicleBand(r: () => number, len: number, thick: number): { shapes: Pt[][]; shade: string } {
  const top: Pt[] = [[-6, -6], [len, -6]];
  const bottom: Pt[] = [];
  let x = len;
  const icicles: Pt[][] = [];
  while (x > 0) {
    const sw = 14 + r() * 22;
    const depth = thick * (0.7 + r() * 0.6) * (1 - (len - x) / len * 0) * Math.max(0.3, 1 - x / len);
    bottom.push([x - sw * 0.5, thick + depth * 0.4], [x - sw, thick * 0.8]);
    if (r() < 0.6) {
      const ix = x - sw * (0.3 + r() * 0.4);
      const il = 10 + r() * 26 * Math.max(0.3, 1 - x / len);
      const iw = 3 + r() * 3;
      icicles.push([[ix - iw, thick * 0.9], [ix - iw * 0.4, thick + il * 0.6], [ix, thick + il], [ix + iw * 0.4, thick + il * 0.6], [ix + iw, thick * 0.9]]);
    }
    x -= sw;
  }
  const band: Pt[] = [...top, [len + 6, thick * 0.4], ...bottom, [-6, thick]];
  return { shapes: [band, ...icicles], shade: '' };
}

export const VARIANTS: { id: string; name: string; text: string; draw: Draw }[] = [
  {
    id: 'crust',
    name: 'Корка с завитками',
    text: 'Тот, что в игре сейчас: белая корка с фестончатым краем, голубая тень вдоль края, внутри ледяные завитки.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const R = Math.min(w, h) * 0.62;
      const o = crust(r, R, (w / h) ** 0.25);
      let c = '';
      for (let i = 0; i < 4; i++) {
        const a = (0.15 + r() * 0.7) * (Math.PI / 2);
        const d = R * (0.25 + r() * 0.35);
        c += curl(r, Math.cos(a) * d, Math.sin(a) * d, R * (0.08 + r() * 0.06));
      }
      const sh = shadeIn([o], edgeShade(r, o));
      return wrap(w, h, seed, mass(r, [o]) + sh.body + pen(c), sh.defs);
    },
  },
  {
    id: 'icicles',
    name: 'Сосульки',
    text: 'Вдоль верхнего края снежная полоса, с неё свисают сосульки, длинные у угла и короче дальше. Немного снега спускается по левому краю.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const { shapes } = icicleBand(r, w * 0.85, 12);
      const side: Pt[] = [[-6, -6], [16, 0], [12 + r() * 6, h * 0.25], [10, h * 0.5], [4, h * 0.7], [-6, h * 0.75]];
      const all = [...shapes, side];
      let sh = '';
      for (const s of shapes.slice(1)) {
        const tip = s[2]!;
        sh += `<ellipse cx='${r1(tip[0] + 1)}' cy='${r1((tip[1] + 12) / 2)}' rx='2' ry='${r1((tip[1] - 12) / 2)}' fill='${SHADE}'/>`;
      }
      const cl = shadeIn(all, sh + `<rect x='-6' y='9' width='${w}' height='5' fill='${SHADE}'/>`);
      return wrap(w, h, seed, mass(r, all) + cl.body, cl.defs);
    },
  },
  {
    id: 'heap',
    name: 'Сугробик в углу',
    text: 'В угол намело пушистую кучу из нескольких круглых комьев, большой рядом с маленьким, с голубыми тенями снизу. Как снег на кнопках, только крупнее.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const S = Math.min(w, h);
      const shapes: Pt[][] = [blob(r, -10, -10, S * 0.52, S * 0.48)];
      const n = 5;
      for (let i = 0; i < n; i++) {
        const a = (i / (n - 1)) * (Math.PI / 2);
        const d = S * (0.42 + r() * 0.08);
        const s = S * (0.13 + r() * 0.08) * (i % 2 ? 0.65 : 1);
        shapes.push(blob(r, Math.cos(a) * d * 1.2, Math.sin(a) * d, s * 1.2, s));
      }
      let sh = '';
      for (const s of shapes) {
        const ys = s.map((p) => p[1]);
        const xs = s.map((p) => p[0]);
        sh += `<ellipse cx='${r1((Math.min(...xs) + Math.max(...xs)) / 2)}' cy='${r1(Math.max(...ys) - 3)}' rx='${r1((Math.max(...xs) - Math.min(...xs)) * 0.35)}' ry='4' fill='${r() < 0.5 ? SHADE : SHADE_DEEP}'/>`;
      }
      const cl = shadeIn(shapes, sh);
      return wrap(w, h, seed, mass(r, shapes) + cl.body, cl.defs);
    },
  },
  {
    id: 'curls',
    name: 'Морозные завитки',
    text: 'Без заливки: только толстые мультяшные завитки и точки холодным карандашом, как узор Деда Мороза на стекле.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const S = Math.min(w, h);
      let c = '';
      for (let i = 0; i < 7; i++) {
        const a = (0.05 + r() * 0.9) * (Math.PI / 2);
        const d = S * (0.08 + r() * 0.5);
        c += curl(r, Math.cos(a) * d * 1.2, Math.sin(a) * d, S * (0.06 + r() * 0.08) * (1 - d / S * 0.6), 1.6);
      }
      for (let i = 0; i < 10; i++) {
        const a = r() * (Math.PI / 2);
        const d = S * (0.1 + r() * 0.55);
        const x = Math.cos(a) * d * 1.2;
        const y = Math.sin(a) * d;
        c += pencil(r, { line: walkOpen([[x, y], [x + 0.6, y + 0.4]], 0.3), closed: false, width: 2.4, taper: 0.1, cold: 1 });
      }
      return wrap(w, h, seed, pen(c));
    },
  },
  {
    id: 'sparkle',
    name: 'Корка с искрами',
    text: 'Корка поменьше, без завитков, зато вокруг и на ней несколько искорок-крестиков. Нарядно, ближе к празднику.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const R = Math.min(w, h) * 0.45;
      const o = crust(r, R, 1);
      let s = '';
      for (let i = 0; i < 6; i++) {
        const a = r() * (Math.PI / 2);
        const d = R * (0.3 + r() * 1.1);
        s += sparkle(r, Math.cos(a) * d, Math.sin(a) * d, 3 + r() * 4);
      }
      const sh = shadeIn([o], edgeShade(r, o));
      return wrap(w, h, seed, mass(r, [o]) + sh.body + pen(s), sh.defs);
    },
  },
  {
    id: 'arc',
    name: 'Наледь дугой',
    text: 'Как заиндевевший угол окна: белая полоса по дуге вдоль рамки, внутренний край волнистый, под ним голубая кайма. Середина угла чистая.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const L = Math.min(w, h) * 0.85;
      const band = 18;
      const outer: Pt[] = [[-6, -6], [L * 1.2, -6], [L * 1.2, band * 0.4]];
      const n = 14;
      const inner: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        // along the top, round the corner, down the side
        const x = t < 0.5 ? L * 1.2 * (1 - t * 2) + band * t * 2 : band + Math.sin((t - 0.5) * 6) * 3;
        const y = t < 0.5 ? band + Math.sin(t * 20) * 4 + r() * 4 : band + (t - 0.5) * 2 * L;
        inner.push([x + (r() - 0.5) * 4, y]);
      }
      const shape: Pt[] = [...outer, ...inner, [band * 0.4, L], [-6, L]];
      let sh = '';
      for (const p of inner) sh += `<ellipse cx='${r1(p[0])}' cy='${r1(p[1] - 3)}' rx='8' ry='4' fill='${SHADE}'/>`;
      const cl = shadeIn([shape], sh);
      return wrap(w, h, seed, mass(r, [shape]) + cl.body, cl.defs);
    },
  },
  {
    id: 'lumps',
    name: 'Комья по рамке',
    text: 'Вдоль обоих краёв от угла налипли комья, как снег на кнопках: большой рядом с маленьким, у угла крупнее, дальше мельче и реже.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const shapes: Pt[][] = [blob(r, -4, -4, 26, 24)];
      for (const along of ['top', 'left'] as const) {
        let d = 22;
        const max = (along === 'top' ? w : h) * 0.7;
        while (d < max) {
          const k = 1 - d / max;
          const s = (6 + r() * 10) * (0.4 + k);
          const pair = r() < 0.45;
          const put = (dd: number, ss: number) => shapes.push(along === 'top' ? blob(r, dd, -2, ss * 1.2, ss) : blob(r, -2, dd, ss, ss * 1.2));
          put(d, s);
          if (pair) put(d + s * 1.1, s * 0.5);
          d += s * 2.2 + r() * 16 + (1 - k) * 20;
        }
      }
      let sh = '';
      for (const s of shapes) {
        const xs = s.map((p) => p[0]);
        const ys = s.map((p) => p[1]);
        sh += `<ellipse cx='${r1(Math.max(...xs) - 3)}' cy='${r1(Math.max(...ys) - 3)}' rx='${r1((Math.max(...xs) - Math.min(...xs)) * 0.3)}' ry='3' fill='${SHADE}'/>`;
      }
      const cl = shadeIn(shapes, sh);
      return wrap(w, h, seed, mass(r, shapes) + cl.body, cl.defs);
    },
  },
  {
    id: 'cotton',
    name: 'Вата',
    text: 'Пушистая, как вата между рамами: край из множества мелких округлых бугорков, внутри чуть голубого. Мягче корки.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const R = Math.min(w, h) * 0.5;
      const pts: Pt[] = [[-6, -6]];
      const n = 26;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * (Math.PI / 2);
        const reach = R * (0.8 + 0.35 * Math.abs(Math.cos(2 * a))) * (i % 2 ? 1.08 + r() * 0.06 : 0.94 + r() * 0.05);
        pts.push([Math.cos(a) * reach * 1.15, Math.sin(a) * reach]);
      }
      pts[1] = [pts[1]![0], -6];
      pts[pts.length - 1] = [-6, pts[pts.length - 1]![1]];
      const cl = shadeIn([pts], `<path d='${smoothClosed(pts.map((p) => [p[0] * 0.8, p[1] * 0.8] as Pt))}' fill='none' stroke='${SHADE}' stroke-width='10'/>`);
      return wrap(w, h, seed, mass(r, [pts], 1.3) + cl.body, cl.defs);
    },
  },
  {
    id: 'ice',
    name: 'Лёд',
    text: 'Не снег, а лёд: корка бледно-голубая, по ней белые блики-штрихи, контур холодным карандашом. Прозрачнее и холоднее остальных.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const R = Math.min(w, h) * 0.55;
      const o = crust(r, R, 1.1);
      let hl = '';
      for (let i = 0; i < 5; i++) {
        const a = (0.15 + r() * 0.7) * (Math.PI / 2);
        const d = R * (0.3 + r() * 0.4);
        const x = Math.cos(a) * d;
        const y = Math.sin(a) * d;
        hl += `<path d='M${r1(x)},${r1(y)} l${r1(10 + r() * 14)},${r1(-6 - r() * 6)}' stroke='#fff' stroke-width='${r1(2 + r() * 2)}' stroke-linecap='round'/>`;
      }
      const cl = shadeIn([o], hl);
      return wrap(w, h, seed, mass(r, [o], 1.6, '#e6eef6') + cl.body, cl.defs);
    },
  },
  {
    id: 'ferns',
    name: 'Пухлые папоротники',
    text: 'Морозный папоротник, но мультяшный: из угла растут толстые округлые листики, белые с обводкой и голубой серединкой.',
    draw: (w, h, seed) => {
      const r = rng(seed);
      const S = Math.min(w, h);
      const leaves: Pt[][] = [];
      let veins = '';
      for (let b = 0; b < 4; b++) {
        const ang = (0.12 + (b / 3) * 0.76) * (Math.PI / 2) + (r() - 0.5) * 0.1;
        const len = S * (0.45 + r() * 0.25);
        const stem: Pt[] = [];
        for (let k = 0; k <= 6; k++) {
          const t = k / 6;
          stem.push([Math.cos(ang + t * 0.25) * len * t, Math.sin(ang + t * 0.25) * len * t]);
        }
        veins += pencil(r, { line: walkOpen(stem, 2), closed: false, width: 1.2, taper: 20, cold: 1 });
        for (let k = 1; k < 6; k++) {
          const p = stem[k]!;
          const size = S * 0.07 * (1 - k / 7) + 4;
          for (const side of [-1, 1]) {
            const la = ang + side * 0.9;
            const cx = p[0] + Math.cos(la) * size;
            const cy = p[1] + Math.sin(la) * size;
            const lf: Pt[] = [];
            for (let i = 0; i < 8; i++) {
              const a = (i / 8) * Math.PI * 2;
              const ex = Math.cos(a) * size * 1.1;
              const ey = Math.sin(a) * size * 0.55;
              lf.push([cx + ex * Math.cos(la) - ey * Math.sin(la), cy + ex * Math.sin(la) + ey * Math.cos(la)]);
            }
            leaves.push(lf);
          }
        }
      }
      const cl = shadeIn(leaves, leaves.map((l) => {
        const c = l.reduce((a, p) => [a[0] + p[0] / l.length, a[1] + p[1] / l.length] as Pt, [0, 0] as Pt);
        return `<circle cx='${r1(c[0])}' cy='${r1(c[1])}' r='3' fill='${SHADE}'/>`;
      }).join(''));
      return wrap(w, h, seed, mass(r, leaves, 1.1) + cl.body + pen(veins), cl.defs);
    },
  },
];

(window as unknown as { FROST: typeof VARIANTS }).FROST = VARIANTS;

/*
 * Round 4 (from round 3): the author's pick, «Комья на карнизе», without the grain, softer and less machine-made.
 * What read as machine-made: small jitter everywhere at one scale, many tiny scallops and bumps of
 * one size, line breaks spread evenly. A hand varies big things and leaves few details: here a
 * plate gets two to four soft lumps grown out of a cornice of a few wide, uneven scallops, one
 * line round the outside, and its randomness is in the sizes and places, not in a tremble.
 */
(function () {
  const SNOW = '#ffffff';
  const f = (n) => Math.round(n * 10) / 10;

  function closed(pts) {
    const n = pts.length;
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const m = mid(pts[n - 1], pts[0]);
    let d = `M${f(m[0])},${f(m[1])}`;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const q = mid(p, pts[(i + 1) % n]);
      d += ` Q${f(p[0])},${f(p[1])} ${f(q[0])},${f(q[1])}`;
    }
    return d + ' Z';
  }

  /** A soft lump: a low round hill on the edge, its top a little off-centre, no dents. */
  function lump(r, cx, w, h) {
    const lean = (r() - 0.5) * 0.35;
    const pts = [];
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1)) * Math.PI;
      const x = cx + Math.cos(a) * w * 0.5 + Math.sin(Math.PI * (i / (n - 1))) * lean * w * 0.25;
      pts.push([x, Math.min(1, Math.sin(a) * h)]);
    }
    pts.push([cx + w * 0.5, 2], [cx - w * 0.5, 2]);
    return closed(pts);
  }

  /**
   * The cornice: snow along the edge in a few long stretches, hanging onto the face in a few wide
   * scallops of different widths and depths; now and then a bare gap.
   */
  function cornice(r, x0, x1, thick, hang, o) {
    const out = [];
    let x = x0;
    while (x < x1 - 10) {
      const len = Math.min(x1 - x, o.stretch[0] + r() * (o.stretch[1] - o.stretch[0]));
      const a = x;
      const b = x + len;
      const top = [];
      const nTop = Math.max(2, Math.round(len / (o.bump[0] + r() * (o.bump[1] - o.bump[0]))));
      for (let k = 0; k <= nTop; k++) {
        const t = k / nTop;
        const env = Math.pow(Math.sin(Math.PI * t), 0.5);
        top.push([a + len * t, -thick * env * (0.6 + r() * 0.4)]);
      }
      const bottom = [];
      let bx = b;
      while (bx > a + 2) {
        const sw = Math.min(bx - a, o.scallop[0] + r() * (o.scallop[1] - o.scallop[0]));
        bottom.push([bx - sw * 0.5, hang * (0.45 + r() * 0.7)]);
        bottom.push([bx - sw, hang * 0.15]);
        bx -= sw;
      }
      out.push(closed([[a, 0.5], ...top, [b, 0.5], ...bottom]));
      x = b + (r() < o.gaps ? 10 + r() * 30 : 0);
    }
    return out;
  }

  /** Where the lumps go: a few, unevenly. */
  function lumpSpots(r, x0, x1, count) {
    const out = [];
    const span = x1 - x0;
    for (let i = 0; i < count; i++) out.push(x0 + span * ((i + 0.15 + r() * 0.7) / count));
    return out;
  }

  let filterN = 0;
  /**
   * One mass: the line round the outside only (drawn wide under, the fills over it). With a pencil,
   * the line is not a vector edge: its outline trembles at the pixel scale (displacement by noise),
   * its tone is grainy (noise cut into its alpha), a second, lighter pass runs beside it in places,
   * and the pen lifts once or twice per piece.
   */
  function mass(shapes, o, r) {
    const id = `pencil${++filterN}`;
    const seed = Math.floor(r() * 1000);
    const p = o.pencil;
    const defs = p
      ? `<defs><filter id="${id}" x="-5%" y="-60%" width="110%" height="220%" color-interpolation-filters="sRGB">` +
        `<feTurbulence type="fractalNoise" baseFrequency="${p.wobbleFreq}" numOctaves="2" seed="${seed}" result="n"/>` +
        `<feDisplacementMap in="SourceGraphic" in2="n" scale="${p.wobble}" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
        `<feTurbulence type="fractalNoise" baseFrequency="${p.grainFreq}" numOctaves="1" seed="${seed + 7}" result="g"/>` +
        `<feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${-p.grain * 2} ${1 + p.grain}" result="ga"/>` +
        `<feComposite in="d" in2="ga" operator="in"/></filter></defs>`
      : '';
    const filt = p ? ` filter="url(#${id})"` : '';
    let under = '';
    for (const d of shapes) {
      const lifts = 1 + Math.floor(r() * 2);
      const parts = [];
      for (let i = 0; i < lifts; i++) parts.push(f(40 + r() * 120), f(2 + r() * 3));
      parts.push(f(400));
      const dash = o.breaks ? ` stroke-dasharray="${parts.join(' ')}" stroke-dashoffset="${f(r() * 60)}"` : '';
      under += `<path d="${d}" fill="none" stroke="${o.line}" stroke-width="${o.width * 2}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`;
      // the second, lighter pass of the pencil, a hair off, only along part of the piece
      if (p && p.retrace) under += `<path d="${d}" transform="translate(${f((r() - 0.5) * 0.9)},${f(-0.3 - r() * 0.5)})" fill="none" stroke="${o.line}" stroke-opacity="0.45" stroke-width="${f(o.width * 1.6)}" stroke-linecap="round" stroke-dasharray="${f(20 + r() * 40)} ${f(30 + r() * 60)}" stroke-dashoffset="${f(r() * 80)}"/>`;
    }
    let fill = '';
    for (const d of shapes) fill += `<path d="${d}" fill="${SNOW}"/>`;
    return defs + `<g${filt}>${under}</g>` + fill;
  }

  function build(o) {
    return function draw(w, h, rad, r) {
      const s = h < 40;
      const x0 = Math.max(2, rad * 0.45);
      const x1 = w - x0;
      const shapes = cornice(r, x0, x1, s ? 3 : 4, (s ? 3.5 : 5.5) * o.hang, o);
      const count = Math.max(1, Math.round(((x1 - x0) / (s ? 110 : 120)) * o.lumps * (0.75 + r() * 0.5)));
      for (const x of lumpSpots(r, x0 + 12, x1 - 12, count)) {
        const lw = (s ? 16 : 24) + r() * (s ? 12 : 20);
        shapes.push(lump(r, x, lw, lw * (0.26 + r() * 0.14) * o.puff));
        // Now and then a small one huddles against a big one's side (left or right).
        if (r() < o.pairs) {
          const sw = lw * (0.38 + r() * 0.17);
          const side = r() < 0.5 ? -1 : 1;
          const sx = x + side * (lw * 0.5 + sw * 0.15);
          if (sx - sw / 2 > x0 && sx + sw / 2 < x1) shapes.push(lump(r, sx, sw, sw * (0.32 + r() * 0.12) * o.puff));
        }
      }
      return { over: mass(shapes, o, r) };
    };
  }

  const BASE = { stretch: [60, 170], bump: [18, 30], scallop: [12, 28], gaps: 0.15, hang: 1, lumps: 1, puff: 1, line: '#a8a6a2', width: 1, breaks: true, pairs: 0.45, pencil: null };

  const VARIANTS = [
    {
      id: 'r4-light',
      name: 'Карандаш, легко',
      text: 'Вариант 3 с парами комьев (большой и рядом маленький). Линия карандашная: край чуть дрожит, в штрихе лёгкое зерно.',
      draw: build({ ...BASE, line: '#9a9894', pencil: { wobble: 1.2, wobbleFreq: 0.9, grain: 0.35, grainFreq: 1.4, retrace: false } }),
    },
    {
      id: 'r4-medium',
      name: 'Карандаш, средне',
      text: 'Зерно заметнее, край дрожит сильнее, местами второй, бледный проход карандаша рядом с линией.',
      draw: build({ ...BASE, line: '#8f8d89', pencil: { wobble: 1.8, wobbleFreq: 0.75, grain: 0.55, grainFreq: 1.2, retrace: true } }),
    },
    {
      id: 'r4-strong',
      name: 'Карандаш, сильно',
      text: 'Мягкий карандаш нажимом: линия толще и рыхлее, зерно крупное, второй проход почти везде.',
      draw: build({ ...BASE, line: '#7f7d79', width: 1.25, pencil: { wobble: 2.3, wobbleFreq: 0.6, grain: 0.75, grainFreq: 0.95, retrace: true } }),
    },
    {
      id: 'r4-graphite',
      name: 'Графит без отрывов',
      text: 'Среднее зерно, но линия без отрывов пера и без второго прохода: ровнее, ближе к линиям плашек, просто не векторная.',
      draw: build({ ...BASE, line: '#8f8d89', breaks: false, pencil: { wobble: 1.5, wobbleFreq: 0.8, grain: 0.5, grainFreq: 1.3, retrace: false } }),
    },
  ];

  window.ROUND4 = VARIANTS;
})();

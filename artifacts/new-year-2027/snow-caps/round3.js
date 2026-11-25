/*
 * Round 3: the author's pick, «Комья на карнизе», without the grain, softer and less machine-made.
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

  /** One mass: the line round the outside only (drawn wide under, the fills over it). */
  function mass(shapes, line, width, breaks, r) {
    let under = '';
    for (const d of shapes) {
      let dash = '';
      if (breaks) {
        // one or two short lifts of the pen per shape, at random places
        const lifts = 1 + Math.floor(r() * 2);
        const parts = [];
        for (let i = 0; i < lifts; i++) parts.push(f(40 + r() * 120), f(2 + r() * 3));
        parts.push(f(400));
        dash = ` stroke-dasharray="${parts.join(' ')}" stroke-dashoffset="${f(r() * 60)}"`;
      }
      under += `<path d="${d}" fill="none" stroke="${line}" stroke-width="${width * 2}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`;
    }
    let fill = '';
    for (const d of shapes) fill += `<path d="${d}" fill="${SNOW}"/>`;
    return under + fill;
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
      }
      return { over: mass(shapes, o.line, o.width, o.breaks, r) };
    };
  }

  const BASE = { stretch: [60, 170], bump: [18, 30], scallop: [12, 28], gaps: 0.15, hang: 1, lumps: 1, puff: 1, line: '#bcbcbc', width: 1, breaks: false };

  const VARIANTS = [
    {
      id: 'r3-plate-line',
      name: 'Линия как у кнопок',
      text: 'Твой выбор без крупы: несколько мягких комьев растут из карниза с широкими неровными свесами. Обводка та же серая, что у плашек сайта, сплошная.',
      draw: build({ ...BASE }),
    },
    {
      id: 'r3-darker',
      name: 'Линия темнее',
      text: 'То же, но линия на тон темнее серого, чтобы снег на белой кнопке отделялся от неё увереннее.',
      draw: build({ ...BASE, line: '#9a9894' }),
    },
    {
      id: 'r3-lifts',
      name: 'Перо отрывается',
      text: 'Серая линия, но на каждом куске снега перо раз-два отрывается в случайном месте. Как когда рисуешь от руки и не замыкаешь контур.',
      draw: build({ ...BASE, line: '#a8a6a2', breaks: true }),
    },
    {
      id: 'r3-softer',
      name: 'Ещё мягче',
      text: 'Свесы шире и мельче, комья круглее и ниже, пропусков меньше. Снег лежит мягкой подушкой.',
      draw: build({ ...BASE, scallop: [18, 36], bump: [24, 38], hang: 0.8, puff: 0.85, gaps: 0.08 }),
    },
    {
      id: 'r3-fewer',
      name: 'Меньше комьев',
      text: 'Карниз тот же, а комьев один-два на кнопку, зато покрупнее. Самый спокойный из этих.',
      draw: build({ ...BASE, lumps: 0.55, puff: 1.1 }),
    },
    {
      id: 'r3-deeper',
      name: 'Свисает глубже',
      text: 'Свесы карниза глубже, на чёрной кнопке снег заметнее заходит на неё.',
      draw: build({ ...BASE, hang: 1.35, scallop: [14, 30] }),
    },
  ];

  window.ROUND3 = VARIANTS;
})();

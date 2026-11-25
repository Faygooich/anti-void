/*
 * Round 2: the three the author picked (the overhanging edge, the grain, the lumps) put together, ten
 * ways, and drawn by hand rather than by a machine: a pen that wanders, lifts and overshoots, lumps
 * that are lopsided blobs rather than ellipses, grain made of short pencil ticks of every length and
 * slant, clustered in the shade, and every plate its own random snow.
 */
(function () {
  const SNOW = '#ffffff';
  const INK = '#2c2a27';
  const GREY = '#9a9894';
  const COLD = '#8d9cab';
  const SHADE = '#e3e9ef';
  const f = (n) => Math.round(n * 10) / 10;

  /** Smooth closed path through points (quadratic through midpoints). */
  function closed(pts) {
    const n = pts.length;
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let m = mid(pts[n - 1], pts[0]);
    let d = `M${f(m[0])},${f(m[1])}`;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const q = mid(p, pts[(i + 1) % n]);
      d += ` Q${f(p[0])},${f(p[1])} ${f(q[0])},${f(q[1])}`;
    }
    return d + ' Z';
  }
  /** Smooth open path through points. */
  function open(pts) {
    let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      const q = [(p[0] + pts[i + 1][0]) / 2, (p[1] + pts[i + 1][1]) / 2];
      d += ` Q${f(p[0])},${f(p[1])} ${f(q[0])},${f(q[1])}`;
    }
    const l = pts[pts.length - 1];
    return d + ` L${f(l[0])},${f(l[1])}`;
  }

  /**
   * A lopsided lump: a flat-bottomed blob, wider than tall, its top pushed off-centre, its outline
   * dented here and there. Sits on y = base (its foot may hang a little over the edge).
   */
  function lump(r, cx, base, w, h, droop = 0) {
    const pts = [];
    const lean = (r() - 0.5) * 0.3;
    const n = 11 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1)) * Math.PI; // left foot → over the top → right foot
      const k = 0.9 + r() * 0.16;
      const x = cx + Math.cos(a) * w * 0.5 * (1 + lean * Math.sin(a));
      const y = base + Math.sin(a) * h * k;
      pts.push([x, Math.min(base, y)]);
    }
    // the foot: back along the edge, sagging over it where it droops
    const steps = 4;
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      const x = cx - w * 0.5 + w * t;
      pts.push([x, base + droop * Math.sin(Math.PI * t) * (0.6 + r() * 0.6)]);
    }
    return closed(pts);
  }

  /**
   * A cornice: snow over the top edge that hangs onto the face in scallops of every width and depth,
   * with gaps where none has stuck. Returns one closed path per stretch.
   */
  function cornice(r, x0, x1, thick, hang, gaps = 0.18) {
    const out = [];
    let x = x0;
    while (x < x1 - 6) {
      // a stretch of snow, then (maybe) a bare gap
      const len = Math.min(x1 - x, 30 + r() * 110);
      const a = x;
      const b = x + len;
      const top = [];
      const nTop = Math.max(3, Math.round(len / (9 + r() * 10)));
      for (let k = 0; k <= nTop; k++) {
        const t = k / nTop;
        const env = Math.pow(Math.sin(Math.PI * t), 0.5);
        top.push([a + len * t + (k && k < nTop ? (r() - 0.5) * 4 : 0), -thick * env * (0.45 + r() * 0.65)]);
      }
      const bottom = [];
      let bx = b;
      while (bx > a + 1) {
        const sw = Math.min(bx - a, 5 + r() * 16);
        const deep = hang * (0.35 + r() * 0.9);
        bottom.push([bx - sw * (0.35 + r() * 0.3), deep]);
        bottom.push([bx - sw, hang * (0.1 + r() * 0.25)]);
        bx -= sw;
      }
      out.push(closed([[a, 0.5], ...top, [b, 0.5], ...bottom]));
      x = b + (r() < gaps ? 8 + r() * 26 : 0);
    }
    return out;
  }

  /** Pencil grain: short ticks of every length and slant, thicker toward the shade (the bottom). */
  function grain(r, x0, x1, yTop, yBottom, density, color, inShape) {
    let s = '';
    const n = Math.round(((x1 - x0) * (yBottom - yTop) * density) / 40);
    let tries = 0;
    let made = 0;
    while (made < n && tries++ < n * 8) {
      const x = x0 + r() * (x1 - x0);
      // bias down: snow is shaded underneath
      const y = yTop + (yBottom - yTop) * Math.sqrt(r());
      if (inShape && !inShape(x, y)) continue;
      const len = 0.6 + r() * r() * 3.2;
      const ang = (-0.6 + r() * 1.2) + (r() < 0.2 ? Math.PI / 2 : 0);
      const dx = Math.cos(ang) * len;
      const dy = Math.sin(ang) * len;
      s += `<path d="M${f(x)},${f(y)} l${f(dx)},${f(dy)}" stroke="${color}" stroke-width="${f(0.6 + r() * 0.6)}" stroke-linecap="round" opacity="${f(0.5 + r() * 0.5)}"/>`;
      made++;
    }
    return s;
  }

  /**
   * The pen's outline of a snow shape: drawn as broken strokes (the pen lifts now and then), a
   * touch thicker or thinner in places, the ends of a stroke overshooting a hair.
   */
  function pen(d, r, color, width = 1.1) {
    const dash = [];
    for (let i = 0; i < 6; i++) dash.push(f(14 + r() * 40), f(r() < 0.5 ? 1.2 + r() * 2.5 : 0.01));
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${f(width * (0.85 + r() * 0.3))}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${dash.join(' ')}" stroke-dashoffset="${f(r() * 40)}"/>`;
  }

  /**
   * One mass of snow from several shapes: the pen goes round the outside only (outlines drawn wide
   * underneath, all the fills over them), so lumps grow out of the cornice instead of sitting on it
   * like pebbles.
   */
  function mass(shapes, r, color, width = 1.1) {
    let under = '';
    for (const d of shapes) under += pen(d, r, color, width * 2.2);
    let fill = '';
    for (const d of shapes) fill += `<path d="${d}" fill="${SNOW}"/>`;
    return under + fill;
  }

  /** Spots along the edge for lumps: uneven spacing, some bunched, some missing. */
  function spots(r, x0, x1, every) {
    const out = [];
    let x = x0 + r() * every * 0.5;
    while (x < x1) {
      out.push(x);
      x += every * (0.45 + r() * 1.1);
    }
    return out;
  }

  const small = (h) => h < 40;

  const VARIANTS = [
    {
      id: 'mix-lumps-cornice',
      name: 'Комья на карнизе',
      text: 'Неровный карниз со свесами разной глубины и пропусками, сверху на нём кривые комья разного размера. Крупа карандашом только в тени снизу.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.45);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        for (const d of cornice(r, x0, x1, s ? 3 : 4, s ? 4 : 6)) shapes.push(d);
        for (const x of spots(r, x0 + 10, x1 - 10, s ? 34 : 46)) {
          if (r() < 0.3) continue;
          const lw = (s ? 10 : 16) + r() * (s ? 10 : 18);
          const d = lump(r, x, 0, lw, lw * (0.24 + r() * 0.2));
          shapes.push(d);
        }
        out += grain(r, x0, x1, -3, s ? 4 : 6, 0.9, COLD);
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-sagging',
      name: 'Сползающие комья',
      text: 'Только комья, но каждый подтаял и свешивается через край кнопки своим брюшком. Между ними голые места. Крупа редкая.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.55);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        for (const x of spots(r, x0 + 6, x1 - 6, s ? 26 : 36)) {
          if (r() < 0.22) continue;
          const lw = (s ? 12 : 18) + r() * (s ? 12 : 22);
          const d = lump(r, x, 0.5, lw, lw * (0.28 + r() * 0.25), (s ? 3 : 5) + r() * (s ? 3 : 6));
          shapes.push(d);
          out += grain(r, x - lw / 2, x + lw / 2, -lw * 0.2, 3, 0.6, COLD);
        }
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-ink',
      ink: true,
      name: 'Чернилами',
      text: 'То же сочетание, но контур тонкими чернилами, как у твоих рисунков, с отрывами пера. Крупа серым карандашом. Самый «рисованный».',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.5);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        for (const d of cornice(r, x0, x1, s ? 4 : 5, s ? 3 : 5, 0.25)) shapes.push(d);
        for (const x of spots(r, x0 + 12, x1 - 12, s ? 40 : 55)) {
          if (r() < 0.35) continue;
          const lw = (s ? 9 : 14) + r() * (s ? 9 : 16);
          const d = lump(r, x, -0.5, lw, lw * (0.24 + r() * 0.2));
          shapes.push(d);
        }
        out += grain(r, x0, x1, -4, s ? 3 : 5, 0.7, GREY);
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-patchy',
      name: 'Клочьями',
      text: 'Снег налип не везде: три-четыре клочка карниза разной длины, на одном ком побольше. Остальной край кнопки голый.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.45);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        for (const d of cornice(r, x0, x1, s ? 3 : 5, s ? 4 : 7, 0.55)) shapes.push(d);
        const x = x0 + (x1 - x0) * (0.2 + r() * 0.6);
        const lw = s ? 20 : 34;
        const d = lump(r, x, 0, lw, lw * 0.45, s ? 2 : 4);
        shapes.push(d);
        out += grain(r, x - lw / 2, x + lw / 2, -lw * 0.3, 4, 0.9, COLD);
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-crumbs',
      name: 'С крошками',
      text: 'Комья на неровном карнизе, а пара крошек отвалилась и лежит ниже, на самой кнопке. Крупа почти не видна.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.5);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        for (const d of cornice(r, x0, x1, s ? 3 : 4, s ? 3 : 5, 0.2)) shapes.push(d);
        for (const x of spots(r, x0 + 10, x1 - 10, s ? 38 : 50)) {
          if (r() < 0.35) continue;
          const lw = (s ? 9 : 14) + r() * (s ? 9 : 14);
          const d = lump(r, x, 0, lw, lw * (0.24 + r() * 0.2));
          shapes.push(d);
        }
        const nc = s ? 2 : 4;
        for (let i = 0; i < nc; i++) {
          const cx = x0 + 14 + r() * (x1 - x0 - 28);
          // just under the edge, never down on the words
          const cy = (s ? 5 : 7) + r() * 3;
          const cw = 2.5 + r() * 3.5;
          const d = lump(r, cx, cy, cw, cw * 0.7);
          shapes.push(d);
        }
        out += grain(r, x0, x1, -2, 3, 0.35, COLD);
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-two-layers',
      name: 'Два слоя',
      text: 'Сзади сплошной бугристый слой, спереди карниз, свисающий на кнопку. Крупа только в щели между слоями, где тень.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.5);
        const x1 = w - x0;
        const s = small(h);
        let back = [[x0, 1]];
        const n = Math.max(4, Math.round((x1 - x0) / (12 + r() * 8)));
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          back.push([x0 + (x1 - x0) * t + (r() - 0.5) * 5, -(s ? 7 : 11) * Math.pow(Math.sin(Math.PI * t), 0.6) * (0.55 + r() * 0.5)]);
        }
        back.push([x1, 1]);
        const bd = closed(back);
        const shapes = [bd];
        let out = '';
        out += grain(r, x0 + 6, x1 - 6, s ? -4 : -6, 0, 1.4, COLD);
        for (const d of cornice(r, x0 + 4, x1 - 4, s ? 2 : 3, s ? 4 : 6, 0.12)) shapes.push(d);
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-drift-end',
      name: 'Ком в углу',
      text: 'Главный ком прибило к одному краю, он большой и свешивается. Дальше карниз сходит на нет, с пропусками. Крупа гуще у кома.',
      draw(w, h, rad, r) {
        const left = r() < 0.5;
        const x0 = Math.max(2, rad * 0.45);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        const end = left ? x0 + (s ? 14 : 22) : x1 - (s ? 14 : 22);
        for (const d of cornice(r, left ? end : x0, left ? x1 : end, s ? 2 : 3, s ? 3 : 5, 0.35)) shapes.push(d);
        const lw = s ? 30 : 48;
        const d = lump(r, end, 0.5, lw, lw * 0.42, s ? 4 : 7);
        shapes.push(d);
        out += grain(r, end - lw / 2, end + lw / 2, -lw * 0.35, 6, 1.1, COLD);
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-quiet',
      name: 'Тихий',
      text: 'Самый сдержанный: тонкий неровный карниз почти без свеса, два-три плоских кома, крупа редкими чёрточками. Для мелких кнопок и HUD.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.6);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        for (const d of cornice(r, x0, x1, s ? 2 : 3, s ? 2 : 3, 0.3)) shapes.push(d);
        for (const x of spots(r, x0 + 14, x1 - 14, s ? 60 : 80)) {
          if (r() < 0.3) continue;
          const lw = (s ? 10 : 16) + r() * 10;
          const d = lump(r, x, 0, lw, lw * 0.28);
          shapes.push(d);
        }
        out += grain(r, x0, x1, -2, 2, 0.4, COLD);
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-heavy',
      name: 'Завалило',
      text: 'Щедро: высокие комья наползают друг на друга, карниз глубокий, крупа плотная в тени. Для 29.12 и ивента, когда снега много.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.4);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        for (const d of cornice(r, x0, x1, s ? 4 : 6, s ? 5 : 9, 0.08)) shapes.push(d);
        const xs = spots(r, x0 + 6, x1 - 6, s ? 20 : 28);
        for (const x of xs) {
          const lw = (s ? 14 : 22) + r() * (s ? 12 : 22);
          const d = lump(r, x, 0, lw, lw * (0.3 + r() * 0.22), r() < 0.4 ? 3 + r() * 4 : 0);
          shapes.push(d);
        }
        out += grain(r, x0, x1, s ? -6 : -10, s ? 4 : 7, 1.3, COLD);
        return { over: mass(shapes, r, this.ink ? INK : GREY, this.ink ? 0.9 : 1.1) + out };
      },
    },
    {
      id: 'mix-no-outline',
      name: 'Без контура',
      text: 'Комья и карниз без обводки вообще: форму держит только крупа по краям и снизу, как снег, нарисованный штрихами. На белой кнопке снег отличается фактурой.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.5);
        const x1 = w - x0;
        const s = small(h);
        let out = '';
        const shapes = [];
        for (const d of cornice(r, x0, x1, s ? 3 : 4, s ? 4 : 6, 0.2)) shapes.push(d);
        for (const x of spots(r, x0 + 10, x1 - 10, s ? 36 : 48)) {
          if (r() < 0.3) continue;
          const lw = (s ? 10 : 16) + r() * (s ? 10 : 16);
          shapes.push(lump(r, x, 0, lw, lw * (0.24 + r() * 0.2)));
        }
        // The edge of the whole mass: a broken line of grain instead of a pen line (wide underneath,
        // the fills over it, so only the outside shows).
        for (const d of shapes) out += `<path d="${d}" fill="none" stroke="${COLD}" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="0.6 2.4 1.4 3" opacity="0.85"/>`;
        for (const d of shapes) out += `<path d="${d}" fill="${SNOW}"/>`;
        out += grain(r, x0, x1, -3, s ? 5 : 8, 1.2, COLD);
        return { over: out };
      },
    },
  ];

  window.ROUND2 = VARIANTS;
  window.snowShared = { open };
})();

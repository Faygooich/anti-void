  /** A hill line along the top edge from x0 to x1: points of its top, thickest in the middle. */
  function hill(x0, x1, thick, r, bumps, skew = 0) {
    const pts = [];
    const n = Math.max(3, bumps);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      let env = Math.pow(Math.sin(Math.PI * t), 0.55);
      if (skew) env = Math.pow(t, 0.7) * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.3) * (skew > 0 ? 1 : 1);
      pts.push([x0 + (x1 - x0) * t, -thick * env * (0.7 + r() * 0.3)]);
    }
    return pts;
  }
  function hillPath(pts, base, r, roundness = 0.35) {
    let d = `M${f(pts[0][0])},${base}`;
    d += ` L${f(pts[0][0])},${f(pts[0][1])}`;
    for (let k = 1; k < pts.length; k++) {
      const p = pts[k - 1], q = pts[k];
      d += ` Q${f((p[0] + q[0]) / 2)},${f(Math.min(p[1], q[1]) - Math.abs(q[0] - p[0]) * roundness * (0.6 + r() * 0.5))} ${f(q[0])},${f(q[1])}`;
    }
    d += ` L${f(pts[pts.length - 1][0])},${base} Z`;
    return d;
  }

  /** The ten kinds of snow (and the current one). Each draws into a plate of w × h; returns {under, over}. */
  const VARIANTS = [
    {
      id: 'now', name: 'Сейчас', ref: true,
      text: 'Как в игре сейчас: белая горка с той же серой линией, что у кнопки, и лежит за её краем.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.75), x1 = w - x0;
        return { under: `<path d="${hillPath(hill(x0, x1, h < 40 ? 5 : 7, r, Math.round((x1 - x0) / 16)), 3, r)}" fill="${SNOW}" stroke="${LINE}" stroke-width="1"/>` };
      },
    },
    {
      id: 'fluffy', name: 'Пухлый сугроб',
      text: 'Толще вдвое, круглыми буграми, снизу холодная плоская тень: снег читается объёмным. Передний край ложится на кнопку.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.55), x1 = w - x0, t = h < 40 ? 9 : 13;
        const p = hill(x0, x1, t, r, Math.round((x1 - x0) / 22));
        const body = hillPath(p, 4, r, 0.55);
        return { over: `<path d="${body}" fill="${SNOW}"/><path d="M${f(x0 + 4)},1.5 Q${f(w / 2)},${f(-t * 0.25)} ${f(x1 - 4)},1.5 L${f(x1 - 2)},4 L${f(x0 + 2)},4 Z" fill="${SHADE}"/><path d="${body}" fill="none" stroke="${COLD}" stroke-width="1.2"/>` };
      },
    },
    {
      id: 'icicles', name: 'Сосульки',
      text: 'Тонкая шапка, а с края свисают 3-5 сосулек разной длины. Сразу понятно, что это зима, даже на мелком чипе.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.7), x1 = w - x0;
        const cap = hillPath(hill(x0, x1, h < 40 ? 5 : 7, r, Math.round((x1 - x0) / 18)), 3, r);
        let ic = '';
        const n = w < 200 ? 3 : 5;
        for (let i = 0; i < n; i++) {
          const x = x0 + 10 + ((x1 - x0 - 20) * (i + 0.3 + r() * 0.4)) / n, len = (h < 40 ? 6 : 9) + r() * (h < 40 ? 6 : 12), wd = 2.4 + r() * 1.6;
          ic += `<path d="M${f(x - wd)},1 Q${f(x - wd * 0.4)},${f(len * 0.6)} ${f(x)},${f(len)} Q${f(x + wd * 0.4)},${f(len * 0.6)} ${f(x + wd)},1 Z" fill="${SNOW}" stroke="${COLD}" stroke-width="1"/>`;
        }
        return { over: `<path d="${cap}" fill="${SNOW}" stroke="${COLD}" stroke-width="1.1"/>${ic}` };
      },
    },
    {
      id: 'cold', name: 'Холодная линия',
      text: 'Форма та же, но линия не серая, а холодная голубая, и внутри полоска голубой тени. Отличие только цветом, самый тихий вариант.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.75), x1 = w - x0;
        const p = hill(x0, x1, h < 40 ? 6 : 8, r, Math.round((x1 - x0) / 16));
        const d = hillPath(p, 3, r);
        return { over: `<path d="${d}" fill="${SNOW}"/><path d="M${f(x0 + 3)},0 L${f(x1 - 3)},0 L${f(x1 - 5)},2.5 L${f(x0 + 5)},2.5 Z" fill="${SHADE}"/><path d="${d}" fill="none" stroke="${COLD}" stroke-width="1.3"/>` };
      },
    },
    {
      id: 'cornice', name: 'Нависающий край',
      text: 'Снег не только сверху, но и чуть свешивается на лицо кнопки фестончатым краем, как карниз на крыше. На чёрной кнопке видно лучше всего.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.5), x1 = w - x0, t = h < 40 ? 6 : 8, hang = h < 40 ? 4 : 6;
        const top = hill(x0, x1, t, r, Math.round((x1 - x0) / 18));
        let d = `M${f(top[0][0])},${f(top[0][1])}`;
        for (let k = 1; k < top.length; k++) { const p = top[k - 1], q = top[k]; d += ` Q${f((p[0] + q[0]) / 2)},${f(Math.min(p[1], q[1]) - 3 * r())} ${f(q[0])},${f(q[1])}`; }
        const sc = Math.max(4, Math.round((x1 - x0) / 14));
        for (let k = sc; k >= 0; k--) {
          const x = x0 + ((x1 - x0) * k) / sc;
          d += k === sc ? ` L${f(x)},${f(hang * 0.6)}` : ` Q${f(x + (x1 - x0) / sc / 2)},${f(hang * (1.1 + r() * 0.5))} ${f(x)},${f(hang * (0.4 + r() * 0.3))}`;
        }
        return { over: `<path d="${d} Z" fill="${SNOW}" stroke="${COLD}" stroke-width="1.1"/>` };
      },
    },
    {
      id: 'drips', name: 'Подтаявший',
      text: 'Округлая шапка, и пара длинных подтёков стекает по лицу кнопки. Живо, но на мелких чипах может мешать тексту.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.7), x1 = w - x0;
        const cap = hillPath(hill(x0, x1, h < 40 ? 6 : 9, r, Math.round((x1 - x0) / 20)), 3, r, 0.5);
        let dr = '';
        const n = w < 200 ? 1 : 2;
        for (let i = 0; i < n; i++) {
          const x = x0 + 18 + (x1 - x0 - 36) * (i === 0 ? 0.15 + r() * 0.15 : 0.7 + r() * 0.15), len = Math.min(h * 0.45, 10 + r() * 10), wd = 3 + r() * 1.5;
          dr += `<path d="M${f(x - wd)},1 L${f(x - wd * 0.7)},${f(len - wd)} Q${f(x - wd)},${f(len + wd * 0.9)} ${f(x)},${f(len + wd * 0.9)} Q${f(x + wd)},${f(len + wd * 0.9)} ${f(x + wd * 0.7)},${f(len - wd)} L${f(x + wd)},1 Z" fill="${SNOW}" stroke="${COLD}" stroke-width="1"/>`;
        }
        return { over: `<path d="${cap}" fill="${SNOW}" stroke="${COLD}" stroke-width="1.1"/>${dr}` };
      },
    },
    {
      id: 'lumps', name: 'Комья',
      text: 'Не сплошной слой, а несколько отдельных круглых комьев разного размера, у каждого голубой серпик тени снизу. Похоже на снег, налипший кусками.',
      draw(w, h, rad, r) {
        const x0 = Math.max(4, rad * 0.8), x1 = w - x0;
        const n = Math.max(3, Math.round((x1 - x0) / 34));
        let s = '';
        for (let i = 0; i < n; i++) {
          if (r() < 0.25) continue;
          const cx = x0 + ((x1 - x0) * (i + 0.5)) / n + (r() - 0.5) * 8, rr = (h < 40 ? 4 : 6) + r() * (h < 40 ? 3 : 5);
          s += `<ellipse cx="${f(cx)}" cy="${f(1 - rr * 0.55)}" rx="${f(rr * 1.25)}" ry="${f(rr)}" fill="${SNOW}"/><path d="M${f(cx - rr)},${f(1 - rr * 0.2)} Q${f(cx)},${f(1 + rr * 0.5)} ${f(cx + rr)},${f(1 - rr * 0.2)}" fill="none" stroke="${SHADE}" stroke-width="2"/><ellipse cx="${f(cx)}" cy="${f(1 - rr * 0.55)}" rx="${f(rr * 1.25)}" ry="${f(rr)}" fill="none" stroke="${COLD}" stroke-width="1"/>`;
        }
        return { over: s };
      },
    },
    {
      id: 'grain', name: 'Крупа',
      text: 'Шапка с зернистой фактурой: внутри мелкие голубые точки-крупинки, как карандашом. Без новых цветных линий, снег видно по фактуре.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.7), x1 = w - x0, t = h < 40 ? 7 : 10;
        const p = hill(x0, x1, t, r, Math.round((x1 - x0) / 16));
        const d = hillPath(p, 3, r);
        let dots = '';
        for (let i = 0; i < (x1 - x0) / 3; i++) {
          const x = x0 + 4 + r() * (x1 - x0 - 8), k = Math.round(((x - x0) / (x1 - x0)) * (p.length - 1)), top = p[k][1];
          const y = top * (0.15 + r() * 0.7);
          dots += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.5 + r() * 0.6)}" fill="${COLD}" opacity="${f(0.45 + r() * 0.4)}"/>`;
        }
        return { over: `<path d="${d}" fill="${SNOW}"/>${dots}<path d="${d}" fill="none" stroke="${LINE}" stroke-width="1"/>` };
      },
    },
    {
      id: 'cotton', name: 'Вата',
      text: 'Пушистый контур из мелких бугорков, как вата на подоконнике у бабушки. Очень белый, без тени, линия тонкая и рваная.',
      draw(w, h, rad, r) {
        const x0 = Math.max(2, rad * 0.6), x1 = w - x0, t = h < 40 ? 7 : 10;
        const n = Math.round((x1 - x0) / 5);
        let d = `M${f(x0)},3`;
        for (let k = 0; k <= n; k++) {
          const tt = k / n, x = x0 + (x1 - x0) * tt, env = Math.pow(Math.sin(Math.PI * tt), 0.5), y = -t * env * (0.75 + r() * 0.25);
          d += k === 0 ? ` L${f(x)},${f(y)}` : ` Q${f(x - 2.5)},${f(y - 2.5 - r() * 2)} ${f(x)},${f(y)}`;
        }
        d += ` L${f(x1)},3 Z`;
        return { over: `<path d="${d}" fill="${SNOW}" stroke="${COLD}" stroke-width="0.8" stroke-dasharray="3 1.2"/>` };
      },
    },
    {
      id: 'sparkle', name: 'Искры и снежинки',
      text: 'Обычная шапка с холодной линией, а в ней мелкие голубые искорки-крестики и одна-две крошечные снежинки. Нарядно, ближе к празднику.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.75), x1 = w - x0, t = h < 40 ? 6 : 9;
        const p = hill(x0, x1, t, r, Math.round((x1 - x0) / 16));
        const d = hillPath(p, 3, r);
        let s = '';
        const n = Math.max(2, Math.round((x1 - x0) / 45));
        for (let i = 0; i < n; i++) {
          const x = x0 + ((x1 - x0) * (i + 0.5)) / n + (r() - 0.5) * 10, y = -t * 0.45 - r() * 2, z = 1.8 + r() * 1.2;
          s += i % 3 === 1
            ? `<g stroke="${COLD}" stroke-width="0.9" stroke-linecap="round">${[0, 60, 120].map((a) => `<path d="M${f(x - z * 1.5 * Math.cos(a * Math.PI / 180))},${f(y - z * 1.5 * Math.sin(a * Math.PI / 180))} L${f(x + z * 1.5 * Math.cos(a * Math.PI / 180))},${f(y + z * 1.5 * Math.sin(a * Math.PI / 180))}"/>`).join('')}</g>`
            : `<path d="M${f(x)},${f(y - z)} L${f(x)},${f(y + z)} M${f(x - z)},${f(y)} L${f(x + z)},${f(y)}" stroke="${COLD}" stroke-width="1" stroke-linecap="round"/>`;
        }
        return { over: `<path d="${d}" fill="${SNOW}" stroke="${COLD}" stroke-width="1.1"/>${s}` };
      },
    },
    {
      id: 'wind', name: 'Намело ветром',
      text: 'Сугроб наметён к одному краю: высокий справа, сходит на нет слева, с загнутым гребнем, и пара снежинок сдувается с него. Асимметрия сразу выдаёт снег.',
      draw(w, h, rad, r) {
        const x0 = Math.max(3, rad * 0.6), x1 = w - Math.max(2, rad * 0.45), t = h < 40 ? 9 : 14;
        const n = Math.max(4, Math.round((x1 - x0) / 20));
        let d = `M${f(x0)},3 L${f(x0)},0`;
        let last = [x0, 0];
        for (let k = 1; k <= n; k++) {
          const tt = k / n, x = x0 + (x1 - x0) * tt, y = -t * Math.pow(tt, 1.6) * (0.85 + r() * 0.15);
          d += ` Q${f((last[0] + x) / 2)},${f(Math.min(last[1], y) - 1.5 * r())} ${f(x)},${f(y)}`;
          last = [x, y];
        }
        d += ` Q${f(x1 + 4)},${f(-t * 0.95)} ${f(x1 - 2)},${f(-t * 0.6)} L${f(x1)},3 Z`;
        const fl = `<circle cx="${f(x1 - 30)}" cy="${f(-t - 7)}" r="1.3" fill="${SNOW}" stroke="${COLD}" stroke-width="0.7"/><circle cx="${f(x1 - 55)}" cy="${f(-t - 3)}" r="1" fill="${SNOW}" stroke="${COLD}" stroke-width="0.7"/>`;
        return { over: `<path d="${d}" fill="${SNOW}" stroke="${COLD}" stroke-width="1.1"/><path d="M${f(x0 + (x1 - x0) * 0.45)},1 Q${f(x0 + (x1 - x0) * 0.8)},${f(-t * 0.25)} ${f(x1 - 4)},1" fill="none" stroke="${SHADE}" stroke-width="2.4"/>${fl}` };
      },
    },
  ];


/*
 * Hand-made winter for the paper world: wobbly outlines like the template's, snow caps that sit on
 * a plate's top edge, paper snowflakes cut with scissors, frost ferns drawn with a cold pen.
 * Everything is a pure function of a seed: the same plate always gets the same cap.
 */
(function () {
  const INK = '#2c2a27';
  const LINE = '#bcbcbc';
  const FROST = '#aebdcc';

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let seedN = 11;
  const nextSeed = () => (seedN = (seedN * 1103515245 + 12345) >>> 0);

  /** A rounded rectangle whose edges wander like a pen line (SVG path). */
  function wobbleRect(w, h, rad, seed) {
    const r = rng(seed);
    const j = () => (r() - 0.5) * 1.6;
    rad = Math.min(rad, h / 2, w / 2);
    const pts = [];
    const arc = (cx, cy, a0) => {
      for (let k = 0; k <= 4; k++) {
        const a = a0 + (Math.PI / 2) * (k / 4);
        pts.push([cx + Math.cos(a) * (rad + j() * 0.6), cy + Math.sin(a) * (rad + j() * 0.6)]);
      }
    };
    const edge = (x0, y0, x1, y1) => {
      const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 40));
      for (let k = 1; k < n; k++) pts.push([x0 + ((x1 - x0) * k) / n + j(), y0 + ((y1 - y0) * k) / n + j()]);
    };
    arc(w - rad, rad, -Math.PI / 2);
    edge(w, rad, w, h - rad);
    arc(w - rad, h - rad, 0);
    edge(w - rad, h, rad, h);
    arc(rad, h - rad, Math.PI / 2);
    edge(0, h - rad, 0, rad);
    arc(rad, rad, Math.PI);
    edge(rad, 0, w - rad, 0);
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      d += ` Q${p[0].toFixed(1)},${p[1].toFixed(1)} ${((p[0] + q[0]) / 2).toFixed(1)},${((p[1] + q[1]) / 2).toFixed(1)}`;
    }
    return d + ' Z';
  }

  /**
   * Snow lying on a plate's top edge: a lumpy hill line over [x0, x1], thickest in the middle,
   * hugging the rounded corners, with a drip or two hanging over the edge.
   */
  function capPath(w, rad, seed, thick = 7) {
    const r = rng(seed);
    const x0 = Math.max(4, rad * 0.45);
    const x1 = w - x0;
    const n = Math.max(4, Math.round((x1 - x0) / 18));
    const top = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const env = Math.sin(Math.PI * t) ** 0.6;
      const corner = Math.max(0, rad - Math.min(t * (x1 - x0), (1 - t) * (x1 - x0))) * 0.5;
      top.push([x0 + t * (x1 - x0), corner - thick * env * (0.65 + r() * 0.5)]);
    }
    let d = `M${x0},${top[0][1] + 2}`;
    for (let k = 1; k < top.length; k++) {
      const p = top[k - 1];
      const q = top[k];
      const mx = (p[0] + q[0]) / 2;
      d += ` Q${mx.toFixed(1)},${(Math.min(p[1], q[1]) - 3 * r()).toFixed(1)} ${q[0].toFixed(1)},${q[1].toFixed(1)}`;
    }
    // back along the edge, with drips
    const drips = 1 + Math.floor(r() * 2);
    const dripAt = Array.from({ length: drips }, () => x0 + (0.2 + r() * 0.6) * (x1 - x0));
    d += ` L${x1},${top[top.length - 1][1] + 3}`;
    const pts = [x1, ...dripAt.sort((a, b) => b - a), x0];
    for (let i = 1; i < pts.length; i++) {
      const x = pts[i];
      if (i < pts.length - 1) {
        const len = 3 + r() * 4;
        d += ` L${(x + 4).toFixed(1)},3 Q${(x + 3).toFixed(1)},${(3 + len).toFixed(1)} ${x.toFixed(1)},${(3 + len).toFixed(1)} Q${(x - 3).toFixed(1)},${(3 + len).toFixed(1)} ${(x - 4).toFixed(1)},3`;
      } else d += ` L${x},3`;
    }
    return d + ' Z';
  }

  /** Gives a plate its outline (and a cap, shown from stage 3). */
  function sketch(el, opts = {}) {
    const seed = opts.seed ?? nextSeed();
    const draw = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (!w || !h) return;
      const rad = opts.radius ?? Math.min(h / 2, 22);
      let svg = el.querySelector(':scope > svg.sk');
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.classList.add('sk');
        el.prepend(svg);
      }
      svg.setAttribute('viewBox', `-2 -14 ${w + 4} ${h + 16}`);
      svg.style.width = `${w + 4}px`;
      svg.style.height = `${h + 16}px`;
      const fill = opts.fill ?? '#ffffff';
      const stroke = opts.stroke ?? LINE;
      svg.innerHTML =
        `<path d="${wobbleRect(w, h, rad, seed)}" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/>` +
        (opts.cap === false ? '' : `<path class="cap" d="${capPath(w, rad, seed + 7, opts.capThick ?? Math.min(8, 4 + w / 60))}" fill="#fff" stroke="${LINE}" stroke-width="1"/>`);
    };
    draw();
    new ResizeObserver(draw).observe(el);
  }

  /** A paper snowflake cut with scissors: a folded wedge with notches, unfolded six times. */
  function paperFlake(size, seed) {
    const r = rng(seed);
    const c = document.createElement('canvas');
    const dpr = 2;
    c.width = c.height = size * dpr;
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.translate(size / 2, size / 2);
    const R = size * 0.46;
    // one half-wedge outline from the centre out along the arm and back along the 30° edge
    const half = [];
    half.push([0, 0]);
    const steps = 7;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const notch = k % 2 === 0 ? 0.35 + r() * 0.3 : 1;
      half.push([t * R, -Math.tan(Math.PI / 6) * t * R * 0.55 * notch]);
    }
    half.push([R, 0]);
    const arm = (sign) => half.map(([x, y]) => [x, y * sign]);
    g.beginPath();
    for (let a = 0; a < 6; a++) {
      const ang = (a * Math.PI) / 3;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      const pts = [...arm(1), ...arm(-1).reverse()];
      pts.forEach(([x, y], i) => {
        const X = x * cs - y * sn;
        const Y = x * sn + y * cs;
        if (i === 0 && a === 0) g.moveTo(X, Y);
        else g.lineTo(X, Y);
      });
    }
    g.closePath();
    g.fillStyle = '#ffffff';
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 1.1;
    g.lineJoin = 'round';
    g.stroke();
    // punched holes
    g.fillStyle = '#f4f3f0';
    for (let a = 0; a < 6; a++) {
      const ang = (a * Math.PI) / 3 + Math.PI / 6;
      for (const [rr, s] of [[R * 0.3, 2.2], [R * 0.62, 1.6]]) {
        g.beginPath();
        g.arc(Math.cos(ang) * rr, Math.sin(ang) * rr, s * (size / 60), 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }
    g.beginPath();
    g.arc(0, 0, R * 0.12, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    return c.toDataURL();
  }

  /** Frost ferns growing from a corner: a cold pen, branches off branches. */
  function frost(canvas, corner, seed, amount) {
    const g = canvas.getContext('2d');
    const r = rng(seed);
    const W = canvas.width;
    const H = canvas.height;
    const sx = corner.includes('r') ? -1 : 1;
    const sy = corner.includes('b') ? -1 : 1;
    const ox = sx > 0 ? 0 : W;
    const oy = sy > 0 ? 0 : H;
    g.strokeStyle = FROST;
    g.lineCap = 'round';
    const branch = (x, y, ang, len, depth) => {
      if (depth > 4 || len < 4) return;
      const steps = Math.max(2, Math.round(len / 6));
      let px = x;
      let py = y;
      g.lineWidth = Math.max(0.6, 1.8 - depth * 0.35);
      g.beginPath();
      g.moveTo(px, py);
      for (let k = 0; k < steps; k++) {
        ang += (r() - 0.5) * 0.25;
        px += Math.cos(ang) * (len / steps);
        py += Math.sin(ang) * (len / steps);
        g.lineTo(px, py);
        if (k > 0 && r() < 0.55) {
          const side = r() < 0.5 ? -1 : 1;
          const bx = px;
          const by = py;
          const a2 = ang + side * (0.7 + r() * 0.4);
          g.stroke();
          branch(bx, by, a2, len * (0.35 + r() * 0.25), depth + 1);
          g.lineWidth = Math.max(0.6, 1.8 - depth * 0.35);
          g.beginPath();
          g.moveTo(px, py);
        }
      }
      g.stroke();
    };
    const n = Math.round(3 + amount * 6);
    for (let i = 0; i < n; i++) {
      const t = i / Math.max(1, n - 1);
      const startAlong = r() * 40 * amount;
      const x = ox + sx * (t < 0.5 ? startAlong : 0);
      const y = oy + sy * (t < 0.5 ? 0 : startAlong);
      const base = Math.atan2(sy, sx);
      const ang = base + (t - 0.5) * 1.4 + (r() - 0.5) * 0.3;
      branch(x, y, ang, (40 + r() * 70) * (0.5 + amount), 0);
    }
  }

  window.Decor = { wobbleRect, capPath, sketch, paperFlake, frost, rng, INK, LINE, FROST };
})();

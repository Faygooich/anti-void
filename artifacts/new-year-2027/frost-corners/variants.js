"use strict";
(() => {
  // src/ui/season/pencil.ts
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = a + 1831565813 >>> 0;
      let t = a;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var r1 = (n) => Math.round(n * 10) / 10;
  var mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  var LINE_GREY = [143, 141, 137];
  var LINE_BLUE = [128, 146, 166];
  var LINE_INK = [70, 67, 63];
  var SHADE = "#dde7f1";
  var SHADE_DEEP = "#cfdcea";
  var SNOW = "#ffffff";
  function smoothClosed(pts) {
    const n = pts.length;
    const m = mid(pts[n - 1], pts[0]);
    let d = `M${r1(m[0])},${r1(m[1])}`;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const q = mid(p, pts[(i + 1) % n]);
      d += ` Q${r1(p[0])},${r1(p[1])} ${r1(q[0])},${r1(q[1])}`;
    }
    return d + " Z";
  }
  function walkClosed(pts, step = 2) {
    const n = pts.length;
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = mid(pts[(i + n - 1) % n], pts[i]);
      const c = pts[i];
      const b = mid(c, pts[(i + 1) % n]);
      quad(a, c, b, step, out);
    }
    out.push(out[0]);
    return out;
  }
  function walkOpen(pts, step = 2) {
    if (pts.length < 3) return straight(pts[0], pts[pts.length - 1], step);
    const out = [];
    let a = pts[0];
    for (let i = 1; i < pts.length - 1; i++) {
      const c = pts[i];
      const b = i === pts.length - 2 ? pts[i + 1] : mid(c, pts[i + 1]);
      quad(a, c, b, step, out);
      a = b;
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  function straight(a, b, step) {
    const k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    const out = [];
    for (let j = 0; j <= k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]);
    return out;
  }
  function quad(a, c, b, step, out) {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(b[0] - c[0], b[1] - c[1]);
    const k = Math.max(1, Math.round(len / step));
    for (let j = 0; j < k; j++) {
      const t = j / k;
      const u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
    }
  }
  function colourAt(t, ink) {
    const from = ink ? LINE_INK : LINE_GREY;
    const c = from.map((g, i) => Math.round(g + (LINE_BLUE[i] - g) * t));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  function pencil(r, o) {
    const line = o.line;
    const at = [0];
    for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const len = at[at.length - 1];
    if (!len) return "";
    const base = o.width ?? 1;
    const taper = o.taper ?? 26;
    const coldMax = o.cold ?? 0.85;
    const faint = o.faint ?? 0.35;
    const ink = !!o.ink;
    const gapAt = o.closed ? r() * len : -1;
    const gapLen = o.closed ? 2 + r() * 4 : 0;
    const toEdge = (s) => {
      if (!o.closed) return Math.min(s, len - s);
      const a = Math.abs(s - gapAt);
      const b = Math.abs(s - (gapAt + gapLen));
      return Math.min(a, b, len - a, len - b);
    };
    const f1 = (0.8 + r() * 0.8) / 40;
    const f2 = (1.5 + r() * 1.5) / 40;
    const fc = (0.4 + r() * 0.5) / 40;
    const p1 = r() * 6.28;
    const p2 = r() * 6.28;
    const pc = r() * 6.28;
    let walk = r();
    let out = "";
    let run = "";
    let runKey = "";
    const flush = () => {
      if (run) out += `<path d='${run}' ${runKey}/>`;
      run = "";
      runKey = "";
    };
    for (let i = 1; i < line.length; i++) {
      const s = (at[i - 1] + at[i]) / 2;
      walk = Math.min(1, Math.max(0, walk + (r() - 0.5) * 0.18));
      if (o.closed && s >= gapAt && s <= gapAt + gapLen) {
        flush();
        continue;
      }
      const wave = 0.5 + 0.3 * Math.sin(s * f1 * 6.28 + p1) + 0.2 * Math.sin(s * f2 * 6.28 + p2);
      const tp = Math.min(1, toEdge(s) / taper);
      const press = Math.min(1, Math.max(0, wave * 0.7 + walk * 0.3)) * (0.35 + 0.65 * tp);
      const width = base * (0.35 + 1.65 * press);
      const alpha = faint + (1 - faint) * Math.min(1, press * 0.6 + tp * 0.4);
      const cold = (0.5 + 0.5 * Math.sin(s * fc * 6.28 + pc)) * coldMax;
      const p = line[i - 1];
      const q = line[i];
      const key = `stroke='${colourAt(Math.round(cold * 6) / 6, ink)}' stroke-width='${(Math.round(width * 4) / 4).toFixed(2)}' stroke-opacity='${(Math.round(alpha * 10) / 10).toFixed(1)}'`;
      if (key !== runKey) {
        flush();
        runKey = key;
        run = `M${r1(p[0])},${r1(p[1])}`;
      }
      run += `L${r1(q[0])},${r1(q[1])}`;
    }
    flush();
    return out;
  }
  function pencilFilter(id, seed, strength = 1) {
    const n = Math.abs(seed) % 997;
    return `<filter id='${id}' x='-10%' y='-60%' width='120%' height='220%' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='2' seed='${n}' result='n'/><feDisplacementMap in='SourceGraphic' in2='n' scale='${r1(1.8 * strength)}' xChannelSelector='R' yChannelSelector='G' result='d'/><feTurbulence type='fractalNoise' baseFrequency='1.2' numOctaves='1' seed='${n + 7}' result='g'/><feColorMatrix in='g' type='matrix' values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.1 1.55' result='ga'/><feComposite in='d' in2='ga' operator='in'/></filter>`;
  }

  // artifacts/new-year-2027/frost-corners/variants.ts
  var wrap = (w, h, seed, body, defs = "") => `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' width='${w}' height='${h}'><defs>${pencilFilter("p", seed, 0.9)}${defs}</defs>${body}</svg>`;
  var pen = (inner) => `<g filter='url(#p)' fill='none' stroke-linecap='round'>${inner}</g>`;
  function blob(r, cx, cy, rx, ry) {
    const pts = [];
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      const k = 0.9 + r() * 0.18;
      pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
    }
    return pts;
  }
  function mass(r, shapes, width = 1.6, fill = SNOW) {
    let lines = "";
    for (const s of shapes) lines += pencil(r, { line: walkClosed(s, 2), closed: true, width: width * 1.2, taper: 26, cold: 1 });
    return pen(lines) + shapes.map((s) => `<path d='${smoothClosed(s)}' fill='${fill}'/>`).join("");
  }
  function shadeIn(shapes, inner, id = "c") {
    return { defs: `<clipPath id='${id}'>${shapes.map((s) => `<path d='${smoothClosed(s)}'/>`).join("")}</clipPath>`, body: `<g clip-path='url(#${id})'>${inner}</g>` };
  }
  function crust(r, R, wide) {
    const edge = [];
    const n = Math.max(8, Math.round(R / 13));
    for (let i = 0; i <= n; i++) {
      const a = i / n * (Math.PI / 2);
      const reach = R * (0.75 + 0.55 * Math.pow(Math.abs(Math.cos(2 * a)), 1.5)) * (0.86 + r() * 0.22);
      edge.push([Math.cos(a) * reach * wide, Math.sin(a) * reach]);
    }
    const out = [[-6, -6]];
    for (let i = 0; i < edge.length; i++) {
      const p = edge[i];
      out.push(p);
      const q = edge[i + 1];
      if (!q) continue;
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const len = Math.hypot(m[0], m[1]) || 1;
      const bulge = Math.hypot(q[0] - p[0], q[1] - p[1]) * (0.22 + r() * 0.2);
      out.push([m[0] + m[0] / len * bulge, m[1] + m[1] / len * bulge]);
    }
    out[1] = [out[1][0], -6];
    out[out.length - 1] = [-6, out[out.length - 1][1]];
    return out;
  }
  function curl(r, cx, cy, size, width = 1.1) {
    const pts = [];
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
  function sparkle(r, x, y, s) {
    return pencil(r, { line: walkOpen([[x - s, y], [x + s, y]], 1), closed: false, width: 1, taper: s * 0.8, cold: 1 }) + pencil(r, { line: walkOpen([[x, y - s * 1.3], [x, y + s * 1.3]], 1), closed: false, width: 1, taper: s, cold: 1 });
  }
  function edgeShade(r, outline) {
    const inner = outline.map((p) => {
      const len = Math.hypot(p[0], p[1]) || 1;
      const k = Math.max(0, 1 - (7 + r() * 3) / len);
      return [p[0] * k, p[1] * k];
    });
    return `<path d='${smoothClosed(inner)}' fill='none' stroke='${SHADE}' stroke-width='9' stroke-linejoin='round'/><path d='${smoothClosed(inner.map((p) => [p[0] * 0.97, p[1] * 0.97]))}' fill='none' stroke='${SHADE_DEEP}' stroke-width='2.5' opacity='0.6'/>`;
  }
  function icicleBand(r, len, thick) {
    const top = [[-6, -6], [len, -6]];
    const bottom = [];
    let x = len;
    const icicles = [];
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
    const band = [...top, [len + 6, thick * 0.4], ...bottom, [-6, thick]];
    return { shapes: [band, ...icicles], shade: "" };
  }
  var VARIANTS = [
    {
      id: "crust",
      name: "\u041A\u043E\u0440\u043A\u0430 \u0441 \u0437\u0430\u0432\u0438\u0442\u043A\u0430\u043C\u0438",
      text: "\u0422\u043E\u0442, \u0447\u0442\u043E \u0432 \u0438\u0433\u0440\u0435 \u0441\u0435\u0439\u0447\u0430\u0441: \u0431\u0435\u043B\u0430\u044F \u043A\u043E\u0440\u043A\u0430 \u0441 \u0444\u0435\u0441\u0442\u043E\u043D\u0447\u0430\u0442\u044B\u043C \u043A\u0440\u0430\u0435\u043C, \u0433\u043E\u043B\u0443\u0431\u0430\u044F \u0442\u0435\u043D\u044C \u0432\u0434\u043E\u043B\u044C \u043A\u0440\u0430\u044F, \u0432\u043D\u0443\u0442\u0440\u0438 \u043B\u0435\u0434\u044F\u043D\u044B\u0435 \u0437\u0430\u0432\u0438\u0442\u043A\u0438.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const R = Math.min(w, h) * 0.62;
        const o = crust(r, R, (w / h) ** 0.25);
        let c = "";
        for (let i = 0; i < 4; i++) {
          const a = (0.15 + r() * 0.7) * (Math.PI / 2);
          const d = R * (0.25 + r() * 0.35);
          c += curl(r, Math.cos(a) * d, Math.sin(a) * d, R * (0.08 + r() * 0.06));
        }
        const sh = shadeIn([o], edgeShade(r, o));
        return wrap(w, h, seed, mass(r, [o]) + sh.body + pen(c), sh.defs);
      }
    },
    {
      id: "icicles",
      name: "\u0421\u043E\u0441\u0443\u043B\u044C\u043A\u0438",
      text: "\u0412\u0434\u043E\u043B\u044C \u0432\u0435\u0440\u0445\u043D\u0435\u0433\u043E \u043A\u0440\u0430\u044F \u0441\u043D\u0435\u0436\u043D\u0430\u044F \u043F\u043E\u043B\u043E\u0441\u0430, \u0441 \u043D\u0435\u0451 \u0441\u0432\u0438\u0441\u0430\u044E\u0442 \u0441\u043E\u0441\u0443\u043B\u044C\u043A\u0438, \u0434\u043B\u0438\u043D\u043D\u044B\u0435 \u0443 \u0443\u0433\u043B\u0430 \u0438 \u043A\u043E\u0440\u043E\u0447\u0435 \u0434\u0430\u043B\u044C\u0448\u0435. \u041D\u0435\u043C\u043D\u043E\u0433\u043E \u0441\u043D\u0435\u0433\u0430 \u0441\u043F\u0443\u0441\u043A\u0430\u0435\u0442\u0441\u044F \u043F\u043E \u043B\u0435\u0432\u043E\u043C\u0443 \u043A\u0440\u0430\u044E.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const { shapes } = icicleBand(r, w * 0.85, 12);
        const side = [[-6, -6], [16, 0], [12 + r() * 6, h * 0.25], [10, h * 0.5], [4, h * 0.7], [-6, h * 0.75]];
        const all = [...shapes, side];
        let sh = "";
        for (const s of shapes.slice(1)) {
          const tip = s[2];
          sh += `<ellipse cx='${r1(tip[0] + 1)}' cy='${r1((tip[1] + 12) / 2)}' rx='2' ry='${r1((tip[1] - 12) / 2)}' fill='${SHADE}'/>`;
        }
        const cl = shadeIn(all, sh + `<rect x='-6' y='9' width='${w}' height='5' fill='${SHADE}'/>`);
        return wrap(w, h, seed, mass(r, all) + cl.body, cl.defs);
      }
    },
    {
      id: "heap",
      name: "\u0421\u0443\u0433\u0440\u043E\u0431\u0438\u043A \u0432 \u0443\u0433\u043B\u0443",
      text: "\u0412 \u0443\u0433\u043E\u043B \u043D\u0430\u043C\u0435\u043B\u043E \u043F\u0443\u0448\u0438\u0441\u0442\u0443\u044E \u043A\u0443\u0447\u0443 \u0438\u0437 \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u0438\u0445 \u043A\u0440\u0443\u0433\u043B\u044B\u0445 \u043A\u043E\u043C\u044C\u0435\u0432, \u0431\u043E\u043B\u044C\u0448\u043E\u0439 \u0440\u044F\u0434\u043E\u043C \u0441 \u043C\u0430\u043B\u0435\u043D\u044C\u043A\u0438\u043C, \u0441 \u0433\u043E\u043B\u0443\u0431\u044B\u043C\u0438 \u0442\u0435\u043D\u044F\u043C\u0438 \u0441\u043D\u0438\u0437\u0443. \u041A\u0430\u043A \u0441\u043D\u0435\u0433 \u043D\u0430 \u043A\u043D\u043E\u043F\u043A\u0430\u0445, \u0442\u043E\u043B\u044C\u043A\u043E \u043A\u0440\u0443\u043F\u043D\u0435\u0435.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const S = Math.min(w, h);
        const shapes = [blob(r, -10, -10, S * 0.52, S * 0.48)];
        const n = 5;
        for (let i = 0; i < n; i++) {
          const a = i / (n - 1) * (Math.PI / 2);
          const d = S * (0.42 + r() * 0.08);
          const s = S * (0.13 + r() * 0.08) * (i % 2 ? 0.65 : 1);
          shapes.push(blob(r, Math.cos(a) * d * 1.2, Math.sin(a) * d, s * 1.2, s));
        }
        let sh = "";
        for (const s of shapes) {
          const ys = s.map((p) => p[1]);
          const xs = s.map((p) => p[0]);
          sh += `<ellipse cx='${r1((Math.min(...xs) + Math.max(...xs)) / 2)}' cy='${r1(Math.max(...ys) - 3)}' rx='${r1((Math.max(...xs) - Math.min(...xs)) * 0.35)}' ry='4' fill='${r() < 0.5 ? SHADE : SHADE_DEEP}'/>`;
        }
        const cl = shadeIn(shapes, sh);
        return wrap(w, h, seed, mass(r, shapes) + cl.body, cl.defs);
      }
    },
    {
      id: "curls",
      name: "\u041C\u043E\u0440\u043E\u0437\u043D\u044B\u0435 \u0437\u0430\u0432\u0438\u0442\u043A\u0438",
      text: "\u0411\u0435\u0437 \u0437\u0430\u043B\u0438\u0432\u043A\u0438: \u0442\u043E\u043B\u044C\u043A\u043E \u0442\u043E\u043B\u0441\u0442\u044B\u0435 \u043C\u0443\u043B\u044C\u0442\u044F\u0448\u043D\u044B\u0435 \u0437\u0430\u0432\u0438\u0442\u043A\u0438 \u0438 \u0442\u043E\u0447\u043A\u0438 \u0445\u043E\u043B\u043E\u0434\u043D\u044B\u043C \u043A\u0430\u0440\u0430\u043D\u0434\u0430\u0448\u043E\u043C, \u043A\u0430\u043A \u0443\u0437\u043E\u0440 \u0414\u0435\u0434\u0430 \u041C\u043E\u0440\u043E\u0437\u0430 \u043D\u0430 \u0441\u0442\u0435\u043A\u043B\u0435.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const S = Math.min(w, h);
        let c = "";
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
      }
    },
    {
      id: "sparkle",
      name: "\u041A\u043E\u0440\u043A\u0430 \u0441 \u0438\u0441\u043A\u0440\u0430\u043C\u0438",
      text: "\u041A\u043E\u0440\u043A\u0430 \u043F\u043E\u043C\u0435\u043D\u044C\u0448\u0435, \u0431\u0435\u0437 \u0437\u0430\u0432\u0438\u0442\u043A\u043E\u0432, \u0437\u0430\u0442\u043E \u0432\u043E\u043A\u0440\u0443\u0433 \u0438 \u043D\u0430 \u043D\u0435\u0439 \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0438\u0441\u043A\u043E\u0440\u043E\u043A-\u043A\u0440\u0435\u0441\u0442\u0438\u043A\u043E\u0432. \u041D\u0430\u0440\u044F\u0434\u043D\u043E, \u0431\u043B\u0438\u0436\u0435 \u043A \u043F\u0440\u0430\u0437\u0434\u043D\u0438\u043A\u0443.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const R = Math.min(w, h) * 0.45;
        const o = crust(r, R, 1);
        let s = "";
        for (let i = 0; i < 6; i++) {
          const a = r() * (Math.PI / 2);
          const d = R * (0.3 + r() * 1.1);
          s += sparkle(r, Math.cos(a) * d, Math.sin(a) * d, 3 + r() * 4);
        }
        const sh = shadeIn([o], edgeShade(r, o));
        return wrap(w, h, seed, mass(r, [o]) + sh.body + pen(s), sh.defs);
      }
    },
    {
      id: "arc",
      name: "\u041D\u0430\u043B\u0435\u0434\u044C \u0434\u0443\u0433\u043E\u0439",
      text: "\u041A\u0430\u043A \u0437\u0430\u0438\u043D\u0434\u0435\u0432\u0435\u0432\u0448\u0438\u0439 \u0443\u0433\u043E\u043B \u043E\u043A\u043D\u0430: \u0431\u0435\u043B\u0430\u044F \u043F\u043E\u043B\u043E\u0441\u0430 \u043F\u043E \u0434\u0443\u0433\u0435 \u0432\u0434\u043E\u043B\u044C \u0440\u0430\u043C\u043A\u0438, \u0432\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u0438\u0439 \u043A\u0440\u0430\u0439 \u0432\u043E\u043B\u043D\u0438\u0441\u0442\u044B\u0439, \u043F\u043E\u0434 \u043D\u0438\u043C \u0433\u043E\u043B\u0443\u0431\u0430\u044F \u043A\u0430\u0439\u043C\u0430. \u0421\u0435\u0440\u0435\u0434\u0438\u043D\u0430 \u0443\u0433\u043B\u0430 \u0447\u0438\u0441\u0442\u0430\u044F.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const L = Math.min(w, h) * 0.85;
        const band = 18;
        const outer = [[-6, -6], [L * 1.2, -6], [L * 1.2, band * 0.4]];
        const n = 14;
        const inner = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const x = t < 0.5 ? L * 1.2 * (1 - t * 2) + band * t * 2 : band + Math.sin((t - 0.5) * 6) * 3;
          const y = t < 0.5 ? band + Math.sin(t * 20) * 4 + r() * 4 : band + (t - 0.5) * 2 * L;
          inner.push([x + (r() - 0.5) * 4, y]);
        }
        const shape = [...outer, ...inner, [band * 0.4, L], [-6, L]];
        let sh = "";
        for (const p of inner) sh += `<ellipse cx='${r1(p[0])}' cy='${r1(p[1] - 3)}' rx='8' ry='4' fill='${SHADE}'/>`;
        const cl = shadeIn([shape], sh);
        return wrap(w, h, seed, mass(r, [shape]) + cl.body, cl.defs);
      }
    },
    {
      id: "lumps",
      name: "\u041A\u043E\u043C\u044C\u044F \u043F\u043E \u0440\u0430\u043C\u043A\u0435",
      text: "\u0412\u0434\u043E\u043B\u044C \u043E\u0431\u043E\u0438\u0445 \u043A\u0440\u0430\u0451\u0432 \u043E\u0442 \u0443\u0433\u043B\u0430 \u043D\u0430\u043B\u0438\u043F\u043B\u0438 \u043A\u043E\u043C\u044C\u044F, \u043A\u0430\u043A \u0441\u043D\u0435\u0433 \u043D\u0430 \u043A\u043D\u043E\u043F\u043A\u0430\u0445: \u0431\u043E\u043B\u044C\u0448\u043E\u0439 \u0440\u044F\u0434\u043E\u043C \u0441 \u043C\u0430\u043B\u0435\u043D\u044C\u043A\u0438\u043C, \u0443 \u0443\u0433\u043B\u0430 \u043A\u0440\u0443\u043F\u043D\u0435\u0435, \u0434\u0430\u043B\u044C\u0448\u0435 \u043C\u0435\u043B\u044C\u0447\u0435 \u0438 \u0440\u0435\u0436\u0435.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const shapes = [blob(r, -4, -4, 26, 24)];
        for (const along of ["top", "left"]) {
          let d = 22;
          const max = (along === "top" ? w : h) * 0.7;
          while (d < max) {
            const k = 1 - d / max;
            const s = (6 + r() * 10) * (0.4 + k);
            const pair = r() < 0.45;
            const put = (dd, ss) => shapes.push(along === "top" ? blob(r, dd, -2, ss * 1.2, ss) : blob(r, -2, dd, ss, ss * 1.2));
            put(d, s);
            if (pair) put(d + s * 1.1, s * 0.5);
            d += s * 2.2 + r() * 16 + (1 - k) * 20;
          }
        }
        let sh = "";
        for (const s of shapes) {
          const xs = s.map((p) => p[0]);
          const ys = s.map((p) => p[1]);
          sh += `<ellipse cx='${r1(Math.max(...xs) - 3)}' cy='${r1(Math.max(...ys) - 3)}' rx='${r1((Math.max(...xs) - Math.min(...xs)) * 0.3)}' ry='3' fill='${SHADE}'/>`;
        }
        const cl = shadeIn(shapes, sh);
        return wrap(w, h, seed, mass(r, shapes) + cl.body, cl.defs);
      }
    },
    {
      id: "cotton",
      name: "\u0412\u0430\u0442\u0430",
      text: "\u041F\u0443\u0448\u0438\u0441\u0442\u0430\u044F, \u043A\u0430\u043A \u0432\u0430\u0442\u0430 \u043C\u0435\u0436\u0434\u0443 \u0440\u0430\u043C\u0430\u043C\u0438: \u043A\u0440\u0430\u0439 \u0438\u0437 \u043C\u043D\u043E\u0436\u0435\u0441\u0442\u0432\u0430 \u043C\u0435\u043B\u043A\u0438\u0445 \u043E\u043A\u0440\u0443\u0433\u043B\u044B\u0445 \u0431\u0443\u0433\u043E\u0440\u043A\u043E\u0432, \u0432\u043D\u0443\u0442\u0440\u0438 \u0447\u0443\u0442\u044C \u0433\u043E\u043B\u0443\u0431\u043E\u0433\u043E. \u041C\u044F\u0433\u0447\u0435 \u043A\u043E\u0440\u043A\u0438.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const R = Math.min(w, h) * 0.5;
        const pts = [[-6, -6]];
        const n = 26;
        for (let i = 0; i <= n; i++) {
          const a = i / n * (Math.PI / 2);
          const reach = R * (0.8 + 0.35 * Math.abs(Math.cos(2 * a))) * (i % 2 ? 1.08 + r() * 0.06 : 0.94 + r() * 0.05);
          pts.push([Math.cos(a) * reach * 1.15, Math.sin(a) * reach]);
        }
        pts[1] = [pts[1][0], -6];
        pts[pts.length - 1] = [-6, pts[pts.length - 1][1]];
        const cl = shadeIn([pts], `<path d='${smoothClosed(pts.map((p) => [p[0] * 0.8, p[1] * 0.8]))}' fill='none' stroke='${SHADE}' stroke-width='10'/>`);
        return wrap(w, h, seed, mass(r, [pts], 1.3) + cl.body, cl.defs);
      }
    },
    {
      id: "ice",
      name: "\u041B\u0451\u0434",
      text: "\u041D\u0435 \u0441\u043D\u0435\u0433, \u0430 \u043B\u0451\u0434: \u043A\u043E\u0440\u043A\u0430 \u0431\u043B\u0435\u0434\u043D\u043E-\u0433\u043E\u043B\u0443\u0431\u0430\u044F, \u043F\u043E \u043D\u0435\u0439 \u0431\u0435\u043B\u044B\u0435 \u0431\u043B\u0438\u043A\u0438-\u0448\u0442\u0440\u0438\u0445\u0438, \u043A\u043E\u043D\u0442\u0443\u0440 \u0445\u043E\u043B\u043E\u0434\u043D\u044B\u043C \u043A\u0430\u0440\u0430\u043D\u0434\u0430\u0448\u043E\u043C. \u041F\u0440\u043E\u0437\u0440\u0430\u0447\u043D\u0435\u0435 \u0438 \u0445\u043E\u043B\u043E\u0434\u043D\u0435\u0435 \u043E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u0445.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const R = Math.min(w, h) * 0.55;
        const o = crust(r, R, 1.1);
        let hl = "";
        for (let i = 0; i < 5; i++) {
          const a = (0.15 + r() * 0.7) * (Math.PI / 2);
          const d = R * (0.3 + r() * 0.4);
          const x = Math.cos(a) * d;
          const y = Math.sin(a) * d;
          hl += `<path d='M${r1(x)},${r1(y)} l${r1(10 + r() * 14)},${r1(-6 - r() * 6)}' stroke='#fff' stroke-width='${r1(2 + r() * 2)}' stroke-linecap='round'/>`;
        }
        const cl = shadeIn([o], hl);
        return wrap(w, h, seed, mass(r, [o], 1.6, "#e6eef6") + cl.body, cl.defs);
      }
    },
    {
      id: "ferns",
      name: "\u041F\u0443\u0445\u043B\u044B\u0435 \u043F\u0430\u043F\u043E\u0440\u043E\u0442\u043D\u0438\u043A\u0438",
      text: "\u041C\u043E\u0440\u043E\u0437\u043D\u044B\u0439 \u043F\u0430\u043F\u043E\u0440\u043E\u0442\u043D\u0438\u043A, \u043D\u043E \u043C\u0443\u043B\u044C\u0442\u044F\u0448\u043D\u044B\u0439: \u0438\u0437 \u0443\u0433\u043B\u0430 \u0440\u0430\u0441\u0442\u0443\u0442 \u0442\u043E\u043B\u0441\u0442\u044B\u0435 \u043E\u043A\u0440\u0443\u0433\u043B\u044B\u0435 \u043B\u0438\u0441\u0442\u0438\u043A\u0438, \u0431\u0435\u043B\u044B\u0435 \u0441 \u043E\u0431\u0432\u043E\u0434\u043A\u043E\u0439 \u0438 \u0433\u043E\u043B\u0443\u0431\u043E\u0439 \u0441\u0435\u0440\u0435\u0434\u0438\u043D\u043A\u043E\u0439.",
      draw: (w, h, seed) => {
        const r = rng(seed);
        const S = Math.min(w, h);
        const leaves = [];
        let veins = "";
        for (let b = 0; b < 4; b++) {
          const ang = (0.12 + b / 3 * 0.76) * (Math.PI / 2) + (r() - 0.5) * 0.1;
          const len = S * (0.45 + r() * 0.25);
          const stem = [];
          for (let k = 0; k <= 6; k++) {
            const t = k / 6;
            stem.push([Math.cos(ang + t * 0.25) * len * t, Math.sin(ang + t * 0.25) * len * t]);
          }
          veins += pencil(r, { line: walkOpen(stem, 2), closed: false, width: 1.2, taper: 20, cold: 1 });
          for (let k = 1; k < 6; k++) {
            const p = stem[k];
            const size = S * 0.07 * (1 - k / 7) + 4;
            for (const side of [-1, 1]) {
              const la = ang + side * 0.9;
              const cx = p[0] + Math.cos(la) * size;
              const cy = p[1] + Math.sin(la) * size;
              const lf = [];
              for (let i = 0; i < 8; i++) {
                const a = i / 8 * Math.PI * 2;
                const ex = Math.cos(a) * size * 1.1;
                const ey = Math.sin(a) * size * 0.55;
                lf.push([cx + ex * Math.cos(la) - ey * Math.sin(la), cy + ex * Math.sin(la) + ey * Math.cos(la)]);
              }
              leaves.push(lf);
            }
          }
        }
        const cl = shadeIn(leaves, leaves.map((l) => {
          const c = l.reduce((a, p) => [a[0] + p[0] / l.length, a[1] + p[1] / l.length], [0, 0]);
          return `<circle cx='${r1(c[0])}' cy='${r1(c[1])}' r='3' fill='${SHADE}'/>`;
        }).join(""));
        return wrap(w, h, seed, mass(r, leaves, 1.1) + cl.body + pen(veins), cl.defs);
      }
    }
  ];
  window.FROST = VARIANTS;
})();

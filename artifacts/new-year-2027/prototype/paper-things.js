/*
 * The paper things of the season, each a pure drawing of (stage, time): the fir that gets dressed
 * stage by stage, mandarins, the pile of gifts (one of them alive), the ring chain with its bulbs,
 * the drift, snow on the title, serpentine and the Матия doodle for the mock.
 */
(function () {
  const { rng, INK, LINE } = window.Decor;
  const C = { tangerine: '#e8893a', pine: '#4f7a5e', pineDark: '#41664e', cranberry: '#c4473d', lav: '#e8eaf7', star: '#f2c14e', cream: '#fbfaf8' };

  function wob(g, pts, r, amp) {
    g.beginPath();
    pts.forEach(([x, y], i) => {
      const X = x + (r() - 0.5) * amp;
      const Y = y + (r() - 0.5) * amp;
      if (i === 0) g.moveTo(X, Y);
      else g.lineTo(X, Y);
    });
    g.closePath();
  }

  /** The fir: bare at 7, toys at 8, lights and star at 10, the star alight at 12. Shake = offset. */
  function drawTree(canvas, stage, time, shake) {
    const g = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H - 20);
    g.rotate(Math.sin(time * 18) * shake * 0.05);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // trunk
    g.fillStyle = '#9a7552';
    g.strokeStyle = INK;
    g.lineWidth = 3;
    const r = rng(5);
    wob(g, [[-20, 0], [20, 0], [18, -60], [-18, -60]], r, 3);
    g.fill();
    g.stroke();
    // three tiers of cut green paper
    const tiers = [
      { y: -50, w: 170, h: 170 },
      { y: -170, w: 140, h: 150 },
      { y: -280, w: 105, h: 140 },
    ];
    const r2 = rng(9);
    for (const t of tiers) {
      const n = 6;
      const poly = [[0, t.y - t.h], [t.w / 2, t.y]];
      for (let k = 1; k < n; k++) poly.push([t.w / 2 - (t.w * k) / n, t.y - (k % 2 ? 14 : 0)]);
      poly.push([-t.w / 2, t.y]);
      g.fillStyle = C.pine;
      wob(g, poly, r2, 3);
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = C.pineDark;
      g.fillRect(8, t.y - t.h, t.w, t.h + 10);
      g.restore();
      wob(g, poly, rng(9 + t.y), 3);
      g.lineWidth = 3;
      g.stroke();
      // snow on the tier's shoulders
      g.fillStyle = '#fff';
      g.strokeStyle = LINE;
      g.lineWidth = 2;
      g.beginPath();
      const sy = t.y - t.h * 0.42;
      g.moveTo(-t.w * 0.26, sy + 10);
      g.quadraticCurveTo(-t.w * 0.12, sy - 8, 0, sy - 4);
      g.quadraticCurveTo(t.w * 0.12, sy - 10, t.w * 0.24, sy + 8);
      g.quadraticCurveTo(0, sy + 2, -t.w * 0.26, sy + 10);
      g.fill();
      g.stroke();
      g.strokeStyle = INK;
    }
    // toys
    if (stage >= 9) {
      const toys = [[-55, -80, C.cranberry], [40, -95, C.tangerine], [-30, -205, C.lav], [35, -215, C.cranberry], [-5, -300, C.tangerine], [62, -70, C.lav], [-70, -60, C.tangerine]];
      for (const [x, y, col] of toys) {
        g.strokeStyle = INK;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(x, y - 18);
        g.lineTo(x, y - 9);
        g.stroke();
        g.beginPath();
        g.arc(x, y, 10, 0, Math.PI * 2);
        g.fillStyle = col;
        g.fill();
        g.lineWidth = 2.4;
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.8)';
        g.beginPath();
        g.arc(x - 3.5, y - 3.5, 2.6, 0, Math.PI * 2);
        g.fill();
      }
    }
    // lights on a drooping string
    if (stage >= 10) {
      const lines = [[-80, -60, 80, -110], [-65, -175, 62, -215], [-48, -285, 45, -320]];
      const cols = [C.tangerine, C.cranberry, C.lav, C.star];
      let i = 0;
      for (const [x0, y0, x1, y1] of lines) {
        g.strokeStyle = INK;
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(x0, y0);
        g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 20, x1, y1);
        g.stroke();
        for (let k = 1; k < 6; k++) {
          const t = k / 6;
          const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * ((x0 + x1) / 2) + t * t * x1;
          const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * ((y0 + y1) / 2 + 20) + t * t * y1;
          const on = stage >= 12 ? Math.sin(time * 4 - i * 0.7) > -0.2 : Math.sin(time * 1.6 + i * 2.1) > -0.4;
          g.fillStyle = on ? cols[i % 4] : '#ece9e3';
          g.beginPath();
          g.ellipse(x, y + 5, 4.5, 6.5, 0, 0, Math.PI * 2);
          g.fill();
          g.lineWidth = 1.6;
          g.stroke();
          i++;
        }
      }
      // star
      const sy = -440;
      if (stage >= 12) {
        const p = 0.5 + 0.5 * Math.sin(time * 2.4);
        g.strokeStyle = C.star;
        g.lineWidth = 3;
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4 + 0.2;
          g.beginPath();
          g.moveTo(Math.cos(a) * 30, sy + Math.sin(a) * 30);
          g.lineTo(Math.cos(a) * (40 + p * 12), sy + Math.sin(a) * (40 + p * 12));
          g.stroke();
        }
      }
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const rr = k % 2 ? 11 : 25;
        g.lineTo(Math.cos(a) * rr, sy + Math.sin(a) * rr);
      }
      g.closePath();
      g.fillStyle = C.star;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.6;
      g.stroke();
    }
    g.restore();
  }

  function drawMandarins(canvas) {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.lineWidth = 2.2;
    g.strokeStyle = INK;
    const one = (x, y, r, peeled) => {
      g.beginPath();
      g.ellipse(x, y, r, r * 0.86, 0, 0, Math.PI * 2);
      g.fillStyle = peeled ? '#f2a85c' : C.tangerine;
      g.fill();
      g.stroke();
      if (peeled) {
        g.lineWidth = 1.2;
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.78);
          g.stroke();
        }
        // peel petals around it
        g.lineWidth = 2;
        for (const a of [2.6, 3.5, 0.2]) {
          g.beginPath();
          g.ellipse(x + Math.cos(a) * r * 1.35, y + 10 + Math.sin(a) * r * 0.3, r * 0.5, r * 0.22, a, 0, Math.PI * 2);
          g.fillStyle = C.tangerine;
          g.fill();
          g.stroke();
        }
      } else {
        g.beginPath();
        g.ellipse(x + 3, y - r * 0.86 - 2, 7, 3.5, -0.5, 0, Math.PI * 2);
        g.fillStyle = C.pine;
        g.fill();
        g.lineWidth = 1.6;
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.6)';
        g.beginPath();
        g.arc(x - r * 0.35, y - r * 0.3, 3, 0, Math.PI * 2);
        g.fill();
      }
      g.lineWidth = 2.2;
    };
    one(52, 70, 30, false);
    one(104, 82, 26, false);
    one(152, 84, 24, true);
  }

  /** The pile under the fir: two plain boxes and the live one (cranberry), twitching now and then. */
  class GiftPile {
    constructor(canvas) {
      this.c = canvas;
      this.rig = new window.GiftRig({ scale: 1.25, seed: 31 });
      this.rig.legSpread = 0;
      this.rig.lift = 4;
      this.twitch = 0;
      this.next = 2.5;
      this.time = 0;
      this.hidden = false;
    }
    step(dt) {
      this.time += dt;
      const g = this.c.getContext('2d');
      const W = this.c.width;
      const H = this.c.height;
      g.clearRect(0, 0, W, H);
      const box = (x, w, h, col, rib, seed) => {
        const r = rng(seed);
        g.lineWidth = 2.6;
        g.strokeStyle = INK;
        g.fillStyle = col;
        wob(g, [[x, H - 14], [x + w, H - 14], [x + w, H - 14 - h], [x, H - 14 - h]], r, 3);
        g.fill();
        g.stroke();
        g.fillStyle = rib;
        g.fillRect(x + w / 2 - 6, H - 14 - h, 12, h);
        g.strokeRect(x + w / 2 - 6, H - 14 - h, 12, h);
        g.beginPath();
        g.ellipse(x + w / 2 - 12, H - 20 - h, 12, 7, -0.4, 0, Math.PI * 2);
        g.ellipse(x + w / 2 + 12, H - 20 - h, 12, 7, 0.4, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      };
      box(20, 120, 90, C.pine, C.tangerine, 3);
      box(260, 130, 70, C.cream, C.cranberry, 4);
      if (this.hidden) return;
      // the live one
      this.next -= dt;
      if (this.next <= 0) {
        this.twitch = 1.1;
        this.next = 4 + Math.random() * 4;
      }
      const r = this.rig;
      r.x = 205 / 1.25;
      r.y = (H - 12) / 1.25;
      if (this.twitch > 0) {
        this.twitch -= dt;
        const k = Math.sin(Math.PI * Math.min(1, (1.1 - this.twitch) / 1.1));
        r.legSpread = 0.32 * k;
        r.tremble = k > 0.5 ? 0.6 : 0;
        r.lid = 0.35 * k;
        r.eyes = k;
      } else {
        r.legSpread = 0;
        r.tremble = 0;
        r.lid = 0;
        r.eyes = 0;
      }
      r.plantAll();
      r.update(dt);
      r.draw(g);
    }
  }

  /** The ring chain across the top: catenaries between taped anchors; bulbs from stage 6. */
  function drawChain(svg, width, stage, compact) {
    const H = compact ? 60 : 90;
    svg.setAttribute('viewBox', `0 0 ${width} ${H}`);
    svg.style.height = H + 'px';
    const anchors = compact ? [0.03, 0.5, 0.97] : [0.02, 0.36, 0.68, 0.98];
    const sag = compact ? 30 : 48;
    const cols = [C.tangerine, C.pine, C.cranberry, C.lav];
    let out = '';
    let ring = 0;
    for (let a = 0; a < anchors.length - 1; a++) {
      const x0 = anchors[a] * width;
      const x1 = anchors[a + 1] * width;
      const n = Math.max(6, Math.round((x1 - x0) / 15));
      let prev = null;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const x = x0 + (x1 - x0) * t;
        const y = 8 + sag * 4 * t * (1 - t);
        if (prev) {
          const ang = (Math.atan2(y - prev[1], x - prev[0]) * 180) / Math.PI;
          const mx = (x + prev[0]) / 2;
          const my = (y + prev[1]) / 2;
          const flat = ring % 2 === 0;
          out += `<ellipse cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" rx="${flat ? 9 : 8}" ry="${flat ? 5 : 2.6}" transform="rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})" fill="${flat ? cols[ring % 4] : 'none'}" stroke="${flat ? INK : cols[(ring + 1) % 4]}" stroke-width="${flat ? 1.3 : 3}"/>`;
          if (!flat) out += `<ellipse cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" rx="9.5" ry="4" transform="rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})" fill="none" stroke="${INK}" stroke-width="0.9" opacity="0.8"/>`;
          if (stage >= 9 && ring % 3 === 1) {
            const delay = stage >= 12 ? (ring * 0.09).toFixed(2) : ((ring * 0.73) % 2.8).toFixed(2);
            out += `<g class="bulb" style="animation-delay:${delay}s"><rect x="${(mx - 2.5).toFixed(1)}" y="${(my + 3).toFixed(1)}" width="5" height="4" fill="${INK}"/><ellipse cx="${mx.toFixed(1)}" cy="${(my + 12).toFixed(1)}" rx="4.2" ry="6" fill="${cols[(ring / 3) % 4 | 0]}" stroke="${INK}" stroke-width="1.3"/></g>`;
          }
          ring++;
        }
        prev = [x, y];
      }
    }
    for (const a of anchors) out += `<rect x="${(a * width - 11).toFixed(1)}" y="0" width="22" height="12" fill="rgba(255,250,228,0.85)" stroke="${LINE}" transform="rotate(-8 ${a * width} 6)"/>`;
    svg.innerHTML = out;
  }

  function drawDrift(svg, stage) {
    const h = stage >= 12 ? 1 : stage >= 10 ? 0.7 : 0.4;
    const r = rng(77);
    let d = `M0,100 L0,${100 - 60 * h}`;
    const n = 14;
    for (let k = 1; k <= n; k++) {
      const x = (k / n) * 1000;
      const y = 100 - h * (45 + r() * 35) * (k > 9 && k < 14 ? 1.15 : 1);
      d += ` Q${(x - 1000 / n / 2).toFixed(0)},${(y - 18 * h).toFixed(0)} ${x.toFixed(0)},${y.toFixed(0)}`;
    }
    d += ' L1000,100 Z';
    svg.setAttribute('viewBox', '0 0 1000 100');
    svg.innerHTML = `<path d="${d}" fill="#fff" stroke="${LINE}" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`;
  }

  function drawTitleSnow(svg) {
    const r = rng(4);
    svg.setAttribute('viewBox', '0 0 100 14');
    let s = '';
    for (const x of [3, 14, 24, 31, 44, 52, 63, 71, 82, 92]) {
      const w = 3 + r() * 4;
      s += `<path d="M${x - w / 2},12 Q${x - w / 2},${4 + r() * 3} ${x},${3 + r() * 3} Q${x + w / 2},${4 + r() * 3} ${x + w / 2},12 Z" fill="#fff" stroke="${LINE}" stroke-width="0.8" vector-effect="non-scaling-stroke"/>`;
    }
    svg.innerHTML = s;
  }

  function drawSerpentine(svg, w, h) {
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const curl = (x, y, s, col, dir) => {
      let d = `M${x},${y}`;
      for (let k = 1; k < 40; k++) {
        const t = k / 40;
        const a = t * Math.PI * 5 * dir;
        const rr = s * (1 - t * 0.7);
        d += ` L${(x + t * s * 2.4 * dir + Math.cos(a) * rr * 0.4).toFixed(1)},${(y + t * s * 1.1 + Math.sin(a) * rr * 0.4).toFixed(1)}`;
      }
      return `<path d="${d}" fill="none" stroke="${col}" stroke-width="3" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${INK}" stroke-width="0.7" opacity="0.6"/>`;
    };
    svg.innerHTML = curl(w * 0.27, h * 0.36, 34, C.tangerine, 1) + curl(w * 0.73, h * 0.34, 30, C.cranberry, -1) + curl(w * 0.31, h * 0.44, 22, C.lav, 1);
  }

  /** The player's Матия on the mock: a sketchy kid like the template's. */
  function drawMatia(canvas, time) {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.save();
    g.translate(64, 180);
    const b = Math.sin(time * 2.2) * 1.5;
    g.lineWidth = 2.4;
    g.strokeStyle = INK;
    g.lineJoin = 'round';
    g.fillStyle = '#3b3d4a';
    g.fillRect(-16, -48, 13, 46);
    g.fillRect(3, -48, 13, 46);
    g.strokeRect(-16, -48, 13, 46);
    g.strokeRect(3, -48, 13, 46);
    g.fillStyle = '#fff';
    g.beginPath();
    g.rect(-22, -96 + b, 44, 52);
    g.fill();
    g.stroke();
    g.fillStyle = C.cranberry;
    g.fillRect(-6, -80 + b, 12, 8);
    g.beginPath();
    g.arc(0, -126 + b, 30, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.stroke();
    g.beginPath();
    for (let k = 0; k < 14; k++) {
      const a = Math.PI + (k / 13) * Math.PI;
      g.moveTo(Math.cos(a) * 26, -126 + b + Math.sin(a) * 26);
      g.quadraticCurveTo(Math.cos(a) * 40, -126 + b + Math.sin(a) * 38, Math.cos(a + 0.3) * 30, -126 + b + Math.sin(a + 0.3) * 32);
    }
    g.stroke();
    g.beginPath();
    g.arc(-10, -122 + b, 6, 0, Math.PI * 2);
    g.arc(12, -122 + b, 6, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(-4, -106 + b);
    g.quadraticCurveTo(2, -100 + b, 8, -107 + b);
    g.stroke();
    g.restore();
  }

  window.Paper = { drawTree, drawMandarins, GiftPile, drawChain, drawDrift, drawTitleSnow, drawSerpentine, drawMatia, COLORS: C };
})();

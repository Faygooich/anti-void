/*
 * Snow on a 2D page: one canvas, a fixed pool of flakes, no per-frame allocation. Flakes are flat
 * white paper discs with a thin grey edge (readable on the paper), every fifth a tiny cut flake.
 * Pauses when hidden; with reduced motion the flakes stand still.
 */
(function () {
  const COUNTS = { off: 0, first: 0, sparse: 5, steady: 24, heavy: 90 };

  class Snowfall {
    constructor(canvas, opts = {}) {
      this.c = canvas;
      this.g = canvas.getContext('2d');
      this.mode = 'off';
      this.flakes = [];
      this.groundAt = opts.groundAt ?? (() => this.h);
      this.first = null;
      this.onFirstLanded = opts.onFirstLanded ?? null;
      this.firstTarget = opts.firstTarget ?? null;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.phone = false;
      this.resize();
      new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
      for (let i = 0; i < COUNTS.heavy; i++) this.flakes.push(this.spawn(true));
    }

    resize() {
      const p = this.c.parentElement;
      if (!p || !this.c.isConnected) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      this.w = p.clientWidth;
      this.h = p.clientHeight;
      this.c.width = this.w * dpr;
      this.c.height = this.h * dpr;
      this.c.style.width = this.w + 'px';
      this.c.style.height = this.h + 'px';
      this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    spawn(anywhere) {
      const big = Math.random() < 0.2;
      return {
        x: Math.random() * (this.w || 800),
        y: anywhere ? Math.random() * (this.h || 600) : -10,
        r: big ? 3.2 + Math.random() * 1.6 : 1.4 + Math.random() * 1.8,
        cut: big,
        vy: 18 + Math.random() * 22,
        sway: 6 + Math.random() * 14,
        ph: Math.random() * 6.28,
        rot: Math.random() * 6.28,
      };
    }

    setMode(mode) {
      if (mode === this.mode) return;
      this.mode = mode;
      if (mode === 'first') this.dropFirst();
    }

    /** The first snowflake of the season: one per visit, it lands on the title and melts. */
    dropFirst() {
      const t = this.firstTarget?.();
      if (!t) return;
      this.first = { x: t.x - 120, y: -12, tx: t.x, ty: t.y, t: 0, melt: 0, landed: false };
    }

    step(dt, time) {
      const g = this.g;
      g.clearRect(0, 0, this.w, this.h);
      const n = Math.round(COUNTS[this.mode] * (this.phone ? 0.5 : 1));
      for (let i = 0; i < n; i++) {
        const f = this.flakes[i];
        if (!this.reduced) {
          f.y += f.vy * dt;
          f.ph += dt * 1.3;
          f.rot += dt * 0.6;
        }
        const x = f.x + Math.sin(f.ph) * f.sway;
        const ground = this.groundAt(x);
        if (f.y > ground) Object.assign(f, this.spawn(false));
        this.drawFlake(x, f.y, f.r, f.cut, f.rot);
      }
      const F = this.first;
      if (F) {
        if (!F.landed) {
          F.t += dt / 6.5;
          const k = Math.min(1, F.t);
          const x = F.x + (F.tx - F.x) * k + Math.sin(k * 9) * 26 * (1 - k);
          const y = F.y + (F.ty - F.y) * k;
          this.drawFlake(x, y, 4.2, true, k * 4);
          if (k >= 1) {
            F.landed = true;
            this.onFirstLanded?.();
          }
        } else {
          F.melt += dt / 2.6;
          const m = Math.min(1, F.melt);
          g.globalAlpha = 1 - m;
          this.drawFlake(F.tx, F.ty, 4.2 * (1 - m * 0.6), m < 0.4, 4);
          g.globalAlpha = 1;
          if (m >= 1) this.first = null;
        }
      }
    }

    drawFlake(x, y, r, cut, rot) {
      const g = this.g;
      if (cut) {
        g.save();
        g.translate(x, y);
        g.rotate(rot);
        g.strokeStyle = '#8f8c88';
        g.lineWidth = 1;
        g.beginPath();
        for (let a = 0; a < 3; a++) {
          const ang = (a * Math.PI) / 3;
          g.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
          g.lineTo(-Math.cos(ang) * r, -Math.sin(ang) * r);
        }
        g.stroke();
        g.restore();
        return;
      }
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.strokeStyle = 'rgba(143,140,136,0.55)';
      g.lineWidth = 0.8;
      g.stroke();
    }
  }

  window.Snowfall = Snowfall;
})();

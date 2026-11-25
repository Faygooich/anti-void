import { flakeArts, type FlakeArt } from './flakes';

/**
 * Snow falling behind the pages (home, menus): one canvas, a fixed pool of flakes stamped from the
 * pencil's little pictures (flakes.ts), no allocation per frame. Stops drawing while the tab is
 * hidden; with reduced motion (or the interface's animations off) the flakes stand still.
 */

interface Flake {
  x: number;
  y: number;
  art: number;
  scale: number;
  vy: number;
  /** Sideways per unit of fall: the slant. */
  drift: number;
  sway: number;
  phase: number;
  turn: number;
  spin: number;
}

export class Snowfall {
  private readonly g: CanvasRenderingContext2D;
  private readonly arts: FlakeArt[];
  /** The falling ones: only the round lumps (the author's pick), no cut flakes. */
  private readonly pick: number[];
  /**
   * Each flake's picture drawn once onto a little canvas (at 2x of its biggest size on screen): the
   * pictures are SVG with the pencil's filter, and a canvas re-renders an SVG, filter and all, at
   * every drawImage, which cost Firefox ~19 ms a frame with 90 flakes. Null until it has loaded.
   */
  private readonly images: (HTMLCanvasElement | null)[];
  private flakes: Flake[] = [];
  private count = 0;
  private w = 0;
  private h = 0;
  private raf = 0;
  private last = 0;
  private stillDrawn = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly still: () => boolean,
  ) {
    this.g = canvas.getContext('2d')!;
    this.arts = flakeArts();
    this.pick = this.arts.map((a, i) => (a.cut ? -1 : i)).filter((i) => i >= 0);
    this.images = this.arts.map(() => null);
    this.arts.forEach((a, i) => {
      const img = new Image();
      img.onload = () => {
        // the biggest a flake is drawn (scale up to 0.72), at 2x for a retina screen, rounded up
        const px = Math.max(2, Math.ceil(a.size * 0.72 * 2 * Math.min(2, window.devicePixelRatio || 1)));
        const c = document.createElement('canvas');
        c.width = px;
        c.height = px;
        c.getContext('2d')?.drawImage(img, 0, 0, px, px);
        this.images[i] = c;
        this.stillDrawn = false;
      };
      img.src = a.url;
    });
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.stillDrawn = false;
  }

  private spawn(anywhere: boolean): Flake {
    const art = this.pick[Math.floor(Math.random() * this.pick.length)]!;
    return {
      // they drift right as they fall: start further left so the left of the screen isn't bare
      x: Math.random() * (this.w + this.h * 0.4) - this.h * 0.4,
      y: anywhere ? Math.random() * this.h : -24,
      art,
      // small: the author found them too big at 0.75-1.25
      scale: 0.42 + Math.random() * 0.3,
      vy: 18 + Math.random() * 24,
      // a little side to side, not a swing
      sway: 2 + Math.random() * 4,
      phase: Math.random() * 6.28,
      turn: Math.random() * 6.28,
      spin: (Math.random() - 0.5) * 0.8,
      // a gentle slant, left to right (about 20° off the vertical, a little different for each)
      drift: 0.3 + Math.random() * 0.15,
    };
  }

  /** How many flakes are on the screen (0 stops it). */
  setCount(n: number): void {
    this.count = n;
    while (this.flakes.length < n) this.flakes.push(this.spawn(true));
    this.stillDrawn = false;
    if (n && !this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
    if (!n) this.g.clearRect(0, 0, this.w, this.h);
  }

  private frame = (now: number): void => {
    this.raf = 0;
    if (!this.count) return;
    this.raf = requestAnimationFrame(this.frame);
    if (document.hidden) {
      this.last = now;
      return;
    }
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const still = this.still();
    if (still && this.stillDrawn) return;
    this.g.clearRect(0, 0, this.w, this.h);
    for (let i = 0; i < this.count; i++) {
      const f = this.flakes[i]!;
      if (!still) {
        f.y += f.vy * dt;
        f.x += f.vy * f.drift * dt;
        f.phase += dt * 1.2;
        f.turn += f.spin * dt;
        if (f.y > this.h + 24 || f.x > this.w + 30) Object.assign(f, this.spawn(false));
      }
      const art = this.arts[f.art]!;
      const img = this.images[f.art];
      if (!img) continue;
      const s = art.size * f.scale;
      const x = f.x + Math.sin(f.phase) * f.sway;
      if (art.cut) {
        this.g.save();
        this.g.translate(x, f.y);
        this.g.rotate(f.turn);
        this.g.drawImage(img, -s / 2, -s / 2, s, s);
        this.g.restore();
      } else this.g.drawImage(img, x - s / 2, f.y - s / 2, s, s);
    }
    this.stillDrawn = still;
  };

  dispose(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.count = 0;
  }
}

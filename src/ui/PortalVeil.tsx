import { useEffect, useRef } from 'react';
import { paintBlinkie } from '../game/rendering/blinkie';
import { prefersReducedMotion } from './motion/spring';

/** What the app asks of the veil while a Blinkie carries you somewhere. */
export interface VeilControl {
  /** Covers the screen; `handle` is where you're going (its button shows while the room loads). */
  cover(handle: string): Promise<void>;
  /** Uncovers it again, from the middle outwards. */
  reveal(): Promise<void>;
}

/** Size of one dissolve cell, CSS pixels. Big enough to read as pixels, small enough to feel fine. */
const CELL = 18;
const COVER_MS = 520;
const REVEAL_MS = 640;
/** Cells this close to the moving edge glow in the accent colour — the "blink". */
const FRONT = 0.08;
/** Share of the order that comes from the distance to the centre; the rest is noise. */
const RADIAL = 0.6;
/** The destination's button shows while the veil is mostly up: it fades in over this part of it. */
const BADGE_FROM = 0.55;
const BADGE_TO = 0.95;
/** How much of the accent tints the veil's cells, the cells near the edge, and the edge itself. */
const TINT = { fill: 0.2, edge: 0.5, front: 1 };

const ease = (k: number) => (1 - Math.cos(Math.PI * k)) / 2;

/**
 * Pixel dissolve over the whole screen. Cells fill from the edges inwards with a little noise (an
 * eye closing, in pixels) and clear from the centre outwards. Lives above every screen, so it
 * stays in place while the game screen underneath is swapped for the next room.
 */
class Veil implements VeilControl {
  private readonly ctx: CanvasRenderingContext2D | null;
  private cols = 0;
  private rows = 0;
  private cell = CELL;
  private order = new Float32Array(0);
  private raf = 0;
  private level = 0;
  private badge: HTMLCanvasElement | null = null;
  private colors = { fill: '#d8daf0', edge: '#b4bbef', front: '#7482ee' };
  private run: { from: number; to: number; start: number; ms: number; done: () => void } | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
    addEventListener('resize', this.resize);
  }

  cover(handle: string): Promise<void> {
    this.badge = paintBlinkie(handle);
    this.readColors();
    if (this.level === 0) this.layout();
    return this.animate(1, COVER_MS);
  }

  reveal(): Promise<void> {
    return this.animate(0, REVEAL_MS);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this.resize);
    this.run?.done();
  }

  private readonly resize = () => {
    if (this.level > 0) {
      this.layout();
      this.draw();
    }
  };

  /** The page background tinted towards the accent: solid cells, so the pixels read against a white room. */
  private readColors(): void {
    const css = getComputedStyle(document.documentElement);
    const bg = hexRgb(css.getPropertyValue('--bg')) ?? [244, 243, 240];
    const accent = hexRgb(css.getPropertyValue('--accent')) ?? [116, 130, 238];
    const mix = (k: number) => `rgb(${bg.map((c, i) => Math.round(c + (accent[i]! - c) * k)).join(',')})`;
    this.colors = { fill: mix(TINT.fill), edge: mix(TINT.edge), front: mix(TINT.front) };
  }

  /** One threshold per cell: edges low (fill first), centre high (fill last, clear first). */
  private layout(): void {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.ceil(innerWidth * dpr);
    this.canvas.height = Math.ceil(innerHeight * dpr);
    this.cell = Math.round(CELL * dpr);
    this.cols = Math.ceil(this.canvas.width / this.cell);
    this.rows = Math.ceil(this.canvas.height / this.cell);
    this.order = new Float32Array(this.cols * this.rows);
    const cx = (this.cols - 1) / 2;
    const cy = (this.rows - 1) / 2;
    const far = Math.hypot(cx, cy) || 1;
    const raw = new Float32Array(this.order.length);
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const d = Math.hypot(x - cx, y - cy) / far;
        raw[y * this.cols + x] = RADIAL * (1 - d) + (1 - RADIAL) * Math.random();
      }
    }
    // By rank, not by value: at level p exactly a share p of the cells is filled, so the motion
    // is as steady as the easing — no empty start while only the far corners qualify.
    const byValue = [...raw.keys()].sort((a, b) => raw[a]! - raw[b]!);
    byValue.forEach((cell, rank) => (this.order[cell] = (rank + 1) / byValue.length));
  }

  private animate(to: number, ms: number): Promise<void> {
    cancelAnimationFrame(this.raf);
    this.run?.done(); // an interrupted run still settles its promise
    return new Promise((resolve) => {
      this.run = { from: this.level, to, start: performance.now(), ms: ms * Math.abs(to - this.level), done: resolve };
      this.canvas.dataset.active = 'true';
      const step = (now: number) => {
        const r = this.run;
        if (!r) return;
        const k = r.ms > 0 ? Math.min(1, (now - r.start) / r.ms) : 1;
        this.level = r.from + (r.to - r.from) * ease(k);
        if (k >= 1) {
          this.level = r.to;
          this.run = null;
          r.done();
        }
        this.draw();
        if (this.run) this.raf = requestAnimationFrame(step);
        else if (this.level === 0) delete this.canvas.dataset.active;
      };
      this.raf = requestAnimationFrame(step);
    });
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { width: W, height: H } = this.canvas;
    ctx.clearRect(0, 0, W, H);
    if (this.level <= 0) return;
    if (prefersReducedMotion()) {
      ctx.globalAlpha = this.level;
      ctx.fillStyle = this.colors.fill;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    } else {
      const level = this.level;
      const c = this.cell;
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          const t = this.order[y * this.cols + x]!;
          if (t > level) continue;
          const edge = level < 1 ? level - t : 1;
          ctx.fillStyle = edge < FRONT * 0.5 ? this.colors.front : edge < FRONT ? this.colors.edge : this.colors.fill;
          ctx.fillRect(x * c, y * c, c, c);
        }
      }
    }
    if (this.badge && this.level > BADGE_FROM) this.drawBadge(this.badge, Math.min(1, (this.level - BADGE_FROM) / (BADGE_TO - BADGE_FROM)));
  }

  /** The Blinkie you went through, big and crisp in the middle, while the next room loads. */
  private drawBadge(b: HTMLCanvasElement, alpha: number): void {
    const ctx = this.ctx!;
    const scale = Math.max(2, Math.floor(Math.min(this.canvas.width / b.width / 3, 6)));
    const w = b.width * scale;
    const h = b.height * scale;
    ctx.globalAlpha = ease(alpha);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(b, Math.round((this.canvas.width - w) / 2), Math.round((this.canvas.height - h) / 2), w, h);
    ctx.globalAlpha = 1;
  }
}

function hexRgb(value: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mounted once at the top of the app; hands its control to `register` for the controller to use. */
export function PortalVeil(props: { register(veil: VeilControl | null): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { register } = props;
  useEffect(() => {
    const veil = new Veil(ref.current!);
    register(veil);
    return () => {
      register(null);
      veil.dispose();
    };
  }, [register]);
  return <canvas ref={ref} className="portal-veil" aria-hidden />;
}

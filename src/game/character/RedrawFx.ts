import * as THREE from 'three';
import { REDRAW } from '../../config/character';
import { penStroke } from '../../ui/sketch/handDrawn';
import { REDRAW_TIMES, redrawDuration, redrawFrame } from './redrawTimeline';

/** A part of the figure as a box in the figure's own plane (the billboard's units). */
export interface PartRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What the drawing needs from the Матия it draws over. */
export interface RedrawHost {
  /**
   * The parts as they stand now, in the order the pen goes round them, in the units of the figure's
   * own plane times `unit()` (so the old and the new Матия, of other heights, measure alike).
   */
  rects(): PartRect[];
  /** The whole figure's outline (her parts merged), loops of points in the units of `rects`. */
  outline(): [number, number][][];
  /**
   * The pictures are in: before the swap the new one's (so she is not put on as grey placeholders),
   * after it every shown part's.
   */
  ready(): boolean;
  /** What one unit of the plane the canvas lies in measures, now (the Матия's height setting). */
  unit(): number;
  /** The figure, how see-through. */
  setAlpha(alpha: number): void;
  /** Puts the new Матия in place of the old one. */
  swap(): void;
}

/** Canvas pixels per unit of the figure's height. */
const PX = 512;
/** Room round the figure for the pen's wobble, in units of the figure's height. */
const MARGIN = 0.12;

interface Stroke {
  /** Built in canvas pixels for the current frame of the canvas. */
  path: Path2D;
  length: number;
}

/**
 * «Перерисовка»: draws the pen over a Матия on a canvas laid in her own plane, so it turns, flips
 * and scales with her. One at a time; `finish` ends it at once (the next Матия is put on at once).
 */
export class RedrawFx {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private t = 0;
  private running = false;
  private swapped = false;
  /** The new one's outline is taken (the frame after the swap, once she is posed). */
  private outlined = false;
  /** How long the pen has waited for the new one's pictures, s. */
  private waited = 0;
  /** The line's thickness in the units of `rects`, the same all the way through (the canvas is refitted). */
  private lineSize = 0;
  private host: RedrawHost | null = null;
  private color: string = REDRAW.defaultColor;
  private width: number = REDRAW.width.default;
  private seed = 0;
  /** The box the canvas covers, in figure units. */
  private box: PartRect = { x0: 0, y0: 0, x1: 1, y1: 1 };
  private oldRects: PartRect[] = [];
  private newRects: PartRect[] = [];
  /** The new Матия's outline, taken when she is put on. */
  private newOutline: [number, number][][] = [];
  private scribble: Stroke | null = null;
  private sketch: Stroke[] = [];

  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      // In the figure's own plane (put in front of it, the tilted camera would see the lines slip
      // below her), drawn over her parts whatever their depth.
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide }),
    );
    this.mesh.renderOrder = 10_000;
    this.mesh.visible = false;
  }

  get active(): boolean {
    return this.running;
  }

  /** Starts drawing the old Матия out and the new one in, in the new one's pen. */
  start(host: RedrawHost, pen: { color: string; width: number }): void {
    if (this.running) this.finish();
    this.host = host;
    this.color = pen.color;
    this.width = pen.width;
    this.seed = (Math.random() * 1e9) | 0;
    this.t = 0;
    this.running = true;
    this.swapped = false;
    this.outlined = false;
    this.waited = 0;
    this.oldRects = host.rects();
    const tall = this.oldRects.length ? Math.max(...this.oldRects.map((r) => r.y1)) - Math.min(...this.oldRects.map((r) => r.y0)) : 1;
    this.lineSize = tall * REDRAW.lineShare * this.width;
    this.newRects = [];
    this.newOutline = [];
    this.fit(this.oldRects);
    this.mesh.visible = true;
    this.draw();
  }

  /** Drops the drawing without putting the new one on (the Матия was changed some other way). */
  cancel(): void {
    if (!this.running) return;
    this.host?.setAlpha(1);
    this.stop();
  }

  /** Ends the drawing now: the new Матия in place, whole, no lines. */
  finish(): void {
    if (!this.running) return;
    if (!this.swapped) this.host?.swap();
    this.host?.setAlpha(1);
    this.stop();
  }

  update(dt: number): void {
    if (!this.running) return;
    if (this.swapped && !this.outlined) {
      // Her pose comes with the frame after the swap: the outline is taken then.
      this.outlined = true;
      this.newRects = this.host!.rects();
      this.newOutline = this.host!.outline();
      this.fit([...this.oldRects, ...this.newRects]);
    }
    // The old one stays under the scribble until the new one's pictures are in.
    const hold = !this.swapped && this.t + dt >= REDRAW_TIMES.oldFadeFrom && !this.host!.ready() && this.waited < REDRAW.waitPictures;
    if (hold) {
      this.waited += dt;
      this.t = Math.max(this.t, REDRAW_TIMES.oldFadeFrom);
      this.draw();
      return;
    }
    this.t += dt;
    if (!this.swapped && redrawFrame(this.t, this.lines).swapped) {
      this.swapped = true;
      this.host!.swap();
      // The new one's height setting scales the plane the canvas lies in: the canvas keeps its size.
      this.fit(this.oldRects);
      this.draw();
      return;
    }
    // While the line is out, it follows her as she moves. The number of lines stays: a piece that
    // came off or joined her meanwhile keeps its last place.
    if (this.swapped && redrawFrame(this.t, this.lines).sketchAlpha > 0) {
      const now = this.host!.outline();
      if (now.length) {
        this.newOutline = this.newOutline.map((old, i) => now[i] ?? old);
        this.buildSketch();
      }
    }
    if (this.t >= redrawDuration(this.lines)) {
      this.host?.setAlpha(1);
      this.stop();
      return;
    }
    this.draw();
  }

  dispose(): void {
    this.stop();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
    this.mesh.removeFromParent();
  }

  /** Sketch lines: one round the new Матия's outline (more if she is in pieces). Before the swap: one. */
  private get lines(): number {
    return this.swapped ? Math.max(1, this.newOutline.length) : 1;
  }

  private stop(): void {
    this.running = false;
    this.host = null;
    this.scribble = null;
    this.sketch = [];
    this.mesh.visible = false;
  }

  /** Lays the canvas over `rects` (with room round them) and builds the lines for it. */
  private fit(rects: PartRect[]): void {
    const all = rects.length ? rects : [{ x0: -0.25, y0: 0, x1: 0.25, y1: 1 }];
    const x0 = Math.min(...all.map((r) => r.x0));
    const x1 = Math.max(...all.map((r) => r.x1));
    const y0 = Math.min(...all.map((r) => r.y0));
    const y1 = Math.max(...all.map((r) => r.y1));
    const h = Math.max(0.05, y1 - y0);
    const m = h * MARGIN;
    this.box = { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
    const b = this.box;
    this.canvas.width = Math.max(8, Math.ceil(((b.x1 - b.x0) / h) * PX));
    this.canvas.height = Math.max(8, Math.ceil(((b.y1 - b.y0) / h) * PX));
    this.texture.dispose();
    this.texture.needsUpdate = true;
    const u = this.host?.unit() ?? 1;
    this.mesh.scale.set((b.x1 - b.x0) / u, (b.y1 - b.y0) / u, 1);
    this.mesh.position.x = (b.x0 + b.x1) / 2 / u;
    this.mesh.position.y = (b.y0 + b.y1) / 2 / u;
    this.build();
  }

  /** A point of the figure in canvas pixels. */
  private px(x: number, y: number): [number, number] {
    const b = this.box;
    return [((x - b.x0) / (b.x1 - b.x0)) * this.canvas.width, ((b.y1 - y) / (b.y1 - b.y0)) * this.canvas.height];
  }

  private build(): void {
    // The scribble: one quick zigzag down the old figure, uneven the way a hand crosses out:
    // swings of different widths, some past the edge, some short, slanting up or down.
    const old = this.oldRects.length ? this.oldRects : [this.box];
    const ox0 = Math.min(...old.map((r) => r.x0));
    const ox1 = Math.max(...old.map((r) => r.x1));
    const oy0 = Math.min(...old.map((r) => r.y0));
    const oy1 = Math.max(...old.map((r) => r.y1));
    const rnd = rng(this.seed);
    const w = ox1 - ox0;
    const h = oy1 - oy0;
    const turns = 9 + Math.floor(rnd() * 3);
    const zig: [number, number][] = [];
    for (let i = 0; i < turns; i++) {
      const y = oy1 - h * ((i + 0.25 + (rnd() - 0.5) * 0.5) / turns);
      const reach = w * (-0.08 + rnd() * 0.3);
      const x = i % 2 ? ox1 - reach : ox0 + reach;
      zig.push(this.px(x, y + (i % 2 ? 1 : -1) * h * (0.01 + rnd() * 0.035)));
    }
    this.scribble = stroke(penStroke(zig, this.seed), zig);
    this.buildSketch();
  }

  private buildSketch(): void {
    // The sketch: one pen line round the new Матия's whole outline, from the top of her head.
    this.sketch = this.newOutline.map((loop, i) => {
      const pts = loop.map(([x, y]) => this.px(x, y));
      return stroke(penStroke(pts, this.seed + i + 1), pts);
    });
  }

  private draw(): void {
    const f = redrawFrame(this.t, this.lines);
    this.host?.setAlpha(f.figureAlpha);
    const c = this.ctx;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const line = (this.lineSize / (this.box.y1 - this.box.y0)) * this.canvas.height;
    const pen = (s: Stroke, progress: number, alpha: number) => {
      if (progress <= 0 || alpha <= 0) return;
      c.globalAlpha = alpha;
      c.strokeStyle = this.color;
      c.lineWidth = line;
      c.setLineDash([s.length, s.length]);
      c.lineDashOffset = s.length * (1 - progress);
      c.stroke(s.path);
    };
    if (this.scribble) pen(this.scribble, f.scribble, f.scribbleAlpha);
    if (f.swapped && this.outlined) this.sketch.forEach((s, i) => pen(s, f.sketch[i] ?? 0, f.sketchAlpha));
    c.globalAlpha = 1;
    this.texture.needsUpdate = true;
  }
}

/** mulberry32: the scribble's own small randomness, the same for the same seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A pen line and about how long it is (the polyline under its small wobble), for the dash. */
function stroke(d: string, pts: readonly (readonly [number, number])[]): Stroke {
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return { path: new Path2D(d), length: length * 1.04 + 4 };
}

import { Store } from '../../utils/emitter';
import { brushWidth, type BrushId, type BrushSettings } from './brushes';
import { SnapshotHistory } from './history';
import { isBlank, Stabilizer, StrokePath, type Smoothing, type StrokePoint } from './stroke';

export interface DrawingState {
  canUndo: boolean;
  canRedo: boolean;
  /** Nothing drawn and no picture under it: the drawing is null. */
  empty: boolean;
}

/** Where the picture under the drawing sits, canvas px. */
interface Underlay {
  image: ImageBitmap;
  x: number;
  y: number;
  w: number;
  h: number;
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function context(c: HTMLCanvasElement): CanvasRenderingContext2D {
  return c.getContext('2d', { willReadFrequently: true })!;
}

/**
 * One drawing: a picture laid under it (if any) and the paint over it, at the size it is saved
 * in. A stroke goes onto a layer of its own first and joins the paint when the pointer lifts, so a
 * stroke is one step of the history. The history (in memory only) keeps snapshots of the paint.
 */
export class DrawingDoc {
  readonly state = new Store<DrawingState>({ canUndo: false, canRedo: false, empty: true });
  private readonly art: HTMLCanvasElement;
  private readonly stroke: HTMLCanvasElement;
  private readonly history = new SnapshotHistory<ImageData>();
  private underlay: Underlay | null = null;
  private view: HTMLCanvasElement | null = null;
  private frame = 0;
  /** The last sample drawn of the stroke under way. */
  private lastSample: StrokePoint | null = null;
  private current: { brush: BrushId; settings: BrushSettings; stabilizer: Stabilizer; path: StrokePath } | null = null;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.art = canvas(width, height);
    this.stroke = canvas(width, height);
  }

  /** The canvas on screen that shows the drawing. */
  attach(view: HTMLCanvasElement | null): void {
    this.view = view;
    this.render();
  }

  get drawing(): boolean {
    return !!this.current;
  }

  /** A stroke starts. `rope` is how long the strong smoothing's rope is, canvas px. */
  begin(pt: StrokePoint, brush: BrushId, settings: BrushSettings, smoothing: Smoothing, rope: number): void {
    this.current = { brush, settings, stabilizer: new Stabilizer(smoothing, rope), path: new StrokePath(smoothing !== 'off') };
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    this.lastSample = null;
    this.paint(this.current.path.add(this.current.stabilizer.start(pt)));
  }

  move(pts: readonly StrokePoint[]): void {
    const cur = this.current;
    if (!cur) return;
    for (const pt of pts) {
      const at = cur.stabilizer.add(pt);
      if (at) this.paint(cur.path.add(at));
    }
  }

  /** The pointer lifted: the stroke becomes part of the drawing (one undo step). */
  end(pt: StrokePoint | null): void {
    const cur = this.current;
    if (!cur) return;
    const last = pt && cur.stabilizer.finish(pt);
    if (last) this.paint(cur.path.add(last));
    this.paint(cur.path.end());
    this.current = null;
    this.commit(() => this.applyStroke(context(this.art)));
    context(this.stroke).clearRect(0, 0, this.width, this.height);
  }

  /** The stroke is dropped (a second finger came down to zoom, say). */
  cancel(): void {
    if (!this.current) return;
    this.current = null;
    this.lastSample = null;
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    this.render();
  }

  /** Samples of the current stroke onto its layer, drawn from the previous one. */
  private paint(samples: StrokePoint[]): void {
    const cur = this.current;
    if (!cur || !samples.length) return;
    const g = context(this.stroke);
    g.fillStyle = g.strokeStyle = cur.settings.color;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    let from = this.lastSample;
    for (const s of samples) {
      const w = brushWidth(cur.brush, cur.settings.size, s.p);
      if (!from) {
        g.beginPath();
        g.arc(s.x, s.y, w / 2, 0, Math.PI * 2);
        g.fill();
      } else {
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(from.x, from.y);
        g.lineTo(s.x, s.y);
        g.stroke();
      }
      from = s;
    }
    this.lastSample = from;
    this.schedule();
  }

  /** The stroke's layer onto `g` as the brush lays it down. */
  private applyStroke(g: CanvasRenderingContext2D): void {
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.drawImage(this.stroke, 0, 0);
    this.lastSample = null;
  }

  /** A change to the paint, as one step of the history. */
  private commit(change: () => void): void {
    const g = context(this.art);
    this.history.push(g.getImageData(0, 0, this.width, this.height));
    change();
    this.changed();
  }

  undo(): boolean {
    return this.swap(this.history.undo.bind(this.history));
  }

  redo(): boolean {
    return this.swap(this.history.redo.bind(this.history));
  }

  private swap(step: (current: ImageData) => ImageData | null): boolean {
    if (this.current) return false;
    const g = context(this.art);
    const next = step(g.getImageData(0, 0, this.width, this.height));
    if (!next) return false;
    g.putImageData(next, 0, 0);
    this.changed();
    return true;
  }

  /** Wipes the paint — a step that Ctrl+Z brings back. */
  clear(): void {
    if (this.current || this.paintBlank()) return;
    this.commit(() => context(this.art).clearRect(0, 0, this.width, this.height));
  }

  /** Back to a clean sheet, history and picture too (after the drawing was sent). */
  reset(): void {
    this.current = null;
    this.lastSample = null;
    context(this.art).clearRect(0, 0, this.width, this.height);
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    this.history.reset();
    this.setUnderlay(null);
    this.changed();
  }

  /** A picture under the drawing, fitted inside the canvas; null takes it away. */
  setUnderlay(image: ImageBitmap | null): void {
    this.underlay?.image.close();
    if (!image) {
      this.underlay = null;
    } else {
      const k = Math.min(this.width / image.width, this.height / image.height);
      const w = image.width * k;
      const h = image.height * k;
      this.underlay = { image, x: (this.width - w) / 2, y: (this.height - h) / 2, w, h };
    }
    this.changed();
  }

  private paintBlank(): boolean {
    return isBlank(context(this.art).getImageData(0, 0, this.width, this.height).data);
  }

  isEmpty(): boolean {
    return !this.underlay && this.paintBlank();
  }

  private changed(): void {
    this.state.set({ canUndo: this.history.canUndo, canRedo: this.history.canRedo, empty: this.isEmpty() });
    this.render();
  }

  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  /** The picture, the paint and the stroke under way, all onto `g`. */
  private compose(g: CanvasRenderingContext2D, withStroke: boolean): void {
    g.clearRect(0, 0, this.width, this.height);
    const u = this.underlay;
    if (u) g.drawImage(u.image, u.x, u.y, u.w, u.h);
    g.drawImage(this.art, 0, 0);
    if (withStroke && this.current) this.applyStrokePreview(g);
  }

  private applyStrokePreview(g: CanvasRenderingContext2D): void {
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.drawImage(this.stroke, 0, 0);
  }

  render(): void {
    if (this.view) this.compose(this.view.getContext('2d')!, true);
  }

  /** The drawing as a PNG the size of the canvas, clear where nothing is; null when empty. */
  toBlob(): Promise<Blob | null> {
    if (this.isEmpty()) return Promise.resolve(null);
    const out = canvas(this.width, this.height);
    this.compose(out.getContext('2d')!, false);
    return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.underlay?.image.close();
    this.underlay = null;
    this.view = null;
  }
}

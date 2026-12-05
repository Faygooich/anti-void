import { MAX_SHEET_FRAMES } from '../../config/character';
import { Store } from '../../utils/emitter';
import { brushFlow, brushWidth, type BrushId, type ShapeFill, type ShapeKind, type ToolId } from './brushes';
import { hexToRgb, rgbToHex } from './color';
import { floodMask, grow } from './fill';
import { snapLine, squareUp } from './keys';
import { composeFrame, Scratch } from './compositor';
import { History, HISTORY_BUDGET_PC, HISTORY_BUDGET_SMALL, type Command } from './history';
import { BLEND_OP, DrawingModel, newId, newLayer, type LayerInfo } from './model';
import { isBlank, Stabilizer, StrokePath, type Smoothing, type StrokePoint } from './stroke';

export interface DrawingState {
  canUndo: boolean;
  canRedo: boolean;
  /** Nothing drawn and no picture under it: the drawing is null. */
  empty: boolean;
  /** Where the picture under the drawing is (canvas px) and how solid, or null without one. */
  picture: PictureRect | null;
  /** The layers, bottom to top, and the one painted on. */
  layers: readonly LayerInfo[];
  activeLayer: string;
  /** Nothing on the active layer (in this frame). */
  layerEmpty: boolean;
  /** Bumped on every change of pixels or layers (for thumbnails). */
  rev: number;
  /** The frames in order, and the one shown and painted on. */
  frames: readonly string[];
  activeFrame: string;
  /** The previous frame shows under this one, grey and faint (on screen only). */
  onion: boolean;
  /** The canvas's real pixels (they change with «Холст»). */
  width: number;
  height: number;
}

/** How many layers a drawing may have. */
export const LAYER_MAX = 8;
/** How many frames a drawing may have (as many as a sheet in the game). */
export { MAX_SHEET_FRAMES as FRAME_MAX } from '../../config/character';

export interface PictureRect {
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  /** False for pixel art: the picture is scaled without smoothing. */
  smooth: boolean;
}

/** Everything a stroke needs to know about the tool it is drawn with. */
export interface StrokeStyle {
  tool: ToolId;
  color: string;
  size: number;
  opacity: number;
  smoothing: Smoothing;
  /** How long the strong smoothing's rope is, canvas px. */
  rope: number;
  shape: ShapeKind;
  shapeFill: ShapeFill;
  /** The eraser takes whole pixels away (as the pixel pencil lays them), not soft round dabs. */
  pixelEraser?: boolean;
}

/** The picture under the drawing: where it sits (canvas px) and how solid it is. */
interface Underlay extends PictureRect {
  image: ImageBitmap;
}

/** A rectangle of canvas pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A small device gets half the memory for the history. */
const smallDevice = (): boolean =>
  (typeof navigator !== 'undefined' && ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4) ||
  (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);

/** A drawing taken out of one canvas to go into another of a different size (see `carry`, `adopt`). */
export interface DrawingCarry {
  width: number;
  height: number;
  /** Each frame's paint, its layers laid together, first to last. */
  arts: HTMLCanvasElement[];
  under: Underlay | null;
}

type Current =
  | { kind: 'brush'; style: StrokeStyle; brush: BrushId; stabilizer: Stabilizer; path: StrokePath }
  | { kind: 'drag'; style: StrokeStyle; from: StrokePoint; to: StrokePoint; constrain: boolean };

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
 * in. A stroke (or a shape, or a fill) goes onto a layer of its own at full strength first and
 * joins the paint at the tool's opacity when the pointer lifts — so a marker doesn't darken where
 * it crosses itself, and a stroke is one step of the history. The history (in memory only) keeps
 * snapshots of the paint and of where the picture was.
 */
export class DrawingDoc {
  readonly state: Store<DrawingState>;
  /** How many layers were ever made, for the next one's name. */
  private serial = 1;
  /** The layers and frames; each cel is a canvas the size of the drawing. */
  private model: DrawingModel<HTMLCanvasElement>;
  private scratch: Scratch;
  private readonly stroke: HTMLCanvasElement;
  /** The paint with an eraser stroke under way taken out of it, for the screen. */
  private readonly work: HTMLCanvasElement;
  private readonly history = new History({ budget: smallDevice() ? HISTORY_BUDGET_SMALL : HISTORY_BUDGET_PC, minSteps: 3, maxSteps: 300 });
  /** Where the stroke under way has painted, canvas px (for the history's patch). */
  private dirty: Rect | null = null;
  private underlay: Underlay | null = null;
  private view: HTMLCanvasElement | null = null;
  private frame = 0;
  private onion = false;
  /** A solid background put into the picture (white or black), or null. */
  private fill: string | null = null;
  /** The previous frame as it shows, kept until something changes (see onionOf). */
  private onionCache: { key: string; canvas: HTMLCanvasElement } | null = null;
  private current: Current | null = null;
  /** The last sample drawn of the stroke under way. */
  private lastSample: StrokePoint | null = null;
  /** How far along the path the soft brush's next dab is due, canvas px. */
  private dabDue = 0;
  /** Where the last hand-drawn stroke ended: Shift+click draws a straight one on from there. */
  private lastEnd: StrokePoint | null = null;

  /**
   * `width` × `height` are the canvas's real pixels; `unit` is how many of them make one pixel
   * of the size the editor talks in (brush sizes, the pixel pencil's grid) — the drawing is kept
   * at twice its shown size so it stays sharp when shown larger or on a dense screen.
   */
  /** The size the drawing started at, and its unit (see resize). */
  private readonly start: { w: number; h: number; unit: number };

  constructor(
    public width: number,
    public height: number,
    public unit = 1,
    /** A new layer's name by its number («Слой 2»). */
    private readonly layerName: (n: number) => string = (n) => `Layer ${n}`,
  ) {
    this.model = this.freshModel();
    this.state = new Store<DrawingState>({
      canUndo: false,
      canRedo: false,
      empty: true,
      picture: null,
      layers: this.model.layers,
      activeLayer: this.model.active.layer,
      layerEmpty: true,
      rev: 0,
      frames: this.model.frames,
      activeFrame: this.model.active.frame,
      onion: false,
      width,
      height,
    });
    this.scratch = new Scratch(width, height);
    this.stroke = canvas(width, height);
    this.work = canvas(width, height);
    this.start = { w: width, h: height, unit };
  }

  // ---- the canvas's size ----

  /**
   * The canvas becomes `w` × `h` px, every layer and frame with it: the drawing `stretch`ed to the
   * new size, or kept as it is and cut or given room around `anchor` (0…1 across, 0…1 down; ½ ½ =
   * the middle). Smaller than it started, a brush's size counts in whole pixels. One step.
   */
  resize(w: number, h: number, how: 'stretch' | 'crop', anchor: { x: number; y: number }): void {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    if (this.current || (w === this.width && h === this.height)) return;
    const from = { w: this.width, h: this.height, unit: this.unit, under: this.underlay };
    const kx = w / from.w;
    const ky = h / from.h;
    const dx = Math.round((w - from.w) * anchor.x);
    const dy = Math.round((h - from.h) * anchor.y);
    // A detailed drawing scales smoothly; a small one (pixel art) by whole pixels.
    const smooth = how === 'stretch' && Math.max(from.w, from.h) > 256 && Math.max(w, h) > 256;
    const old = this.model.snapshotCels();
    const made = new Map<HTMLCanvasElement, HTMLCanvasElement>();
    const next = new Map<string, HTMLCanvasElement>();
    for (const [k, c] of old) {
      let n = made.get(c);
      if (!n) {
        n = canvas(w, h);
        const g = context(n);
        g.imageSmoothingEnabled = smooth;
        g.imageSmoothingQuality = 'high';
        if (how === 'stretch') g.drawImage(c, 0, 0, w, h);
        else g.drawImage(c, dx, dy);
        made.set(c, n);
      }
      next.set(k, n);
    }
    const u = from.under;
    const under: Underlay | null = u && (how === 'stretch' ? { ...u, x: u.x * kx, y: u.y * ky, w: u.w * kx, h: u.h * ky } : { ...u, x: u.x + dx, y: u.y + dy });
    const to = { w, h, unit: Math.max(w, h) < Math.max(this.start.w, this.start.h) ? 1 : this.start.unit, under };
    const apply = (size: { w: number; h: number; unit: number; under: Underlay | null }, cels: ReadonlyMap<string, HTMLCanvasElement>) => {
      this.width = size.w;
      this.height = size.h;
      this.unit = size.unit;
      this.underlay = size.under;
      this.model.restoreCels(cels);
      for (const c of [this.stroke, this.work]) {
        c.width = size.w;
        c.height = size.h;
      }
      this.scratch = new Scratch(size.w, size.h);
      this.onionCache = null;
      this.lastEnd = null;
      if (this.view) {
        this.view.width = size.w;
        this.view.height = size.h;
      }
    };
    this.commitLayers({
      bytes: (from.w * from.h + w * h) * 4 * Math.max(1, made.size),
      redo: () => apply(to, next),
      undo: () => apply(from, old),
    });
  }

  private freshModel(): DrawingModel<HTMLCanvasElement> {
    return new DrawingModel<HTMLCanvasElement>(
      () => canvas(this.width, this.height),
      (c) => {
        const copy = canvas(this.width, this.height);
        context(copy).drawImage(c, 0, 0);
        return copy;
      },
      this.layerName(1),
    );
  }

  // ---- layers ----

  /** One step that changes the layers; `undo` and `redo` keep the active layer where it was then. */
  private commitLayers(cmd: { bytes?: number; undo(): void; redo(): void }, key: string | null = null): void {
    const before = { ...this.model.active };
    cmd.redo();
    const after = { ...this.model.active };
    this.history.push(
      {
        bytes: cmd.bytes ?? 256,
        undo: () => {
          cmd.undo();
          this.restoreActive(before);
        },
        redo: () => {
          cmd.redo();
          this.restoreActive(after);
        },
      },
      key,
    );
    this.changed();
  }

  /** Back to the layer and frame there were, as far as they still exist. */
  private restoreActive(a: { layer: string; frame: string }): void {
    this.model.active = {
      layer: this.model.layer(a.layer) ? a.layer : this.model.active.layer,
      frame: this.model.frames.includes(a.frame) ? a.frame : this.model.active.frame,
    };
  }

  /** A solid colour under the drawing, in the picture too; null = clear. Not a step of the history. */
  setBackground(fill: string | null): void {
    if (this.fill === fill) return;
    this.fill = fill;
    this.render();
  }

  // ---- frames ----

  get canAddFrame(): boolean {
    return this.model.frames.length < MAX_SHEET_FRAMES;
  }

  get frameCount(): number {
    return this.model.frames.length;
  }

  /** The frame shown and painted on from now (not a step of the history). */
  selectFrame(id: string): void {
    if (this.current || !this.model.frames.includes(id) || this.model.active.frame === id) return;
    this.model.active = { ...this.model.active, frame: id };
    this.history.breakRun();
    this.changed();
  }

  /** A clear frame right after the active one (`copy`: a copy of it), made active: one step. */
  addFrame(copy = false): void {
    if (this.current || !this.canAddFrame) return;
    const at = this.model.frames.indexOf(this.model.active.frame);
    let id: string | null = null;
    let removed: ReturnType<DrawingModel<HTMLCanvasElement>['removeFrame']> = null;
    this.commitLayers({
      redo: () => {
        if (removed) this.model.restoreFrame(removed);
        else if (copy) id = this.model.duplicateFrame(this.model.active.frame);
        else {
          id = newId('f');
          this.model.insertFrame(id, at + 1);
        }
        if (id) this.model.active = { ...this.model.active, frame: id };
      },
      undo: () => {
        if (id) removed = this.model.removeFrame(id);
      },
    });
  }

  /** Takes a frame away with its paint (never the last one): one step. */
  removeFrame(id: string): void {
    if (this.current || this.model.frames.length < 2 || !this.model.frames.includes(id)) return;
    let removed: ReturnType<DrawingModel<HTMLCanvasElement>['removeFrame']> = null;
    this.commitLayers({
      bytes: 1024,
      redo: () => {
        removed = this.model.removeFrame(id);
      },
      undo: () => {
        if (removed) this.model.restoreFrame(removed);
      },
    });
  }

  /** Puts a frame at `to` (0 = first): one step. */
  moveFrame(id: string, to: number): void {
    const from = this.model.frames.indexOf(id);
    const dest = Math.max(0, Math.min(this.model.frames.length - 1, to));
    if (this.current || from < 0 || from === dest) return;
    this.commitLayers({ redo: () => this.model.moveFrame(id, dest), undo: () => this.model.moveFrame(id, from) });
  }

  /** The previous frame under this one, or not: not a step of the history. */
  setOnion(on: boolean): void {
    if (this.onion === on) return;
    this.onion = on;
    this.changed();
  }

  /** Every frame as it shows (the picture under the drawing too), first to last. */
  frameCanvases(): HTMLCanvasElement[] {
    return this.model.frames.map((f) => {
      const out = canvas(this.width, this.height);
      this.compose(context(out), false, f);
      return out;
    });
  }

  /** The previous frame as it shows, grey (the onion skin), or null on the first frame. */
  private onionOf(frame: string): HTMLCanvasElement | null {
    const i = this.model.frames.indexOf(frame);
    if (!this.onion || i < 1) return null;
    const prev = this.model.frames[i - 1]!;
    const key = `${prev}:${this.state.get().rev}`;
    if (this.onionCache?.key === key) return this.onionCache.canvas;
    const c = this.onionCache?.canvas ?? canvas(this.width, this.height);
    const g = context(c);
    g.clearRect(0, 0, this.width, this.height);
    composeFrame(g, this.model, prev, this.scratch);
    this.onionCache = { key, canvas: c };
    return c;
  }

  get canAddLayer(): boolean {
    return this.model.layers.length < LAYER_MAX;
  }

  /** The layer painted on from now (not a step of the history). */
  selectLayer(id: string): void {
    if (this.current || !this.model.layer(id) || this.model.active.layer === id) return;
    this.model.active = { ...this.model.active, layer: id };
    this.history.breakRun();
    this.changed();
  }

  /** A clear layer right above the active one, made active: one step. */
  addLayer(): void {
    if (this.current || !this.canAddLayer) return;
    const info = newLayer(this.layerName(++this.serial));
    const index = this.model.layers.findIndex((l) => l.id === this.model.active.layer) + 1;
    let removed: ReturnType<DrawingModel<HTMLCanvasElement>['removeLayer']> = null;
    this.commitLayers({
      redo: () => {
        if (removed) this.model.restoreLayer(removed);
        else this.model.insertLayer(info, index);
        this.model.active = { ...this.model.active, layer: info.id };
      },
      undo: () => {
        removed = this.model.removeLayer(info.id);
      },
    });
  }

  /** Takes a layer away with its paint (never the last one): one step. */
  removeLayer(id: string): void {
    if (this.current || this.model.layers.length < 2 || !this.model.layer(id)) return;
    let removed: ReturnType<DrawingModel<HTMLCanvasElement>['removeLayer']> = null;
    this.commitLayers({
      bytes: 1024,
      redo: () => {
        removed = this.model.removeLayer(id);
      },
      undo: () => {
        if (removed) this.model.restoreLayer(removed);
      },
    });
  }

  /** A copy of the layer right above it, made active: one step. */
  duplicateLayer(id: string): void {
    const src = this.model.layer(id);
    if (this.current || !src || !this.canAddLayer) return;
    let info: LayerInfo | null = null;
    let removed: ReturnType<DrawingModel<HTMLCanvasElement>['removeLayer']> = null;
    this.commitLayers({
      redo: () => {
        if (removed) this.model.restoreLayer(removed);
        else info = this.model.duplicateLayer(id, `${src.name} 2`);
        if (info) this.model.active = { ...this.model.active, layer: info.id };
      },
      undo: () => {
        if (info) removed = this.model.removeLayer(info.id);
      },
    });
  }

  /** Puts a layer at `to` (0 = bottom): one step. */
  moveLayer(id: string, to: number): void {
    const from = this.model.layers.findIndex((l) => l.id === id);
    const dest = Math.max(0, Math.min(this.model.layers.length - 1, to));
    if (this.current || from < 0 || from === dest) return;
    this.commitLayers({ redo: () => this.model.moveLayer(id, dest), undo: () => this.model.moveLayer(id, from) });
  }

  /** Shows or hides a layer: not a step of the history (as in ibis). */
  setLayerVisible(id: string, visible: boolean): void {
    if (!this.model.layer(id)) return;
    this.model.setLayer(id, { visible });
    this.changed();
  }

  /** Name, opacity, blend mode or clipping of a layer: one step (a slider's run folds into one). */
  setLayerProps(id: string, props: Partial<Pick<LayerInfo, 'name' | 'opacity' | 'blend' | 'clip'>>): void {
    const l = this.model.layer(id);
    if (this.current || !l) return;
    const old: typeof props = {};
    for (const k of Object.keys(props) as (keyof typeof props)[]) (old as Record<string, unknown>)[k] = l[k];
    if (Object.keys(props).every((k) => (old as Record<string, unknown>)[k] === (props as Record<string, unknown>)[k])) return;
    // A folded run keeps its first «before» and must still land on the last value: redo reads it then.
    let to = props;
    const key = 'opacity' in props && Object.keys(props).length === 1 ? `layer-opacity:${id}` : null;
    const cmd: Command = {
      bytes: 64,
      undo: () => {
        const now = this.model.layer(id);
        if (now && 'opacity' in to) to = { ...to, opacity: now.opacity };
        this.model.setLayer(id, old);
      },
      redo: () => this.model.setLayer(id, to),
    };
    this.model.setLayer(id, props);
    this.history.push(cmd, key);
    this.changed();
  }

  /** The layer laid onto the one under it, as it shows, and taken away: one step. */
  mergeDown(id: string): void {
    const i = this.model.layers.findIndex((l) => l.id === id);
    if (this.current || i < 1) return;
    const upper = this.model.layers[i]!;
    const lower = this.model.layers[i - 1]!;
    // A clipped layer shows only over its base (the nearest unclipped layer below).
    let baseIdx = i;
    while (baseIdx > 0 && this.model.layers[baseIdx]!.clip) baseIdx--;
    const base = this.model.layers[baseIdx]!;
    const kept = new Map<string, HTMLCanvasElement | null>();
    for (const f of this.model.frames) kept.set(f, this.model.cel(lower.id, f));
    let removed: ReturnType<DrawingModel<HTMLCanvasElement>['removeLayer']> = null;
    const merged = new Map<string, HTMLCanvasElement | null>();
    let done = false;
    this.commitLayers({
      bytes: this.width * this.height * 4 * this.model.frames.length,
      redo: () => {
        if (!done) {
          for (const f of this.model.frames) {
            const up = this.model.cel(upper.id, f);
            if (!up || !upper.visible) {
              merged.set(f, this.model.cel(lower.id, f));
              continue;
            }
            const out = canvas(this.width, this.height);
            const g = context(out);
            const low = this.model.cel(lower.id, f);
            if (low) g.drawImage(low, 0, 0);
            let src: HTMLCanvasElement = up;
            if (upper.clip && base.id !== upper.id) {
              const baseCel = this.model.cel(base.id, f);
              src = canvas(this.width, this.height);
              const sg = context(src);
              sg.drawImage(up, 0, 0);
              sg.globalCompositeOperation = 'destination-in';
              if (baseCel) sg.drawImage(baseCel, 0, 0);
              else sg.clearRect(0, 0, this.width, this.height);
            }
            g.globalAlpha = upper.opacity;
            g.globalCompositeOperation = BLEND_OP[upper.blend];
            g.drawImage(src, 0, 0);
            // The lower layer keeps its own see-through parts: a blend mustn't paint where it was clear
            // only if it was clipped; otherwise what the upper layer had shows.
            merged.set(f, out);
          }
          done = true;
        }
        for (const [f, c] of merged) this.model.setCel(lower.id, f, c);
        removed = this.model.removeLayer(upper.id);
        this.model.active = { ...this.model.active, layer: lower.id };
      },
      undo: () => {
        if (removed) this.model.restoreLayer(removed);
        for (const [f, c] of kept) this.model.setCel(lower.id, f, c);
      },
    });
  }

  /** The active frame's picture of a layer (to draw its thumbnail from), or null when clear. */
  layerPicture(id: string): HTMLCanvasElement | null {
    return this.model.cel(id, this.model.active.frame);
  }

  /** The active layer's picture in the active frame, to paint on. */
  private get art(): HTMLCanvasElement {
    const { layer, frame } = this.model.active;
    return this.model.writable(layer, frame);
  }

  /** The layers, bottom to top (read only). */
  get layers(): readonly LayerInfo[] {
    return this.model.layers;
  }

  /** Grows the stroke's dirty rectangle by a point with a reach of `r` canvas px around it. */
  private touch(x: number, y: number, r: number): void {
    const x0 = Math.floor(x - r - 2);
    const y0 = Math.floor(y - r - 2);
    const x1 = Math.ceil(x + r + 2);
    const y1 = Math.ceil(y + r + 2);
    const d = this.dirty;
    if (!d) this.dirty = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    else {
      const nx = Math.min(d.x, x0);
      const ny = Math.min(d.y, y0);
      this.dirty = { x: nx, y: ny, w: Math.max(d.x + d.w, x1) - nx, h: Math.max(d.y + d.h, y1) - ny };
    }
  }

  /** A rectangle cut to the canvas, or null when nothing of it is on it. */
  private clip(r: Rect | null): Rect | null {
    if (!r) return null;
    const x = Math.max(0, r.x);
    const y = Math.max(0, r.y);
    const w = Math.min(this.width, r.x + r.w) - x;
    const h = Math.min(this.height, r.y + r.h) - y;
    return w > 0 && h > 0 ? { x, y, w, h } : null;
  }

  /**
   * A change to the pixels of the active cel inside `rect`, as one step: the step keeps the
   * pixels that were there, and undo and redo swap them with the ones there now.
   */
  private commitPaint(rect: Rect | null, change: () => void): void {
    const r = this.clip(rect);
    if (!r) {
      change();
      this.changed();
      return;
    }
    const { layer, frame } = this.model.active;
    const cel = this.model.writable(layer, frame);
    let kept = context(cel).getImageData(r.x, r.y, r.w, r.h);
    change();
    const swap = () => {
      const g = context(this.model.writable(layer, frame));
      const now = g.getImageData(r.x, r.y, r.w, r.h);
      g.putImageData(kept, r.x, r.y);
      kept = now;
      this.model.active = { layer, frame };
    };
    this.history.push({ bytes: r.w * r.h * 4, undo: swap, redo: swap });
    this.changed();
  }

  /**
   * A change to the picture under the drawing, as one step. Pushed before the change; what the
   * picture became is read when the step is undone, so a run of changes (a slider) folds into one.
   */
  private commitUnder(change: () => void, key: string | null = null): void {
    const before = this.underlay && { ...this.underlay };
    let after: Underlay | null = null;
    const cmd: Command = {
      bytes: 64,
      undo: () => {
        after = this.underlay && { ...this.underlay };
        this.underlay = before && { ...before };
      },
      redo: () => {
        this.underlay = after && { ...after };
      },
    };
    this.history.push(cmd, key);
    change();
    this.changed();
  }

  /** The canvas on screen that shows the drawing. */
  attach(view: HTMLCanvasElement | null): void {
    this.view = view;
    // The doc owns the canvas's size (it changes with «Холст»), not the page.
    if (view && (view.width !== this.width || view.height !== this.height)) {
      view.width = this.width;
      view.height = this.height;
    }
    this.render();
  }

  get drawing(): boolean {
    return !!this.current;
  }

  /** A stroke or a shape starts (not the fill or the pipette: see `fillAt`, `colorAt`). */
  begin(pt: StrokePoint, style: StrokeStyle): void {
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    this.lastSample = null;
    this.dabDue = 0;
    this.dirty = null;
    if (style.tool === 'line' || style.tool === 'shape') {
      this.current = { kind: 'drag', style, from: pt, to: pt, constrain: false };
      this.drawShape();
      return;
    }
    const brush = style.tool as BrushId;
    // The pixel pencil (and the pixel eraser) land on whole pixels, so they go as the pointer goes.
    const smoothing = brush === 'pixel' || (brush === 'eraser' && style.pixelEraser) ? 'off' : style.smoothing;
    this.current = { kind: 'brush', style, brush, stabilizer: new Stabilizer(smoothing, style.rope), path: new StrokePath(smoothing !== 'off') };
    this.paint(this.current.path.add(this.current.stabilizer.start(pt)));
  }

  /** The pointer moved; `constrain` (Shift) turns a line to 45° steps and a shape square or round. */
  move(pts: readonly StrokePoint[], constrain = false): void {
    const cur = this.current;
    if (!cur || !pts.length) return;
    if (cur.kind === 'drag') {
      cur.to = pts[pts.length - 1]!;
      cur.constrain = constrain;
      this.drawShape();
      return;
    }
    for (const pt of pts) {
      const at = cur.stabilizer.add(pt);
      if (at) this.paint(cur.path.add(at));
    }
  }

  /** The pointer lifted: the stroke becomes part of the drawing (one undo step). */
  end(pt: StrokePoint | null, constrain?: boolean): void {
    const cur = this.current;
    if (!cur) return;
    if (cur.kind === 'drag') {
      if (pt) cur.to = pt;
      if (constrain !== undefined) cur.constrain = constrain;
      this.drawShape();
    } else {
      const last = pt && cur.stabilizer.finish(pt);
      if (last) this.paint(cur.path.add(last));
      this.paint(cur.path.end());
      this.lastEnd = this.lastSample;
    }
    this.current = null;
    this.commitPaint(this.dirty, () => this.applyStroke(context(this.art), cur.style.tool === 'eraser', cur.style.opacity));
    this.lastSample = null;
    context(this.stroke).clearRect(0, 0, this.width, this.height);
  }

  /** Shift+click: a straight stroke from where the last one ended to here, with the same brush. False when there is no last stroke. */
  straightTo(pt: StrokePoint, style: StrokeStyle): boolean {
    const from = this.lastEnd;
    if (!from || this.current || style.tool === 'line' || style.tool === 'shape') return false;
    this.begin({ ...from, p: pt.p }, { ...style, smoothing: 'off' });
    this.move([pt]);
    this.end(pt);
    return true;
  }

  /** The stroke is dropped (a second finger came down to zoom, say). */
  cancel(): void {
    if (!this.current) return;
    this.current = null;
    this.lastSample = null;
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    this.render();
  }

  /** Samples of the current stroke onto its layer, drawn on from the previous one. */
  private paint(samples: StrokePoint[]): void {
    const cur = this.current;
    if (!cur || cur.kind !== 'brush' || !samples.length) return;
    const g = context(this.stroke);
    const { brush, style } = cur;
    g.fillStyle = g.strokeStyle = brush === 'eraser' ? '#000' : style.color;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    let from = this.lastSample;
    const k = this.unit;
    for (const s of samples) {
      const w = brushWidth(brush, style.size, s.p) * k;
      this.touch(s.x, s.y, brush === 'pixel' || brush === 'eraser' ? w / 2 + k * 2 : w / 2 + 1);
      if (brush === 'pixel' || (brush === 'eraser' && style.pixelEraser)) {
        // Whole pixels of the shown size: squares on a grid of `unit`.
        const n = Math.max(1, Math.round(w / k));
        g.fillRect(Math.floor(s.x / k - (n - 1) / 2) * k, Math.floor(s.y / k - (n - 1) / 2) * k, n * k, n * k);
      } else if (brush === 'soft') {
        this.dab(g, from, s, w, style.color);
      } else if (!from) {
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

  /** The soft brush: round dabs fading to nothing at the edge, a few per its width along the way. */
  private dab(g: CanvasRenderingContext2D, from: StrokePoint | null, to: StrokePoint, w: number, color: string): void {
    const [r, gr, b] = hexToRgb(color);
    const spacing = Math.max(0.5, w * 0.15);
    const len = from ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    let t = from ? this.dabDue : 0;
    if (from && t > len) {
      this.dabDue = t - len;
      return;
    }
    for (; t <= len; t += spacing) {
      const k = len ? t / len : 1;
      const x = from ? from.x + (to.x - from.x) * k : to.x;
      const y = from ? from.y + (to.y - from.y) * k : to.y;
      const p = from ? from.p + (to.p - from.p) * k : to.p;
      const radius = w / 2;
      const a = 0.3 * brushFlow('soft', p);
      const grad = g.createRadialGradient(x, y, 0, x, y, radius);
      grad.addColorStop(0, `rgba(${r},${gr},${b},${a})`);
      grad.addColorStop(0.5, `rgba(${r},${gr},${b},${a * 0.6})`);
      grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, radius, 0, Math.PI * 2);
      g.fill();
      if (!from) break;
    }
    this.dabDue = from ? t - len : spacing;
  }

  /** The line or shape being dragged, drawn afresh on its layer. */
  private drawShape(): void {
    const cur = this.current;
    if (!cur || cur.kind !== 'drag') return;
    const g = context(this.stroke);
    const { from, style } = cur;
    const to = !cur.constrain ? cur.to : style.tool === 'line' ? snapLine(from, cur.to) : squareUp(from, cur.to);
    const reach = style.size * this.unit;
    this.dirty = null;
    this.touch(from.x, from.y, reach);
    this.touch(to.x, to.y, reach);
    g.clearRect(0, 0, this.width, this.height);
    g.fillStyle = g.strokeStyle = style.color;
    g.lineWidth = style.size * this.unit;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    if (style.tool === 'line') {
      g.moveTo(from.x, from.y);
      g.lineTo(to.x, to.y);
      g.stroke();
    } else {
      const x = Math.min(from.x, to.x);
      const y = Math.min(from.y, to.y);
      const w = Math.abs(to.x - from.x);
      const h = Math.abs(to.y - from.y);
      if (style.shape === 'rect') g.rect(x, y, w, h);
      else g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      if (style.shapeFill === 'filled') g.fill();
      else g.stroke();
    }
    this.schedule();
  }

  /** The stroke's layer onto `g` as its tool lays it down. */
  private applyStroke(g: CanvasRenderingContext2D, erase: boolean, opacity: number): void {
    g.save();
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    g.globalAlpha = opacity;
    g.drawImage(this.stroke, 0, 0);
    g.restore();
  }

  /** What is on screen (picture and paint), as pixels. */
  private visiblePixels(): ImageData {
    const g = context(this.work);
    this.compose(g, false);
    return g.getImageData(0, 0, this.width, this.height);
  }

  /**
   * The bucket: fills the area around the point that looks like it (drawing and picture both
   * count). Smooth, it tucks a pixel under soft line edges; `pixels`, it goes by the pixel
   * pencil's grid and fills whole pixels of it, crisp.
   */
  fillAt(pt: StrokePoint, color: string, opacity: number, pixels = false): boolean {
    if (this.current) return false;
    const seen = this.visiblePixels().data;
    const k = pixels ? this.unit : 1;
    const gw = Math.floor(this.width / k);
    const gh = Math.floor(this.height / k);
    // On the grid, each cell is looked at by its middle pixel.
    let grid = seen;
    if (k > 1) {
      grid = new Uint8ClampedArray(gw * gh * 4);
      const o = Math.floor(k / 2);
      for (let gy = 0; gy < gh; gy++) {
        for (let gx = 0; gx < gw; gx++) {
          const src = ((gy * k + o) * this.width + gx * k + o) * 4;
          grid.set(seen.subarray(src, src + 4), (gy * gw + gx) * 4);
        }
      }
    }
    const mask = floodMask(grid, gw, gh, pt.x / k, pt.y / k);
    if (!mask.some((v) => v)) return false;
    const paint = pixels ? mask : grow(mask, gw, gh);
    const [r, g, b] = hexToRgb(color);
    const img = new ImageData(this.width, this.height);
    for (let cy = 0; cy < gh; cy++) {
      for (let cx = 0; cx < gw; cx++) {
        if (!paint[cy * gw + cx]) continue;
        for (let y = cy * k; y < cy * k + k; y++) {
          for (let x = cx * k; x < cx * k + k; x++) {
            const i = (y * this.width + x) * 4;
            img.data[i] = r;
            img.data[i + 1] = g;
            img.data[i + 2] = b;
            img.data[i + 3] = 255;
          }
        }
      }
    }
    context(this.stroke).putImageData(img, 0, 0);
    this.commitPaint({ x: 0, y: 0, w: this.width, h: this.height }, () => this.applyStroke(context(this.art), false, opacity));
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    return true;
  }

  /**
   * The pipette: the colour on screen under the point, or null over an empty spot. Of the pixels
   * right around it, the most solid one counts — a line's soft edge gives its own colour, not a paler one.
   */
  colorAt(pt: StrokePoint): string | null {
    const cx = Math.floor(pt.x);
    const cy = Math.floor(pt.y);
    if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) return null;
    const d = this.visiblePixels().data;
    let best = -1;
    for (let y = Math.max(0, cy - 1); y <= Math.min(this.height - 1, cy + 1); y++) {
      for (let x = Math.max(0, cx - 1); x <= Math.min(this.width - 1, cx + 1); x++) {
        const i = (y * this.width + x) * 4;
        if (best < 0 || d[i + 3]! > d[best + 3]!) best = i;
      }
    }
    if (d[best + 3]! < 8) return null;
    return rgbToHex(d[best]!, d[best + 1]!, d[best + 2]!);
  }

  undo(): boolean {
    if (this.current || !this.history.undo()) return false;
    this.changed();
    return true;
  }

  redo(): boolean {
    if (this.current || !this.history.redo()) return false;
    this.changed();
    return true;
  }

  /** Wipes the active layer — a step that Ctrl+Z brings back. */
  clear(): void {
    if (this.current || this.layerBlank()) return;
    this.commitPaint({ x: 0, y: 0, w: this.width, h: this.height }, () => context(this.art).clearRect(0, 0, this.width, this.height));
  }

  /** Back to a clean sheet, history and picture too (after the drawing was sent). */
  reset(): void {
    this.current = null;
    this.lastSample = null;
    this.releaseCels();
    this.model = this.freshModel();
    this.serial = 1;
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    this.history.reset();
    this.onionCache = null;
    this.lastEnd = null;
    this.underlay = null;
    this.changed();
  }

  /** The picture placed in the middle, whole inside the canvas (`fit`) or covering all of it (`cover`). */
  private placed(image: ImageBitmap, how: 'fit' | 'cover', opacity: number, smooth: boolean): Underlay {
    const kx = this.width / image.width;
    const ky = this.height / image.height;
    const k = how === 'fit' ? Math.min(kx, ky) : Math.max(kx, ky);
    const w = image.width * k;
    const h = image.height * k;
    return { image, x: (this.width - w) / 2, y: (this.height - h) / 2, w, h, opacity, smooth };
  }

  /** The picture there was before the drawing began, fitted inside: where the history starts, not a step of it. */
  putBase(image: ImageBitmap): void {
    this.underlay = this.placed(image, 'fit', 1, true);
    this.changed();
  }

  /** The paint and the picture as they are, to go into a canvas of another size. */
  carry(): DrawingCarry {
    const arts = this.model.frames.map((f) => {
      const art = canvas(this.width, this.height);
      composeFrame(context(art), this.model, f, this.scratch);
      return art;
    });
    return { width: this.width, height: this.height, arts, under: this.underlay && { ...this.underlay } };
  }

  /**
   * Takes in a drawing from a canvas of another size: stretched to this one, or kept as it was
   * and cut down (or given room) evenly on every side. Where the history starts, not a step of it.
   */
  adopt(from: DrawingCarry, how: 'stretch' | 'crop'): void {
    const kx = how === 'stretch' ? this.width / from.width : 1;
    const ky = how === 'stretch' ? this.height / from.height : 1;
    const dx = how === 'stretch' ? 0 : (this.width - from.width) / 2;
    const dy = how === 'stretch' ? 0 : (this.height - from.height) / 2;
    from.arts.slice(0, MAX_SHEET_FRAMES).forEach((art, i) => {
      // Every frame comes along: the first into the frame there is, the rest after it.
      if (i > 0) {
        const id = newId('f');
        this.model.insertFrame(id, i);
        this.model.active = { ...this.model.active, frame: id };
      }
      const g = context(this.art);
      g.clearRect(0, 0, this.width, this.height);
      g.drawImage(art, dx, dy, from.width * kx, from.height * ky);
    });
    this.model.active = { ...this.model.active, frame: this.model.frames[0]! };
    const u = from.under;
    this.underlay = u && { ...u, x: u.x * kx + dx, y: u.y * ky + dy, w: u.w * kx, h: u.h * ky };
    this.changed();
  }

  /** A picture put under the drawing (in place of any before), fitted inside: one step. */
  putPicture(image: ImageBitmap): void {
    this.commitUnder(() => (this.underlay = this.placed(image, 'fit', 1, true)));
  }

  /** Takes the picture away: one step. */
  removePicture(): void {
    if (this.underlay) this.commitUnder(() => (this.underlay = null));
  }

  /** The picture whole inside the canvas, or covering all of it: one step. */
  placePicture(how: 'fit' | 'cover'): void {
    const u = this.underlay;
    if (u) this.commitUnder(() => (this.underlay = this.placed(u.image, how, u.opacity, u.smooth)));
  }

  /** Smooth scaling of the picture, or none (pixel art): one step. */
  setPictureSmooth(smooth: boolean): void {
    const u = this.underlay;
    if (u && u.smooth !== smooth) this.commitUnder(() => (this.underlay = { ...u, smooth }));
  }

  /** How solid the picture is (also in the PNG); a slider's run of changes is one step. */
  setPictureOpacity(opacity: number): void {
    const u = this.underlay;
    if (u) this.commitUnder(() => (this.underlay = { ...u, opacity: Math.min(1, Math.max(0, opacity)) }), 'picture-opacity');
  }

  /** A drag of the picture starts: how it was becomes one step. */
  beginPictureMove(): void {
    if (this.underlay) {
      this.history.breakRun();
      this.commitUnder(() => undefined, 'picture-move');
    }
  }

  /** The picture moved or resized during a drag (no new step). */
  movePicture(r: { x: number; y: number; w: number; h: number }): void {
    const u = this.underlay;
    if (!u) return;
    this.underlay = { ...u, ...r };
    this.changed();
  }

  private paintBlank(): boolean {
    for (const c of this.model.pictures()) if (!isBlank(context(c).getImageData(0, 0, this.width, this.height).data)) return false;
    return true;
  }

  private layerBlank(): boolean {
    const c = this.model.cel(this.model.active.layer, this.model.active.frame);
    return !c || isBlank(context(c).getImageData(0, 0, this.width, this.height).data);
  }

  private releaseCels(): void {
    for (const c of this.model.pictures()) c.width = c.height = 0;
  }

  isEmpty(): boolean {
    return !this.underlay && this.paintBlank();
  }

  /** Nothing painted on any layer or frame (a picture under it may be there). */
  paintEmpty(): boolean {
    return this.paintBlank();
  }

  private changed(): void {
    const u = this.underlay;
    this.state.set({
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      empty: this.isEmpty(),
      picture: u && { x: u.x, y: u.y, w: u.w, h: u.h, opacity: u.opacity, smooth: u.smooth },
      layers: [...this.model.layers],
      activeLayer: this.model.active.layer,
      layerEmpty: this.layerBlank(),
      rev: this.state.get().rev + 1,
      frames: [...this.model.frames],
      activeFrame: this.model.active.frame,
      onion: this.onion,
      width: this.width,
      height: this.height,
    });
    this.render();
  }

  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  /** The picture, the paint and (on screen) the stroke under way, all onto `g`. */
  private compose(g: CanvasRenderingContext2D, withStroke: boolean, frameId?: string): void {
    g.clearRect(0, 0, this.width, this.height);
    if (this.fill) {
      g.fillStyle = this.fill;
      g.fillRect(0, 0, this.width, this.height);
    }
    const u = this.underlay;
    if (u) {
      g.save();
      g.globalAlpha = u.opacity;
      g.imageSmoothingEnabled = u.smooth;
      g.drawImage(u.image, u.x, u.y, u.w, u.h);
      g.restore();
    }
    const cur = withStroke ? this.current : null;
    const frame = frameId ?? this.model.active.frame;
    // The onion skin: on screen only, never in the PNG or under the pipette.
    const onion = withStroke ? this.onionOf(frame) : null;
    if (onion) {
      g.save();
      g.globalAlpha = 0.3;
      g.filter = 'grayscale(1)';
      g.drawImage(onion, 0, 0);
      g.restore();
    }
    if (!cur) {
      composeFrame(g, this.model, frame, this.scratch);
      return;
    }
    const layers = this.model.layers;
    const top = layers[layers.length - 1]!;
    if (cur.style.tool !== 'eraser' && top.id === this.model.active.layer && top.blend === 'normal' && top.opacity === 1 && !top.clip) {
      // Painting on the top plain layer: the stroke simply goes over everything.
      composeFrame(g, this.model, frame, this.scratch);
      g.save();
      g.globalAlpha = cur.style.opacity;
      g.drawImage(this.stroke, 0, 0);
      g.restore();
      return;
    }
    // The stroke under way shows on its own layer: the layer's cel with the stroke laid in.
    const w = context(this.work);
    w.clearRect(0, 0, this.width, this.height);
    const cel = this.model.cel(this.model.active.layer, frame);
    if (cel) w.drawImage(cel, 0, 0);
    this.applyStroke(w, cur.style.tool === 'eraser', cur.style.opacity);
    composeFrame(g, this.model, frame, this.scratch, { layer: this.model.active.layer, canvas: this.work });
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
    this.view = null;
    // The cels are left to the garbage collector: React may attach this doc again (strict mode),
    // so they can't be emptied here.
    this.scratch.dispose();
  }
}

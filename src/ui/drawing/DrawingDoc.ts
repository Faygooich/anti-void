import { MAX_SHEET_FRAMES } from '../../config/character';
import { Store } from '../../utils/emitter';
import { brushFlow, brushWidth, type BrushId, type ShapeFill, type ShapeKind, type ToolId } from './brushes';
import { hexToRgb, rgbToHex } from './color';
import { fakePressure, flowShare, kindOf, speedShare, TAPER_MAX, taperShare, widthShare, type BrushDynamics } from './dynamics';
import { floodMask, grow } from './fill';
import { snapLine, squareUp } from './keys';
import { composeFrame, Scratch } from './compositor';
import { History, HISTORY_BUDGET_PC, HISTORY_BUDGET_SMALL, type Command } from './history';
import { BLEND_OP, DrawingModel, newId, newLayer, type LayerInfo } from './model';
import { isBlank, Stabilizer, StrokePath, type Smoothing, type StrokePoint } from './stroke';
import { combine, invert, maskBounds, outlinePath, wandMask, type SelectMode } from './selection';
import { drawPlaced, paintBounds, placeIn, type Placement } from './transform';

/**
 * A picture being transformed onto a layer: per frame, the cel as it was (to put back on «Отмена»),
 * what stays in place (null: the whole layer moves) and the picture that moves. It is drawn where
 * `place` says on every render, so the layer itself changes only on «Применить».
 */
interface TransformSession {
  layer: string;
  cels: Map<string, { before: HTMLCanvasElement | null; rest: HTMLCanvasElement | null; source: HTMLCanvasElement }>;
  place: Placement;
  /** Where it lay when it came loose: unmoved, leaving the transform tool lands nothing. */
  start: Placement;
  smooth: boolean;
  /** The layer made for a picture brought in (taken away again on «Отмена»), and the layer active before. */
  made: { id: string; activeBefore: string } | null;
  /** The frames there were before (a GIF brought in may add some). */
  framesBefore: string[];
  /** The selection the piece was cut out by: it goes on «Применить» (in the same step). */
  selBefore: Uint8Array | null;
  /** What each frame looks like now, kept until the place changes. */
  shown: Map<string, HTMLCanvasElement>;
  version: number;
}

export interface DrawingState {
  canUndo: boolean;
  canRedo: boolean;
  /** Nothing drawn: the drawing is null. */
  empty: boolean;
  /** A picture being moved, turned or stretched (see beginTransform), or null. */
  transform: { place: Placement; smooth: boolean } | null;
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
  /** What is selected: its outline (an SVG path in canvas px, for the marching ants) and its box; null = nothing. */
  selection: { path: string; box: Rect } | null;
}

/** How many layers a drawing may have. */
export const LAYER_MAX = 8;
/** How many frames a drawing may have (as many as a sheet in the game). */
export { MAX_SHEET_FRAMES as FRAME_MAX } from '../../config/character';

/** Everything a stroke needs to know about the tool it is drawn with. */
export interface StrokeStyle {
  /** The tool, «Кисть» told as the way its preset lays paint: `pencil` (hard) or `soft`. */
  tool: Exclude<ToolId, 'brush'> | 'pencil' | 'soft';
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
  /** The brush's ⚙ card (tapers, pressure, speed); none for the pixel pencil and the shapes. */
  dynamics?: BrushDynamics;
  /** A mouse or a finger with a brush that wants it: the pressure is made up from the speed. */
  fakePressure?: boolean;
  /** Canvas px per screen px (the hand's speed is felt on the screen, whatever the zoom). */
  perScreenPx?: number;
}

/** A painted point of a stroke: how far along it lies (canvas px) and how fast the hand went there (0…1). */
interface Sample extends StrokePoint {
  d: number;
  v: number;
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

type Current =
  | {
      kind: 'brush';
      style: StrokeStyle;
      brush: BrushId;
      stabilizer: Stabilizer;
      path: StrokePath;
      /** Every point painted so far (to draw the stroke again with its end tapered). */
      samples: Sample[];
      /** The hand's speed: smoothed screen px per ms, and where and when it was last seen. */
      speed: { ema: number; x: number; y: number; at: number } | null;
      /**
       * A brush with an end taper while it is drawn: how many samples lie for good on the stroke's layer
       * (far enough back that the end no longer thins them), the rest drawn again each time on `tail`,
       * thinning to where the pen is now as if it lifted there.
       */
      settled: number;
    }
  | { kind: 'drag'; style: StrokeStyle; from: StrokePoint; to: StrokePoint; constrain: boolean };

/** A brush whose end thins (see BrushDynamics.viscosity): its last stretch is drawn again as the pen goes on. */
const liveEnd = (d: BrushDynamics): boolean => d.taperEnd > 0 && d.viscosity > 0;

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
  private tf: TransformSession | null = null;
  /** The selection: 1 where a pixel is selected, or null; the same as a canvas (opaque where selected) to cut strokes with. */
  private sel: Uint8Array | null = null;
  private selCanvas: HTMLCanvasElement | null = null;
  private selInfo: DrawingState['selection'] = null;
  /** The stroke under way cut to the selection. */
  private readonly masked: HTMLCanvasElement;
  private tfVersion = 0;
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
  /** The thinning end of a stroke under way (see `Current.settled`), and the stroke and it together. */
  private tail: HTMLCanvasElement;
  private joined: HTMLCanvasElement;
  private tailBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** Where the last hand-drawn stroke ended: Shift+click draws a straight one on from there. */
  private lastEnd: StrokePoint | null = null;
  /**
   * A template's rule of where paint may go (an avatar frame's hole stays clear): it makes a canvas
   * of the given size, opaque where painting is allowed. Strokes, the bucket and the picture itself
   * are cut to it (see setGuard).
   */
  private guardOf: ((w: number, h: number) => HTMLCanvasElement | null) | null = null;
  private guard: HTMLCanvasElement | null = null;
  /** Called after every render of the view, besides onRender (a template's live preview). */
  readonly rendered = new Set<() => void>();

  /**
   * `width` × `height` are the canvas's real pixels; `unit` is how many of them make one pixel
   * of the size the editor talks in (brush sizes; the pixel pencil goes by real pixels) — the drawing is kept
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
      transform: null,
      layers: this.model.layers,
      activeLayer: this.model.active.layer,
      layerEmpty: true,
      rev: 0,
      frames: this.model.frames,
      activeFrame: this.model.active.frame,
      onion: false,
      width,
      height,
      selection: null,
    });
    this.scratch = new Scratch(width, height);
    this.stroke = canvas(width, height);
    this.tail = canvas(width, height);
    this.joined = canvas(width, height);
    this.work = canvas(width, height);
    this.masked = canvas(width, height);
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
    const from = { w: this.width, h: this.height, unit: this.unit };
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
    const to = { w, h, unit: Math.max(w, h) < Math.max(this.start.w, this.start.h) ? 1 : this.start.unit };
    const apply = (size: { w: number; h: number; unit: number }, cels: ReadonlyMap<string, HTMLCanvasElement>) => {
      this.sizeTo(size);
      this.model.restoreCels(cels);
    };
    this.commitLayers({
      bytes: (from.w * from.h + w * h) * 4 * Math.max(1, made.size),
      redo: () => apply(to, next),
      undo: () => apply(from, old),
    });
  }

  /** The canvas and everything kept at its size become `size` (the cels are the caller's). */
  private sizeTo(size: { w: number; h: number; unit: number }): void {
    this.width = size.w;
    this.height = size.h;
    this.unit = size.unit;
    for (const c of [this.stroke, this.tail, this.joined, this.work, this.masked]) {
      c.width = size.w;
      c.height = size.h;
    }
    this.scratch = new Scratch(size.w, size.h);
    this.onionCache = null;
    this.lastEnd = null;
    // A selection is the old canvas's size: it goes.
    this.setSel(null);
    this.guard = this.guardOf?.(size.w, size.h) ?? null;
    if (this.view) {
      this.view.width = size.w;
      this.view.height = size.h;
    }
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
    if (this.current || this.model.layers.length < 2 || !this.model.layer(id) || this.model.layer(id)!.locked) return;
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

  /** Locks or unlocks a layer: not a step of the history, like the eye. */
  setLayerLocked(id: string, locked: boolean): void {
    if (!this.model.layer(id)) return;
    if (locked && this.tf) this.settleTransform();
    this.model.setLayer(id, { locked });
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
    if (this.current || i < 1 || this.model.layers[i]!.locked || this.model.layers[i - 1]!.locked) return;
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

  /**
   * Several layers laid together as they show (each with its opacity, blend and clipping) into the
   * lowest of them, which keeps its name, place and own settings; the others go (hidden ones with
   * nothing to show). One step.
   */
  mergeLayers(ids: readonly string[]): void {
    const picked = this.model.layers.map((l, i) => ({ l, i })).filter(({ l }) => ids.includes(l.id));
    if (this.current || picked.length < 2 || picked.some(({ l }) => l.locked)) return;
    if (this.tf) this.settleTransform();
    const lower = picked[0]!.l;
    const uppers = picked.slice(1);
    const kept = new Map<string, HTMLCanvasElement | null>();
    for (const f of this.model.frames) kept.set(f, this.model.cel(lower.id, f));
    const merged = new Map<string, HTMLCanvasElement | null>();
    for (const f of this.model.frames) {
      const shows = uppers.filter(({ l }) => l.visible && this.model.cel(l.id, f));
      if (!shows.length) {
        merged.set(f, this.model.cel(lower.id, f));
        continue;
      }
      const out = canvas(this.width, this.height);
      const g = context(out);
      const low = this.model.cel(lower.id, f);
      if (low) g.drawImage(low, 0, 0);
      for (const { l, i } of shows) {
        let src = this.model.cel(l.id, f)!;
        if (l.clip) {
          // A clipped layer shows only over its base (the nearest unclipped layer below).
          let b = i;
          while (b > 0 && this.model.layers[b]!.clip) b--;
          if (b !== i) {
            const baseCel = this.model.cel(this.model.layers[b]!.id, f);
            const cut = canvas(this.width, this.height);
            const cg = context(cut);
            cg.drawImage(src, 0, 0);
            cg.globalCompositeOperation = 'destination-in';
            if (baseCel) cg.drawImage(baseCel, 0, 0);
            else cg.clearRect(0, 0, this.width, this.height);
            src = cut;
          }
        }
        g.globalAlpha = l.opacity;
        g.globalCompositeOperation = BLEND_OP[l.blend];
        g.drawImage(src, 0, 0);
      }
      merged.set(f, out);
    }
    // Taken away top first, so each one's index holds when they come back bottom first.
    const removed: NonNullable<ReturnType<DrawingModel<HTMLCanvasElement>['removeLayer']>>[] = [];
    this.commitLayers({
      bytes: this.width * this.height * 4 * this.model.frames.length * picked.length,
      redo: () => {
        for (const [f, c] of merged) this.model.setCel(lower.id, f, c);
        removed.length = 0;
        for (const { l } of [...uppers].reverse()) {
          const r = this.model.removeLayer(l.id);
          if (r) removed.push(r);
        }
        this.model.active = { ...this.model.active, layer: lower.id };
      },
      undo: () => {
        for (const r of [...removed].reverse()) this.model.restoreLayer(r);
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
    if (this.tf || this.model.activeLayer.locked) return;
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
    this.current = { kind: 'brush', style, brush, stabilizer: new Stabilizer(smoothing, style.rope), path: new StrokePath(smoothing !== 'off'), samples: [], speed: null, settled: 0 };
    this.paint(this.current.path.add(this.current.stabilizer.start(this.felt(pt))));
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
      const at = cur.stabilizer.add(this.felt(pt));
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
      const last = pt && cur.stabilizer.finish(this.felt(pt));
      if (last) this.paint(cur.path.add(last));
      this.paint(cur.path.end());
      this.lastEnd = this.lastSample;
      this.taperEnd(cur);
    }
    this.current = null;
    this.commitPaint(this.dirty, () => this.applyStroke(context(this.art), cur.style.tool === 'eraser', cur.style.opacity));
    this.lastSample = null;
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    this.clearTail();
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
    this.clearTail();
    this.lastSample = null;
    context(this.stroke).clearRect(0, 0, this.width, this.height);
    this.render();
  }

  /**
   * A point of the pointer as the brush feels it: the hand's speed is followed (for the speed
   * thinning), and a mouse or a finger given the fake pressure gets a pressure from it.
   */
  private felt(pt: StrokePoint): StrokePoint {
    const cur = this.current;
    if (!cur || cur.kind !== 'brush' || !cur.style.dynamics) return pt;
    const now = performance.now();
    const sp = cur.speed;
    if (!sp) cur.speed = { ema: 0, x: pt.x, y: pt.y, at: now };
    else {
      const dt = now - sp.at;
      const dist = Math.hypot(pt.x - sp.x, pt.y - sp.y) / (cur.style.perScreenPx || this.unit);
      // Points of one pointer event come together: the speed is taken once some time has passed.
      if (dt >= 4) {
        sp.ema = sp.ema * 0.7 + (dist / dt) * 0.3;
        sp.x = pt.x;
        sp.y = pt.y;
        sp.at = now;
      }
    }
    return cur.style.fakePressure ? { ...pt, p: fakePressure(speedShare(cur.speed!.ema)) } : pt;
  }

  /** Samples of the current stroke onto its layer, drawn on from the previous one. */
  private paint(samples: StrokePoint[]): void {
    const cur = this.current;
    if (!cur || cur.kind !== 'brush' || !samples.length) return;
    const g = context(this.stroke);
    const { brush, style } = cur;
    this.prepareStroke(g, cur.style, brush);
    let from = this.lastSample;
    const k = this.unit;
    const v = cur.speed ? speedShare(cur.speed.ema) : 0;
    for (const pt of samples) {
      const prev = cur.samples[cur.samples.length - 1];
      const s: Sample = { ...pt, d: prev ? prev.d + Math.hypot(pt.x - prev.x, pt.y - prev.y) : 0, v };
      cur.samples.push(s);
      const whole = brush === 'pixel' || (brush === 'eraser' && style.pixelEraser);
      if (whole || !style.dynamics) {
        // The pixel pencil (and the pixel eraser) count in the canvas's own pixels, the ones its size is
        // given in: a canvas kept at twice its shown size (`unit` 2) got 2×2 blocks, not true pixels.
        const w = brushWidth(brush, style.size, s.p) * (whole ? 1 : k);
        this.touch(s.x, s.y, brush === 'pixel' || brush === 'eraser' ? w / 2 + k * 2 : w / 2 + 1);
        if (whole) {
          const n = Math.max(1, Math.round(w));
          g.fillRect(Math.floor(s.x - (n - 1) / 2), Math.floor(s.y - (n - 1) / 2), n, n);
        } else this.lay(g, brush, style, from, s, w, brushFlow(brush, s.p));
      } else if (!liveEnd(style.dynamics)) {
        // Without an end taper the line is drawn as it comes: only its start tapers.
        const w = this.widthAt(style, s, Infinity);
        this.touch(s.x, s.y, w / 2 + k * 2);
        this.lay(g, brush, style, from, s, w, flowShare(style.dynamics, s.p));
      }
      from = s;
    }
    this.lastSample = from;
    if (style.dynamics && liveEnd(style.dynamics) && brush !== 'pixel' && !(brush === 'eraser' && style.pixelEraser)) this.layTail(cur);
    this.schedule();
  }

  /**
   * A brush with an end taper while it is drawn: the end shows thinning to where the pen is now, as
   * when it lifts. What lies further back than the taper (and past where the start's taper could still
   * shrink) goes onto the stroke's layer for good; the rest is drawn again on `tail` each time.
   */
  private layTail(cur: Extract<Current, { kind: 'brush' }>): void {
    const { style, brush, samples } = cur;
    const d = style.dynamics!;
    const full = style.size * this.unit;
    const length = samples[samples.length - 1]!.d;
    const endLen = d.viscosity * TAPER_MAX * full;
    const pad = this.unit * 2;
    const g = context(this.stroke);
    this.prepareStroke(g, style, brush);
    while (cur.settled < samples.length && samples[cur.settled]!.d <= length - endLen) {
      const s = samples[cur.settled]!;
      const w = this.widthAt(style, s, Infinity);
      this.touch(s.x, s.y, w / 2 + pad);
      this.lay(g, brush, style, samples[cur.settled - 1] ?? null, s, w, flowShare(d, s.p));
      cur.settled++;
    }
    const t = context(this.tail);
    const box = this.tailBox;
    if (box) {
      // Where the end was last time is drawn again too (thinner now, or settled).
      t.clearRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
      this.touch((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, Math.max(box.x1 - box.x0, box.y1 - box.y0) / 2);
    }
    this.prepareStroke(t, style, brush);
    const due = this.dabDue;
    let nb: typeof box = null;
    for (let i = cur.settled; i < samples.length; i++) {
      const s = samples[i]!;
      const w = this.widthAt(style, s, length);
      this.touch(s.x, s.y, w / 2 + pad);
      const r = w / 2 + pad + 2;
      nb = nb ? { x0: Math.min(nb.x0, s.x - r), y0: Math.min(nb.y0, s.y - r), x1: Math.max(nb.x1, s.x + r), y1: Math.max(nb.y1, s.y + r) } : { x0: s.x - r, y0: s.y - r, x1: s.x + r, y1: s.y + r };
      this.lay(t, brush, style, samples[i - 1] ?? null, s, w, flowShare(d, s.p));
    }
    this.dabDue = due;
    this.tailBox = nb && { x0: Math.floor(nb.x0), y0: Math.floor(nb.y0), x1: Math.ceil(nb.x1), y1: Math.ceil(nb.y1) };
  }

  /** The tail (see `layTail`) gone: the stroke is done or dropped. */
  private clearTail(): void {
    if (!this.tailBox) return;
    context(this.tail).clearRect(0, 0, this.width, this.height);
    this.tailBox = null;
  }

  /** How wide a brush with a ⚙ card draws at a sample of a stroke `length` long (Infinity: still being drawn), canvas px. */
  private widthAt(style: StrokeStyle, s: Sample, length: number): number {
    const d = style.dynamics!;
    const full = style.size * this.unit;
    const taper = taperShare(s.d, length, d.taperStart * TAPER_MAX * full, d.viscosity * TAPER_MAX * full, d.taperEnd);
    return Math.max(0.5, full * widthShare(d, s.p, s.v) * taper);
  }

  private prepareStroke(g: CanvasRenderingContext2D, style: StrokeStyle, brush: BrushId): void {
    g.fillStyle = g.strokeStyle = brush === 'eraser' ? '#000' : style.color;
    g.lineCap = 'round';
    g.lineJoin = 'round';
  }

  /** One piece of a stroke from `from` (null: its first point, a dot) to `s`, `w` wide. */
  private lay(g: CanvasRenderingContext2D, brush: BrushId, style: StrokeStyle, from: StrokePoint | null, s: StrokePoint, w: number, flow: number): void {
    // The eraser takes soft dabs too when its settings say so (its paint is taken off where it lies).
    if (brush === 'soft' || (brush === 'eraser' && style.dynamics && kindOf(style.dynamics) === 'soft')) this.dab(g, from, s, w, brush === 'eraser' ? '#000' : style.color, flow, style.dynamics);
    else if (!from) {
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
  }

  /**
   * The pointer lifted: a brush with an end taper draws the whole stroke again in one go, as it
   * showed (it lies on its own layer until it joins the paint, so nothing under it is lost). A tap
   * stays a whole dot.
   */
  private taperEnd(cur: Extract<Current, { kind: 'brush' }>): void {
    const d = cur.style.dynamics;
    const samples = cur.samples;
    if (!d || cur.brush === 'pixel' || (cur.brush === 'eraser' && cur.style.pixelEraser)) return;
    const length = samples[samples.length - 1]?.d ?? 0;
    const tap = length < this.unit * 2;
    if (!tap && !liveEnd(d)) return;
    this.clearTail();
    const g = context(this.stroke);
    g.clearRect(0, 0, this.width, this.height);
    this.prepareStroke(g, cur.style, cur.brush);
    this.dabDue = 0;
    let from: Sample | null = null;
    for (const s of tap ? samples.slice(0, 1) : samples) {
      // A tap has no length to taper over: a dot of the full width.
      const w = tap ? Math.max(0.5, cur.style.size * this.unit * widthShare(d, s.p, 0)) : this.widthAt(cur.style, s, length);
      this.touch(s.x, s.y, w / 2 + this.unit * 2);
      this.lay(g, cur.brush, cur.style, from, s, w, flowShare(d, s.p));
      from = s;
    }
    this.schedule();
  }

  /** The soft brush: round dabs fading to nothing at the edge, a few per its width along the way. */
  private dab(g: CanvasRenderingContext2D, from: StrokePoint | null, to: StrokePoint, w: number, color: string, flow = brushFlow('soft', to.p), d?: BrushDynamics): void {
    const [r, gr, b] = hexToRgb(color);
    const spacing = Math.max(0.5, w * (d?.spacing ?? 0.15));
    const hard = d?.hardness ?? 0;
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
      const radius = w / 2;
      const a = 0.3 * flow;
      const grad = g.createRadialGradient(x, y, 0, x, y, radius);
      grad.addColorStop(0, `rgba(${r},${gr},${b},${a})`);
      // A harder edge keeps the paint strong further out.
      grad.addColorStop(0.5 + 0.45 * hard, `rgba(${r},${gr},${b},${a * (0.6 + 0.4 * hard)})`);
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
    g.drawImage(this.strokeShown(), 0, 0);
    g.restore();
  }

  /**
   * Where paint may go, by a template (null: anywhere). Strokes and the bucket keep out of the
   * rest, and the picture is cut to it on screen and in the file (a picture brought in too).
   */
  setGuard(of: ((w: number, h: number) => HTMLCanvasElement | null) | null): void {
    this.guardOf = of;
    this.guard = of?.(this.width, this.height) ?? null;
    this.schedule();
  }

  /** The stroke under way, cut to the selection and the template's guard when there are (brushes, shapes and the bucket paint only inside them). */
  private strokeShown(): HTMLCanvasElement {
    let stroke = this.stroke;
    if (this.tailBox) {
      const j = context(this.joined);
      j.save();
      j.globalCompositeOperation = 'copy';
      j.drawImage(this.stroke, 0, 0);
      j.globalCompositeOperation = 'source-over';
      j.drawImage(this.tail, 0, 0);
      j.restore();
      stroke = this.joined;
    }
    if (!this.selCanvas && !this.guard) return stroke;
    const g = context(this.masked);
    g.save();
    g.globalCompositeOperation = 'copy';
    g.drawImage(stroke, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    if (this.selCanvas) g.drawImage(this.selCanvas, 0, 0);
    if (this.guard) g.drawImage(this.guard, 0, 0);
    g.restore();
    return this.masked;
  }

  /** What is on screen (picture and paint), as pixels. */
  private visiblePixels(): ImageData {
    const g = context(this.work);
    this.compose(g, false);
    return g.getImageData(0, 0, this.width, this.height);
  }

  /**
   * The bucket: fills the area around the point that looks like it (drawing and picture both
   * count). Smooth, it tucks a pixel under soft line edges; `pixels`, it fills whole pixels of the
   * canvas, crisp (the pixel pencil's, which are the canvas's own: see paint).
   */
  fillAt(pt: StrokePoint, color: string, opacity: number, pixels = false): boolean {
    if (this.current || this.model.activeLayer.locked) return false;
    const w = this.width;
    const h = this.height;
    const mask = floodMask(this.visiblePixels().data, w, h, pt.x, pt.y);
    if (!mask.some((v) => v)) return false;
    const paint = pixels ? mask : grow(mask, w, h);
    const [r, g, b] = hexToRgb(color);
    const img = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      if (!paint[i]) continue;
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = g;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = 255;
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
    // Ctrl+Z over a transform under way just calls it off; an unmoved one (the transform tool's frame) steps back as usual.
    if (this.tf) {
      const changed = this.transformChanged;
      this.cancelTransform();
      if (changed) return true;
    }
    if (this.current || !this.history.undo()) return false;
    this.changed();
    return true;
  }

  redo(): boolean {
    this.dropIdleTransform();
    if (this.current || this.tf || !this.history.redo()) return false;
    this.changed();
    return true;
  }

  /** Wipes the active layer (only what is selected, when something is) — a step that Ctrl+Z brings back. */
  clear(): void {
    this.dropIdleTransform();
    if (this.current || this.tf || this.model.activeLayer.locked || this.layerBlank()) return;
    const sel = this.selCanvas;
    if (sel) {
      this.commitPaint(this.selInfo!.box, () => {
        const g = context(this.art);
        g.save();
        g.globalCompositeOperation = 'destination-out';
        g.drawImage(sel, 0, 0);
        g.restore();
      });
      return;
    }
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
    this.tf = null;
    this.setSel(null);
    this.changed();
  }

  // ---- the place's picture, pictures brought in, transform ----

  /**
   * The place's own picture (what it shows now), fitted into the bottom layer named `name` with a
   * clear layer over it to draw on: where the history starts, not a step of it.
   */
  putBase(image: ImageBitmap, name: string): void {
    const bottom = this.model.layers[0]!;
    const frame = this.model.frames[0]!;
    const g = context(this.model.writable(bottom.id, frame));
    drawPlaced(g, image, placeIn(image.width, image.height, this.width, this.height, 'fit'), true);
    this.model.setLayer(bottom.id, { name });
    const top = newLayer(this.layerName(1));
    this.model.insertLayer(top, 1);
    this.model.active = { layer: top.id, frame };
    this.changed();
  }

  /**
   * The place's picture as frames (an old sheet cut up, a GIF): each filling its frame (fitted when
   * its size differs) in the bottom layer named `name`, frames made as needed, a clear layer over them to draw on.
   * Where the history starts, not a step of it.
   */
  putBaseFrames(images: readonly (CanvasImageSource & { width: number; height: number })[], name: string): void {
    const bottom = this.model.layers[0]!;
    images.slice(0, MAX_SHEET_FRAMES).forEach((img, i) => {
      let f = this.model.frames[i];
      if (!f) {
        f = newId('f');
        this.model.insertFrame(f, i);
      }
      const g = context(this.model.writable(bottom.id, f));
      if (img.width === this.width && img.height === this.height) g.drawImage(img, 0, 0);
      else drawPlaced(g, img, placeIn(img.width, img.height, this.width, this.height, 'fit'), true);
    });
    this.model.setLayer(bottom.id, { name });
    const top = newLayer(this.layerName(1));
    this.model.insertLayer(top, 1);
    this.model.active = { layer: top.id, frame: this.model.frames[0]! };
    this.changed();
  }

  /** The drawing as it is, to keep (see sources.ts): its size, layers, and each cel's canvas (null where clear). */
  snapshot(): { w: number; h: number; unit: number; start: { w: number; h: number; unit: number }; layers: LayerInfo[]; frames: number; cels: (HTMLCanvasElement | null)[] } {
    const { layers, frames } = this.model;
    return {
      w: this.width,
      h: this.height,
      unit: this.unit,
      start: { ...this.start },
      layers: layers.map((l) => ({ ...l })),
      frames: frames.length,
      cels: layers.flatMap((l) => frames.map((f) => this.model.cel(l.id, f))),
    };
  }

  /**
   * A drawing kept before (see snapshot) in place of this one, history and all: its size, its
   * layers (as they were named, blended, hidden) and frames. Where the history starts.
   */
  restore(src: { w: number; h: number; unit: number; layers: readonly LayerInfo[]; frames: number; cels: readonly (CanvasImageSource | null)[] }): void {
    if (this.current || this.tf || !src.layers.length || src.frames < 1) return;
    this.releaseCels();
    this.sizeTo(src);
    this.model = this.freshModel();
    const frames = Array.from({ length: Math.min(src.frames, MAX_SHEET_FRAMES) }, (_, i) => this.model.frames[i] ?? newId('f'));
    this.model.layers = src.layers.map((l) => ({ ...l }));
    this.model.frames = frames;
    this.model.structure++;
    src.layers.forEach((l, li) =>
      frames.forEach((f, fi) => {
        const img = src.cels[li * src.frames + fi];
        if (img) context(this.model.writable(l.id, f)).drawImage(img, 0, 0);
      }),
    );
    this.model.active = { layer: src.layers[src.layers.length - 1]!.id, frame: frames[0]! };
    this.serial = src.layers.length;
    this.history.reset();
    this.changed();
  }

  get transforming(): boolean {
    return !!this.tf;
  }

  /**
   * T: the active layer's paint (in this frame) comes loose to be moved, turned or stretched; it
   * lands on «Применить» (one step). Nothing happens on a clear layer.
   */
  beginTransform(): boolean {
    if (this.current || this.tf || this.model.activeLayer.locked) return false;
    const { layer, frame } = this.model.active;
    const cel = this.model.cel(layer, frame);
    if (!cel) return false;
    // Over a selection only the selected piece comes loose; the rest of the layer stays.
    const piece = this.selCanvas ? this.cut(cel, 'destination-in') : cel;
    const rest = this.selCanvas ? this.cut(cel, 'destination-out') : null;
    const box = paintBounds(context(piece).getImageData(0, 0, this.width, this.height).data, this.width, this.height);
    if (!box) return false;
    const source = canvas(box.w, box.h);
    context(source).drawImage(piece, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    this.tf = {
      layer,
      selBefore: this.sel,
      cels: new Map([[frame, { before: cel, rest, source }]]),
      place: { cx: box.x + box.w / 2, cy: box.y + box.h / 2, w: box.w, h: box.h, angle: 0, flipX: false, flipY: false },
      start: { cx: box.x + box.w / 2, cy: box.y + box.h / 2, w: box.w, h: box.h, angle: 0, flipX: false, flipY: false },
      smooth: true,
      made: null,
      framesBefore: [...this.model.frames],
      shown: new Map(),
      version: ++this.tfVersion,
    };
    this.history.breakRun();
    this.changed();
    return true;
  }

  /**
   * A picture brought in (a file, a drop, a paste; a GIF as its frames) on a new layer over the
   * active one, at its own size (fitted if bigger), ready to be placed. With every layer used it
   * goes onto the active layer instead. Lands on «Применить» as one step.
   */
  importPicture(frames: readonly (CanvasImageSource & { width: number; height: number })[], at?: { x: number; y: number }): void {
    if (this.current || !frames.length) return;
    if (this.tf) this.applyTransform();
    // With every layer used the picture would go onto the active one: not when it is locked.
    if (!this.canAddLayer && this.model.activeLayer.locked) return;
    const first = frames[0]!;
    const activeBefore = this.model.active.layer;
    const framesBefore = [...this.model.frames];
    let layer = activeBefore;
    let made: TransformSession['made'] = null;
    if (this.canAddLayer) {
      const info = newLayer(this.layerName(++this.serial));
      this.model.insertLayer(info, this.model.layers.findIndex((l) => l.id === activeBefore) + 1);
      layer = info.id;
      made = { id: info.id, activeBefore };
    }
    // A GIF's frames go into the frames from the active one on, new ones made after the last.
    const start = this.model.frames.indexOf(this.model.active.frame);
    const cels: TransformSession['cels'] = new Map();
    frames.slice(0, MAX_SHEET_FRAMES - start).forEach((img, i) => {
      let f = this.model.frames[start + i];
      if (!f) {
        f = newId('f');
        this.model.insertFrame(f, this.model.frames.length);
      }
      const source = canvas(img.width, img.height);
      context(source).drawImage(img, 0, 0);
      const before = this.model.cel(layer, f);
      cels.set(f, { before, rest: before, source });
    });
    this.model.active = { ...this.model.active, layer };
    // A piece copied here goes back where it was cut from; anything else in the middle.
    const place = at ? { cx: at.x + first.width / 2, cy: at.y + first.height / 2, w: first.width, h: first.height, angle: 0, flipX: false, flipY: false } : placeIn(first.width, first.height, this.width, this.height, 'natural');
    this.tf = {
      layer,
      cels,
      place,
      start: { ...place },
      smooth: true,
      made,
      framesBefore,
      selBefore: null,
      shown: new Map(),
      version: ++this.tfVersion,
    };
    this.history.breakRun();
    this.changed();
  }

  /** Where the picture being transformed lies now (a drag of a handle): not a step by itself. */
  setPlacement(place: Placement): void {
    const tf = this.tf;
    if (!tf) return;
    tf.place = { ...place };
    tf.version = ++this.tfVersion;
    this.changed();
  }

  /** Smooth scaling, or whole pixels (pixel art). */
  setTransformSmooth(smooth: boolean): void {
    const tf = this.tf;
    if (!tf || tf.smooth === smooth) return;
    tf.smooth = smooth;
    tf.version = ++this.tfVersion;
    this.changed();
  }

  /** «Вписать» / «Заполнить»: the picture whole inside the canvas, or covering all of it, upright. */
  placeTransform(how: 'fit' | 'cover'): void {
    const tf = this.tf;
    if (!tf) return;
    const src = [...tf.cels.values()][0]!.source;
    const p = placeIn(src.width, src.height, this.width, this.height, how);
    this.setPlacement({ ...p, flipX: tf.place.flipX, flipY: tf.place.flipY });
  }

  /** The picture being transformed as it shows in `frame`, or null when it isn't in it. */
  private tfShown(frame: string): HTMLCanvasElement | null {
    const tf = this.tf;
    const c = tf?.cels.get(frame);
    if (!tf || !c) return null;
    let out = tf.shown.get(frame);
    if (out && out.dataset.v === String(tf.version) && out.width === this.width && out.height === this.height) return out;
    out ??= canvas(this.width, this.height);
    out.width = this.width;
    out.height = this.height;
    const g = context(out);
    g.clearRect(0, 0, this.width, this.height);
    if (c.rest) g.drawImage(c.rest, 0, 0);
    drawPlaced(g, c.source, tf.place, tf.smooth);
    out.dataset.v = String(tf.version);
    tf.shown.set(frame, out);
    return out;
  }

  /** «Применить»: the picture lands where it is, as one step (a new layer and frames with it). */
  applyTransform(): void {
    const tf = this.tf;
    if (!tf) return;
    const after = new Map<string, HTMLCanvasElement>();
    for (const f of tf.cels.keys()) {
      const out = canvas(this.width, this.height);
      context(out).drawImage(this.tfShown(f)!, 0, 0);
      after.set(f, out);
    }
    this.tf = null;
    const made = tf.made;
    const addedFrames = this.model.frames.filter((f) => !tf.framesBefore.includes(f));
    let removed: ReturnType<DrawingModel<HTMLCanvasElement>['removeLayer']> = null;
    const removedFrames: NonNullable<ReturnType<DrawingModel<HTMLCanvasElement>['removeFrame']>>[] = [];
    let first = true;
    this.commitLayers({
      bytes: this.width * this.height * 4 * after.size * 2,
      redo: () => {
        if (!first) {
          for (const r of [...removedFrames].reverse()) this.model.restoreFrame(r);
          removedFrames.length = 0;
          if (removed) this.model.restoreLayer(removed);
        }
        first = false;
        for (const [f, c] of after) this.model.setCel(tf.layer, f, c);
        this.model.active = { ...this.model.active, layer: tf.layer };
        if (tf.selBefore) this.setSel(null);
      },
      undo: () => {
        for (const [f, c] of tf.cels) this.model.setCel(tf.layer, f, c.before);
        if (tf.selBefore) this.setSel(tf.selBefore);
        if (made) {
          removed = this.model.removeLayer(made.id);
          this.model.active = { ...this.model.active, layer: made.activeBefore };
        }
        for (const f of addedFrames) {
          const r = this.model.removeFrame(f);
          if (r) removedFrames.push(r);
        }
        if (!this.model.frames.includes(this.model.active.frame)) this.model.active = { ...this.model.active, frame: tf.framesBefore[0]! };
      },
    });
  }

  /** Whether the transform under way would change anything: a picture brought in always does, a piece only once moved, turned, stretched or flipped. */
  get transformChanged(): boolean {
    const tf = this.tf;
    if (!tf) return false;
    if (tf.made || tf.cels.size > 1 || tf.framesBefore.length !== this.model.frames.length) return true;
    const a = tf.place;
    const b = tf.start;
    return a.cx !== b.cx || a.cy !== b.cy || a.w !== b.w || a.h !== b.h || a.angle !== b.angle || a.flipX !== b.flipX || a.flipY !== b.flipY;
  }

  /** The transform tool's frame, unmoved, gives way to redo and clear (it comes back after them). */
  private dropIdleTransform(): void {
    if (this.tf && !this.transformChanged) this.cancelTransform();
  }

  /** Leaving the transform tool (another tool, a layer, a frame…): what was moved lands, an unmoved frame just goes. */
  settleTransform(): void {
    if (!this.tf) return;
    if (this.transformChanged) this.applyTransform();
    else this.cancelTransform();
  }

  /** «Отмена»: everything as before the transform; a picture brought in goes, with its new layer and frames. */
  cancelTransform(): void {
    const tf = this.tf;
    if (!tf) return;
    this.tf = null;
    if (tf.made) {
      this.model.removeLayer(tf.made.id);
      this.model.active = { ...this.model.active, layer: tf.made.activeBefore };
    }
    for (const f of this.model.frames.filter((x) => !tf.framesBefore.includes(x))) this.model.removeFrame(f);
    if (!this.model.frames.includes(this.model.active.frame)) this.model.active = { ...this.model.active, frame: tf.framesBefore[0]! };
    this.changed();
  }

  // ---- the selection ----

  /** `cel` cut by the selection: what is inside it (`destination-in`) or what is left outside (`destination-out`). */
  private cut(cel: HTMLCanvasElement, op: 'destination-in' | 'destination-out'): HTMLCanvasElement {
    const out = canvas(this.width, this.height);
    const g = context(out);
    g.drawImage(cel, 0, 0);
    g.globalCompositeOperation = op;
    g.drawImage(this.selCanvas!, 0, 0);
    return out;
  }

  /** The selection becomes `mask` (not a step by itself): its canvas and outline with it. */
  private setSel(mask: Uint8Array | null): void {
    this.sel = mask;
    const box = mask && maskBounds(mask, this.width, this.height);
    if (!mask || !box) {
      this.sel = null;
      this.selCanvas = null;
      this.selInfo = null;
      return;
    }
    const img = new ImageData(this.width, this.height);
    for (let i = 0; i < mask.length; i++) if (mask[i]) img.data[i * 4 + 3] = 255;
    const c = canvas(this.width, this.height);
    context(c).putImageData(img, 0, 0);
    this.selCanvas = c;
    this.selInfo = { path: outlinePath(mask, this.width, this.height), box };
  }

  /** A new selection as one step of the history. */
  private commitSel(next: Uint8Array | null): void {
    const prev = this.sel;
    if (prev === next || (!prev && !next)) return;
    this.commitLayers({ bytes: this.width * this.height * (prev && next ? 2 : 1), redo: () => this.setSel(next), undo: () => this.setSel(prev) });
  }

  /** A mask freshly made by a tool joins the selection as `mode` says. */
  private select(made: Uint8Array, mode: SelectMode): void {
    if (this.current || this.tf) return;
    this.commitSel(combine(this.sel, made, mode));
  }

  get hasSelection(): boolean {
    return !!this.sel;
  }

  /** The rectangle from one corner to the other (canvas px; whole pixels it touches). */
  selectRect(a: { x: number; y: number }, b: { x: number; y: number }, mode: SelectMode): void {
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x)));
    const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y)));
    const x1 = Math.min(this.width, Math.ceil(Math.max(a.x, b.x)));
    const y1 = Math.min(this.height, Math.ceil(Math.max(a.y, b.y)));
    const made = new Uint8Array(this.width * this.height);
    for (let y = y0; y < y1; y++) made.fill(1, y * this.width + x0, y * this.width + Math.max(x0, x1));
    this.select(made, mode);
  }

  /** The lasso: the shape drawn round by hand, closed back to where it began. */
  selectLasso(pts: readonly { x: number; y: number }[], mode: SelectMode): void {
    if (pts.length < 3) return;
    const c = canvas(this.width, this.height);
    const g = context(c);
    g.beginPath();
    g.moveTo(pts[0]!.x, pts[0]!.y);
    for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
    g.closePath();
    g.fill();
    const data = g.getImageData(0, 0, this.width, this.height).data;
    const made = new Uint8Array(this.width * this.height);
    for (let i = 0; i < made.length; i++) made[i] = data[i * 4 + 3]! >= 128 ? 1 : 0;
    this.select(made, mode);
  }

  /** The magic wand: what looks like the pixel under the point on the active layer (`contiguous`: only the area round it). */
  selectWand(pt: { x: number; y: number }, tolerance: number, contiguous: boolean, mode: SelectMode): void {
    const cel = this.model.cel(this.model.active.layer, this.model.active.frame);
    const data = cel ? context(cel).getImageData(0, 0, this.width, this.height).data : new Uint8ClampedArray(this.width * this.height * 4);
    this.select(wandMask(data, this.width, this.height, pt.x, pt.y, tolerance, contiguous), mode);
  }

  selectAll(): void {
    if (this.current || this.tf) return;
    this.commitSel(new Uint8Array(this.width * this.height).fill(1));
  }

  /** Ctrl+D: nothing selected (a step, so Ctrl+Z brings it back). */
  deselect(): void {
    if (this.current || this.tf) return;
    this.commitSel(null);
  }

  /** Ctrl+Shift+I: everything that wasn't selected. */
  invertSelection(): void {
    if (this.current || this.tf || !this.sel) return;
    this.commitSel(invert(this.sel, this.width * this.height));
  }

  /** What is selected on the active layer, cut out to its box (null when nothing is painted there): for the clipboard. */
  copySelection(): { canvas: HTMLCanvasElement; x: number; y: number } | null {
    const cel = this.model.cel(this.model.active.layer, this.model.active.frame);
    if (!cel || !this.selCanvas) return null;
    const piece = this.cut(cel, 'destination-in');
    const box = paintBounds(context(piece).getImageData(0, 0, this.width, this.height).data, this.width, this.height);
    if (!box) return null;
    const out = canvas(box.w, box.h);
    context(out).drawImage(piece, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    return { canvas: out, x: box.x, y: box.y };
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
    return !this.tf && this.paintBlank();
  }

  /** Nothing painted on any layer or frame (a picture under it may be there). */
  paintEmpty(): boolean {
    return this.paintBlank();
  }

  private changed(): void {
    const tf = this.tf;
    this.state.set({
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      empty: this.isEmpty(),
      transform: tf && { place: { ...tf.place }, smooth: tf.smooth },
      layers: [...this.model.layers],
      activeLayer: this.model.active.layer,
      layerEmpty: this.layerBlank(),
      rev: this.state.get().rev + 1,
      frames: [...this.model.frames],
      activeFrame: this.model.active.frame,
      onion: this.onion,
      width: this.width,
      height: this.height,
      selection: this.selInfo,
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

  /** The picture, the paint and (on screen) the stroke under way, all onto `g`; cut to the template's guard. */
  private compose(g: CanvasRenderingContext2D, withStroke: boolean, frameId?: string): void {
    this.composeAll(g, withStroke, frameId);
    if (!this.guard) return;
    g.save();
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(this.guard, 0, 0);
    g.restore();
  }

  private composeAll(g: CanvasRenderingContext2D, withStroke: boolean, frameId?: string): void {
    g.clearRect(0, 0, this.width, this.height);
    if (this.fill) {
      g.fillStyle = this.fill;
      g.fillRect(0, 0, this.width, this.height);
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
      const shown = this.tfShown(frame);
      composeFrame(g, this.model, frame, this.scratch, shown ? { layer: this.tf!.layer, canvas: shown } : undefined);
      return;
    }
    const layers = this.model.layers;
    const top = layers[layers.length - 1]!;
    if (cur.style.tool !== 'eraser' && top.id === this.model.active.layer && top.blend === 'normal' && top.opacity === 1 && !top.clip) {
      // Painting on the top plain layer: the stroke simply goes over everything.
      composeFrame(g, this.model, frame, this.scratch);
      g.save();
      g.globalAlpha = cur.style.opacity;
      g.drawImage(this.strokeShown(), 0, 0);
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

  /** Called after every render of the view (the editor's close-zoom picture follows it). */
  onRender: (() => void) | null = null;

  render(): void {
    if (this.view) this.compose(this.view.getContext('2d')!, true);
    this.onRender?.();
    for (const f of this.rendered) f();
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

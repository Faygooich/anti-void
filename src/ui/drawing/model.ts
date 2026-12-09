/**
 * A drawing's layers and frames. There is one stack of layers for the whole drawing; each layer
 * has a picture of its own in every frame (a "cel"), made only once something is painted there.
 * A duplicated frame shares its cels with the one it was copied from until one of them is painted
 * on (then that one gets a copy of its own).
 *
 * The model knows nothing of canvases: `C` is whatever holds a cel's pixels, made and copied by
 * the functions given to it, so the structure can be tested without a browser.
 */

export const BLEND_MODES = [
  'normal',
  'multiply',
  'darken',
  'colorBurn',
  'screen',
  'lighten',
  'colorDodge',
  'add',
  'overlay',
  'softLight',
  'hardLight',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/** How the canvas lays a layer of each mode over what is under it. */
export const BLEND_OP: Record<BlendMode, GlobalCompositeOperation> = {
  normal: 'source-over',
  multiply: 'multiply',
  darken: 'darken',
  colorBurn: 'color-burn',
  screen: 'screen',
  lighten: 'lighten',
  colorDodge: 'color-dodge',
  add: 'lighter',
  overlay: 'overlay',
  softLight: 'soft-light',
  hardLight: 'hard-light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

export interface LayerInfo {
  id: string;
  name: string;
  visible: boolean;
  /** 0…1 */
  opacity: number;
  blend: BlendMode;
  /** Clipped to the layer under it: shows only where that one has paint. */
  clip: boolean;
  /** Locked: nothing changes its paint (drawing, erasing, filling, transforming, merging, deleting). */
  locked?: boolean;
}

/** A layer that isn't clipped, with the clipped ones right above it. */
export interface LayerGroup {
  base: LayerInfo;
  clipped: LayerInfo[];
}

/**
 * The layers, bottom to top, gathered into clipping groups. A clipped layer with nothing under it
 * to clip to stands on its own.
 */
export function buildGroups(layers: readonly LayerInfo[]): LayerGroup[] {
  const groups: LayerGroup[] = [];
  for (const l of layers) {
    const last = groups[groups.length - 1];
    if (l.clip && last) last.clipped.push(l);
    else groups.push({ base: l, clipped: [] });
  }
  return groups;
}

let nextId = 1;
export const newId = (prefix: string): string => `${prefix}${(nextId++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function newLayer(name: string, over: Partial<LayerInfo> = {}): LayerInfo {
  return { id: newId('l'), name, visible: true, opacity: 1, blend: 'normal', clip: false, ...over };
}

/** A layer taken out (to be put back by undo): where it stood and its cels. */
export interface RemovedLayer<C> {
  info: LayerInfo;
  index: number;
  cels: Map<string, C>;
}

/** A frame taken out: where it stood and its cels, by layer. */
export interface RemovedFrame<C> {
  id: string;
  index: number;
  cels: Map<string, C>;
}

export class DrawingModel<C> {
  layers: LayerInfo[] = [];
  frames: string[] = [];
  active: { layer: string; frame: string };
  /** Bumped whenever layers or frames change (not pixels), for caches to notice. */
  structure = 0;
  private readonly cels = new Map<string, C>();
  /** How many cels share each picture (a duplicated frame's, until painted). */
  private readonly refs = new Map<C, number>();

  constructor(
    private readonly make: () => C,
    private readonly copy: (c: C) => C,
    firstLayerName = 'Layer 1',
  ) {
    const l = newLayer(firstLayerName);
    const f = newId('f');
    this.layers.push(l);
    this.frames.push(f);
    this.active = { layer: l.id, frame: f };
  }

  private static key(layer: string, frame: string): string {
    return `${layer}|${frame}`;
  }

  layer(id: string): LayerInfo | undefined {
    return this.layers.find((l) => l.id === id);
  }

  get activeLayer(): LayerInfo {
    return this.layer(this.active.layer) ?? this.layers[0]!;
  }

  /** The cel's picture to read, or null when nothing was ever painted there. */
  cel(layer: string, frame: string): C | null {
    return this.cels.get(DrawingModel.key(layer, frame)) ?? null;
  }

  /** The cel's picture to paint on: made if missing, copied if another cel shares it. */
  writable(layer: string, frame: string): C {
    const k = DrawingModel.key(layer, frame);
    const c = this.cels.get(k);
    if (c === undefined) {
      const made = this.make();
      this.put(k, made);
      return made;
    }
    if ((this.refs.get(c) ?? 1) > 1) {
      const own = this.copy(c);
      this.put(k, own);
      return own;
    }
    return c;
  }

  /** Puts a picture in a cel (null empties it), as when undoing. */
  setCel(layer: string, frame: string, c: C | null): void {
    const k = DrawingModel.key(layer, frame);
    if (c === null) this.drop(k);
    else this.put(k, c);
  }

  private put(k: string, c: C): void {
    this.drop(k);
    this.cels.set(k, c);
    this.refs.set(c, (this.refs.get(c) ?? 0) + 1);
  }

  private drop(k: string): void {
    const old = this.cels.get(k);
    if (old === undefined) return;
    this.cels.delete(k);
    const n = (this.refs.get(old) ?? 1) - 1;
    if (n > 0) this.refs.set(old, n);
    else this.refs.delete(old);
  }

  /** Every distinct picture held (for memory counts). */
  pictures(): C[] {
    return [...this.refs.keys()];
  }

  /** Every cel's picture as it is now, by key (to swap them all back later). */
  snapshotCels(): Map<string, C> {
    return new Map(this.cels);
  }

  /** Puts back the cels a snapshot holds, and only those. */
  restoreCels(m: ReadonlyMap<string, C>): void {
    for (const k of [...this.cels.keys()]) this.drop(k);
    for (const [k, c] of m) this.put(k, c);
  }

  /** All cels, by key, as they are now. */
  allCels(): IterableIterator<[string, C]> {
    return this.cels.entries();
  }

  // ---- layers ----

  /** A new layer at `index` (bottom = 0). */
  insertLayer(info: LayerInfo, index: number): void {
    this.layers.splice(Math.max(0, Math.min(this.layers.length, index)), 0, info);
    this.structure++;
  }

  removeLayer(id: string): RemovedLayer<C> | null {
    const index = this.layers.findIndex((l) => l.id === id);
    if (index < 0 || this.layers.length === 1) return null;
    const [info] = this.layers.splice(index, 1);
    const cels = new Map<string, C>();
    for (const f of this.frames) {
      const c = this.cel(id, f);
      if (c !== null) cels.set(f, c);
      this.drop(DrawingModel.key(id, f));
    }
    if (this.active.layer === id) this.active = { ...this.active, layer: this.layers[Math.max(0, index - 1)]!.id };
    this.structure++;
    return { info: info!, index, cels };
  }

  restoreLayer(r: RemovedLayer<C>): void {
    this.insertLayer(r.info, r.index);
    for (const [f, c] of r.cels) this.put(DrawingModel.key(r.info.id, f), c);
  }

  moveLayer(id: string, to: number): void {
    const from = this.layers.findIndex((l) => l.id === id);
    if (from < 0) return;
    const [l] = this.layers.splice(from, 1);
    this.layers.splice(Math.max(0, Math.min(this.layers.length, to)), 0, l!);
    this.structure++;
  }

  setLayer(id: string, props: Partial<Omit<LayerInfo, 'id'>>): void {
    const i = this.layers.findIndex((l) => l.id === id);
    if (i < 0) return;
    this.layers[i] = { ...this.layers[i]!, ...props };
    this.structure++;
  }

  /** A copy of a layer right above it, sharing its pictures until painted. */
  duplicateLayer(id: string, name: string): LayerInfo | null {
    const i = this.layers.findIndex((l) => l.id === id);
    if (i < 0) return null;
    const info = { ...this.layers[i]!, id: newId('l'), name };
    this.insertLayer(info, i + 1);
    for (const f of this.frames) {
      const c = this.cel(id, f);
      if (c !== null) this.put(DrawingModel.key(info.id, f), c);
    }
    return info;
  }

  // ---- frames ----

  insertFrame(id: string, index: number, cels?: Map<string, C>): void {
    this.frames.splice(Math.max(0, Math.min(this.frames.length, index)), 0, id);
    if (cels) for (const [l, c] of cels) this.put(DrawingModel.key(l, id), c);
    this.structure++;
  }

  /** A copy of a frame right after it, sharing its pictures until painted. */
  duplicateFrame(id: string): string | null {
    const i = this.frames.indexOf(id);
    if (i < 0) return null;
    const cels = new Map<string, C>();
    for (const l of this.layers) {
      const c = this.cel(l.id, id);
      if (c !== null) cels.set(l.id, c);
    }
    const copy = newId('f');
    this.insertFrame(copy, i + 1, cels);
    return copy;
  }

  removeFrame(id: string): RemovedFrame<C> | null {
    const index = this.frames.indexOf(id);
    if (index < 0 || this.frames.length === 1) return null;
    this.frames.splice(index, 1);
    const cels = new Map<string, C>();
    for (const l of this.layers) {
      const c = this.cel(l.id, id);
      if (c !== null) cels.set(l.id, c);
      this.drop(DrawingModel.key(l.id, id));
    }
    if (this.active.frame === id) this.active = { ...this.active, frame: this.frames[Math.max(0, index - 1)]! };
    this.structure++;
    return { id, index, cels };
  }

  restoreFrame(r: RemovedFrame<C>): void {
    this.insertFrame(r.id, r.index, r.cels);
  }

  moveFrame(id: string, to: number): void {
    const from = this.frames.indexOf(id);
    if (from < 0) return;
    this.frames.splice(from, 1);
    this.frames.splice(Math.max(0, Math.min(this.frames.length, to)), 0, id);
    this.structure++;
  }
}

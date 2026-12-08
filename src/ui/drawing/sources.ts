import type { AssetStore } from '../../storage/AssetStore';
import type { Kv } from '../../storage/db';
import type { LayerInfo } from './model';

/**
 * A drawing as it was in the editor (its layers and frames, not just the flat picture a place
 * got), kept in this browser only beside the asset the picture became: the pencil at that picture
 * opens it again with its layers. Another device, or a cleared browser, opens the flat picture.
 */
export interface DrawingSource {
  /** The canvas, px, and its unit (see DrawingDoc). */
  w: number;
  h: number;
  unit: number;
  /** The size the editor started at (what «Холст» and the enlarged pixel art go by). */
  start: { w: number; h: number; unit: number };
  fps: number;
  /** Bottom to top. */
  layers: LayerInfo[];
  frames: number;
  /** PNGs layer by layer, each layer's frames in order (`layer * frames + frame`); null where nothing is painted. */
  cels: (Blob | null)[];
}

/** The records' keys in the 'meta' store, and the index of when each was last used. */
const PREFIX = 'drawing:';
const INDEX = 'drawingIndex';
/** At most this much is kept: the least recently used go first. */
export const SOURCE_BUDGET = { bytes: 100 * 1024 * 1024, count: 200 };

type Index = Record<string, { at: number; size: number }>;

/** How many bytes a record holds. */
export function sourceSize(src: DrawingSource): number {
  return src.cels.reduce((n, c) => n + (c?.size ?? 0), 0);
}

/** The ids to drop so that what is left fits `budget` (the oldest first; `keep` never). */
export function overBudget(index: Index, budget: { bytes: number; count: number }, keep: string): string[] {
  const rows = Object.entries(index).sort((a, b) => a[1].at - b[1].at);
  let bytes = rows.reduce((n, [, r]) => n + r.size, 0);
  let count = rows.length;
  const out: string[] = [];
  for (const [id, r] of rows) {
    if (bytes <= budget.bytes && count <= budget.count) break;
    if (id === keep) continue;
    out.push(id);
    bytes -= r.size;
    count--;
  }
  return out;
}

/** The records of one device. */
export class DrawingSources {
  /** One write at a time: the index is read, changed and written back. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly kv: Kv,
    private readonly budget = SOURCE_BUDGET,
    private readonly now = () => Date.now(),
  ) {}

  private run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async index(): Promise<Index> {
    return (await this.kv.get<Index>('meta', INDEX).catch(() => undefined)) ?? {};
  }

  /** Keeps `src` as the drawing behind asset `id`, dropping the oldest past the budget. */
  save(id: string, src: DrawingSource): Promise<void> {
    return this.run(async () => {
      const index = await this.index();
      index[id] = { at: this.now(), size: sourceSize(src) };
      const drop = overBudget(index, this.budget, id);
      for (const d of drop) {
        delete index[d];
        await this.kv.delete('meta', PREFIX + d).catch(() => undefined);
      }
      await this.kv.put('meta', PREFIX + id, src);
      await this.kv.put('meta', INDEX, index);
    });
  }

  /** The drawing behind asset `id`, or null when this device has none. */
  async load(id: string): Promise<DrawingSource | null> {
    const src = (await this.kv.get<DrawingSource>('meta', PREFIX + id).catch(() => undefined)) ?? null;
    if (src)
      void this.run(async () => {
        const index = await this.index();
        index[id] = { at: this.now(), size: sourceSize(src) };
        await this.kv.put('meta', INDEX, index);
      }).catch(() => undefined);
    return src;
  }
}

/** Drawings handed to a place, waiting for the place to make them an asset. */
const waiting = new WeakMap<Blob, Promise<DrawingSource | null>>();
const watched = new WeakMap<AssetStore, DrawingSources>();

/**
 * The records kept beside `assets`. From the first call on it listens: a file handed over by the
 * editor (see `handOver`) that the place imports gets its drawing kept under the asset's id.
 */
export function sourcesOf(assets: AssetStore): DrawingSources {
  let sources = watched.get(assets);
  if (!sources) {
    const made = new DrawingSources(assets.kv);
    sources = made;
    watched.set(assets, made);
    assets.events.on('imported', ({ source, id }) => {
      const src = waiting.get(source);
      if (!src) return;
      void src.then((s) => s && made.save(id, s)).catch(() => undefined);
    });
  }
  return sources;
}

/** `file` is what the editor hands a place; `src` its drawing, kept once the place imports the file. */
export function handOver(file: Blob, src: Promise<DrawingSource | null>): void {
  waiting.set(file, src);
}

import { MAX_GIF_BYTES } from '../config/character';
import { isGif } from '../game/rendering/gif';
import { pngToLosslessWebp } from './losslessPng';
import { shrinkGif } from './shrinkMedia';
import type { AssetRepository } from '../network/assetTransfer';
import type { AssetKind, SpriteAsset } from '../types/assets';
import { Emitter } from '../utils/emitter';
import { sha256Hex } from '../utils/hash';
import { sniffAudioMime, uploadMime } from '../utils/mime';
import type { Kv } from './db';

interface StoredAsset {
  meta: SpriteAsset;
  blob: Blob;
}

interface AssetEvents extends Record<string, unknown> {
  added: string;
  /** A user file went in (new or already there): the blob it was given and the asset it became. */
  imported: { source: Blob; id: string };
}

type RemoteFetch = (id: string) => Promise<{ mime: string; bytes: Uint8Array } | null>;

/** When each cached asset was last used and how big it is, kept as one record in 'meta'. */
type UseIndex = Record<string, { at: number; size: number }>;

/** How the local cache is kept in check (server edition only: the server holds every asset). */
export interface CacheOptions {
  /** Most bytes of assets kept on this device. */
  budgetBytes: number;
  /** Share of the browser's storage quota the cache may use, when the quota is known. */
  quotaShare: number;
  /** An over-budget cache is trimmed down to this share of the budget. */
  trimTo: number;
  /** Assets used this recently are never evicted, ms. */
  recentMs: number;
  /** Delay between the last put (or the server showing up) and the size check, ms. */
  checkDelayMs: number;
  /** How often usage times are written back to IndexedDB at most, ms. */
  persistDelayMs: number;
  now: () => number;
}

export const ASSET_CACHE: CacheOptions = {
  budgetBytes: 300 * 1024 * 1024,
  quotaShare: 0.5,
  trimTo: 0.8,
  recentMs: 5 * 60_000,
  checkDelayMs: 5_000,
  persistDelayMs: 30_000,
  now: () => Date.now(),
};

const USE_KEY = 'assetUse';

/**
 * Every user image/sound, content-addressed by SHA-256, kept in IndexedDB. Identical files are
 * stored once, and an asset received over the network is cached here so it is never
 * transferred twice. Implements the network AssetRepository so the room layer can use it too.
 * With a server behind it, the least recently used assets are dropped once the cache grows past
 * its budget (they can always be downloaded again); without one nothing is ever dropped.
 */
export class AssetStore implements AssetRepository {
  readonly events = new Emitter<AssetEvents>();
  private known = new Set<string>();
  private urls = new Map<string, string>();
  private pendingUrls = new Map<string, Promise<string | null>>();
  private fetching = new Map<string, Promise<boolean>>();
  private remoteFetch: RemoteFetch | null = null;
  /** Whether the server really holds an asset: asked before a local copy is dropped. */
  remoteHas: ((id: string) => Promise<boolean>) | null = null;
  private readonly cache: CacheOptions;
  /** Last use per asset; a size of 0 is filled in from the stored metadata when needed. */
  private use = new Map<string, { at: number; size: number }>();
  private useLoaded: Promise<void> | null = null;
  private useDirty = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private checkTimer: ReturnType<typeof setTimeout> | null = null;
  private trimming: Promise<void> | null = null;

  constructor(
    /** Where the assets live (IndexedDB, or memory): others may keep their own records beside them. */
    readonly kv: Kv,
    cache: Partial<CacheOptions> = {},
  ) {
    this.cache = { ...ASSET_CACHE, ...cache };
  }

  /**
   * Where missing assets can be downloaded from (the Anti-void server), if anywhere. Only with a
   * remote copy is the local cache trimmed: in the Pages edition IndexedDB may be the only copy.
   */
  get remote(): RemoteFetch | null {
    return this.remoteFetch;
  }

  set remote(fn: RemoteFetch | null) {
    this.remoteFetch = fn;
    if (fn) this.scheduleTrim();
  }

  /** Makes sure the assets are cached locally, downloading missing ones from `remote`. */
  async ensure(ids: readonly string[]): Promise<void> {
    await Promise.all([...new Set(ids)].map((id) => this.ensureOne(id)));
  }

  /** One asset from `remote` into the cache; false without a remote or when it isn't there. */
  download(id: string): Promise<boolean> {
    return this.remoteFetch ? this.ensureOne(id) : Promise.resolve(false);
  }

  private ensureOne(id: string): Promise<boolean> {
    const running = this.fetching.get(id);
    if (running) return running;
    const job = (async () => {
      if (await this.has(id)) return true;
      const got = await this.remote?.(id).catch(() => null);
      if (!got) return false;
      await this.put(id, got.mime, got.bytes);
      return true;
    })().finally(() => this.fetching.delete(id));
    this.fetching.set(id, job);
    return job;
  }

  async has(id: string): Promise<boolean> {
    if (this.known.has(id)) {
      this.touch(id);
      return true;
    }
    const stored = await this.kv.get<StoredAsset>('assets', id);
    if (!stored) return false;
    this.known.add(id);
    this.touch(id, stored.meta.size);
    return true;
  }

  async getBlob(id: string): Promise<Blob | null> {
    const stored = await this.kv.get<StoredAsset>('assets', id);
    if (!stored) return null;
    this.touch(id, stored.meta.size);
    return stored.blob;
  }

  async getMeta(id: string): Promise<SpriteAsset | null> {
    return (await this.kv.get<StoredAsset>('assets', id))?.meta ?? null;
  }

  async get(id: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
    const stored = await this.kv.get<StoredAsset>('assets', id);
    if (!stored) return null;
    this.touch(id, stored.meta.size);
    const bytes = new Uint8Array(await stored.blob.arrayBuffer());
    let mime = stored.meta.mime;
    // Songs uploaded before types were fixed up: send them on as audio.
    if (stored.meta.kind === 'audio' && !mime.startsWith('audio/')) mime = sniffAudioMime(bytes) ?? 'audio/mpeg';
    return { mime, bytes };
  }

  async put(id: string, mime: string, bytes: Uint8Array): Promise<void> {
    // Older uploads may carry video/webm or application/octet-stream for a song: trust the bytes.
    let kind: AssetKind = mime.startsWith('audio/') ? 'audio' : mime.startsWith('font/') ? 'font' : 'image';
    if (!mime.startsWith('audio/') && !mime.startsWith('image/') && !mime.startsWith('font/')) {
      const audio = sniffAudioMime(bytes);
      if (audio) {
        kind = 'audio';
        mime = audio;
      }
    }
    let blob = new Blob([bytes.slice()], { type: mime });
    let size = { width: 0, height: 0 };
    if (kind === 'image') {
      try {
        size = await imageSize(blob);
      } catch {
        if (mime.startsWith('image/')) throw new Error(`asset ${id.slice(0, 8)} is not a readable image`);
        // Not a picture and not a known container: keep it as a sound, the <audio> element sniffs.
        kind = 'audio';
        blob = new Blob([bytes.slice()], { type: 'audio/mpeg' });
        mime = 'audio/mpeg';
      }
    }
    await this.save({ meta: { id, kind, mime, size: bytes.length, ...size, name: id.slice(0, 8) }, blob });
  }

  /** Imports a user file: hashes it, stores it, returns its metadata. `keepBytes`: the id must be the file's own hash. */
  async importFile(source: Blob, name: string, kind: AssetKind, keepBytes = false): Promise<SpriteAsset> {
    const original = new Uint8Array(await source.arrayBuffer());
    const webp = kind === 'image' && !keepBytes ? await pngToLosslessWebp(original) : null;
    const smallGif = kind === 'image' && !keepBytes && isGif(original) && original.length > MAX_GIF_BYTES ? await shrinkGif(original) : null;
    const bytes = webp ?? smallGif ?? original;
    const file = webp ? new Blob([bytes.slice()], { type: 'image/webp' }) : smallGif ? new Blob([bytes.slice()], { type: 'image/gif' }) : source;
    const id = await sha256Hex(bytes);
    const existing = await this.getMeta(id);
    if (existing) {
      this.touch(id, existing.size);
      this.events.emit('imported', { source, id });
      return existing;
    }
    const size = kind === 'image' ? await imageSize(file) : { width: 0, height: 0 };
    const mime = uploadMime(kind, file.type, name, bytes);
    const meta: SpriteAsset = { id, kind, mime, size: bytes.length, ...size, name };
    await this.save({ meta, blob: file.type === mime ? file : new Blob([bytes], { type: mime }) });
    this.events.emit('imported', { source, id });
    return meta;
  }

  /** A blob: URL for <img>/<audio>/textures. Cached; revoke with `release`. */
  url(id: string): Promise<string | null> {
    const cached = this.urls.get(id);
    if (cached) {
      this.touch(id);
      return Promise.resolve(cached);
    }
    // Callers asking at the same time share one URL: a second one would never be revoked.
    const running = this.pendingUrls.get(id);
    if (running) return running;
    const job = (async () => {
      const blob = await this.getBlob(id);
      if (!blob) return null;
      const existing = this.urls.get(id);
      if (existing) return existing;
      const url = URL.createObjectURL(blob);
      this.urls.set(id, url);
      return url;
    })().finally(() => {
      if (this.pendingUrls.get(id) === job) this.pendingUrls.delete(id);
    });
    this.pendingUrls.set(id, job);
    return job;
  }

  release(id: string): void {
    const url = this.urls.get(id);
    if (url) URL.revokeObjectURL(url);
    this.urls.delete(id);
  }

  private async save(stored: StoredAsset): Promise<void> {
    await this.kv.put('assets', stored.meta.id, stored);
    this.known.add(stored.meta.id);
    this.touch(stored.meta.id, stored.meta.size);
    this.events.emit('added', stored.meta.id);
    this.scheduleTrim();
  }

  // ── cache size ──────────────────────────────────────────────
  /** Remembers a use in memory; written back lazily, and only where the cache can be trimmed. */
  private touch(id: string, size = 0): void {
    const entry = this.use.get(id);
    const at = this.cache.now();
    if (entry) {
      entry.at = at;
      if (size) entry.size = size;
    } else this.use.set(id, { at, size });
    this.useDirty = true;
    if (this.remoteFetch && !this.persistTimer) {
      this.persistTimer = setTimeout(() => {
        this.persistTimer = null;
        void this.persistUse();
      }, this.cache.persistDelayMs);
    }
  }

  private loadUse(): Promise<void> {
    this.useLoaded ??= (async () => {
      const saved = (await this.kv.get<UseIndex>('meta', USE_KEY).catch(() => undefined)) ?? {};
      for (const [id, e] of Object.entries(saved)) {
        const mine = this.use.get(id);
        // What happened this session is newer than what was saved.
        if (mine) mine.size ||= e.size;
        else this.use.set(id, { at: e.at, size: e.size });
      }
    })();
    return this.useLoaded;
  }

  private async persistUse(): Promise<void> {
    if (!this.useDirty) return;
    this.useDirty = false;
    await this.loadUse();
    const index: UseIndex = {};
    for (const [id, e] of this.use) index[id] = { at: e.at, size: e.size };
    await this.kv.put('meta', USE_KEY, index).catch(() => {
      this.useDirty = true;
    });
  }

  private scheduleTrim(): void {
    if (!this.remoteFetch) return;
    if (this.checkTimer) clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => {
      this.checkTimer = null;
      void this.trim();
    }, this.cache.checkDelayMs);
  }

  /** How many bytes the cache may take: the budget, or less when the browser's quota is small. */
  private async budget(): Promise<number> {
    let budget = this.cache.budgetBytes;
    try {
      const estimate = await globalThis.navigator?.storage?.estimate?.();
      if (estimate?.quota) budget = Math.min(budget, estimate.quota * this.cache.quotaShare);
    } catch {
      /* no estimate: the fixed budget */
    }
    return budget;
  }

  /**
   * Drops the least recently used assets once the cache is over budget, down to `trimTo` of it.
   * Never without a server, never an asset handed out as a blob: URL or used a moment ago, and
   * only what the server confirms it still has.
   */
  trim(): Promise<void> {
    this.trimming ??= this.trimNow()
      .catch((err: unknown) => console.warn('asset cache trim failed', err))
      .finally(() => (this.trimming = null));
    return this.trimming;
  }

  private async trimNow(): Promise<void> {
    if (!this.remoteFetch) return;
    await this.loadUse();
    const ids = await this.kv.keys('assets');
    const present = new Set(ids);
    for (const id of this.use.keys()) {
      if (!present.has(id)) {
        this.use.delete(id);
        this.useDirty = true;
      }
    }
    let total = 0;
    for (const id of ids) {
      let entry = this.use.get(id);
      if (!entry?.size) {
        const size = (await this.kv.get<StoredAsset>('assets', id))?.meta.size ?? 0;
        // Cached before usage was tracked: counts as long unused.
        entry = { at: entry?.at ?? 0, size };
        this.use.set(id, entry);
        this.useDirty = true;
      }
      total += entry.size;
    }
    const budget = await this.budget();
    if (total > budget) {
      const goal = budget * this.cache.trimTo;
      const oldest = [...this.use].sort((a, b) => a[1].at - b[1].at);
      for (const [id, entry] of oldest) {
        if (total <= goal || !this.remoteFetch) break;
        const usedAt = entry.at;
        if (!this.evictable(id, usedAt)) continue;
        const safe = (await this.remoteHas?.(id).catch(() => false)) ?? false;
        // Used (or saved again) while the server was being asked: keep it.
        if (!safe || !this.evictable(id, usedAt)) continue;
        await this.kv.delete('assets', id);
        this.known.delete(id);
        this.use.delete(id);
        this.release(id);
        this.useDirty = true;
        total -= entry.size;
      }
    }
    await this.persistUse();
  }

  private evictable(id: string, usedAt: number): boolean {
    const entry = this.use.get(id);
    if (!entry || entry.at !== usedAt) return false;
    if (this.urls.has(id) || this.pendingUrls.has(id) || this.fetching.has(id)) return false;
    return this.cache.now() - entry.at >= this.cache.recentMs;
  }
}

/** Decodes just enough of an image to learn its pixel size. Throws on undecodable data. */
export async function imageSize(blob: Blob): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size;
  }
  return { width: 0, height: 0 };
}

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
}

/**
 * Every user image/sound, content-addressed by SHA-256, kept in IndexedDB. Identical files are
 * stored once, and an asset received over the network is cached here so it is never
 * transferred twice. Implements the network AssetRepository so the room layer can use it too.
 */
export class AssetStore implements AssetRepository {
  readonly events = new Emitter<AssetEvents>();
  private known = new Set<string>();
  private urls = new Map<string, string>();
  private fetching = new Map<string, Promise<boolean>>();
  /** Where missing assets can be downloaded from (the Anti-void server), if anywhere. */
  remote: ((id: string) => Promise<{ mime: string; bytes: Uint8Array } | null>) | null = null;

  constructor(private readonly kv: Kv) {}

  /** Makes sure the assets are cached locally, downloading missing ones from `remote`. */
  async ensure(ids: readonly string[]): Promise<void> {
    await Promise.all([...new Set(ids)].map((id) => this.ensureOne(id)));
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
    if (this.known.has(id)) return true;
    const found = (await this.kv.get<StoredAsset>('assets', id)) !== undefined;
    if (found) this.known.add(id);
    return found;
  }

  async getBlob(id: string): Promise<Blob | null> {
    return (await this.kv.get<StoredAsset>('assets', id))?.blob ?? null;
  }

  async getMeta(id: string): Promise<SpriteAsset | null> {
    return (await this.kv.get<StoredAsset>('assets', id))?.meta ?? null;
  }

  async get(id: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
    const stored = await this.kv.get<StoredAsset>('assets', id);
    if (!stored) return null;
    const bytes = new Uint8Array(await stored.blob.arrayBuffer());
    let mime = stored.meta.mime;
    // Songs uploaded before types were fixed up: send them on as audio.
    if (stored.meta.kind === 'audio' && !mime.startsWith('audio/')) mime = sniffAudioMime(bytes) ?? 'audio/mpeg';
    return { mime, bytes };
  }

  async put(id: string, mime: string, bytes: Uint8Array): Promise<void> {
    // Older uploads may carry video/webm or application/octet-stream for a song: trust the bytes.
    let kind: AssetKind = mime.startsWith('audio/') ? 'audio' : 'image';
    if (!mime.startsWith('audio/') && !mime.startsWith('image/')) {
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

  /** Imports a user file: hashes it, stores it, returns its metadata. */
  async importFile(file: Blob, name: string, kind: AssetKind): Promise<SpriteAsset> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const id = await sha256Hex(bytes);
    const existing = await this.getMeta(id);
    if (existing) return existing;
    const size = kind === 'image' ? await imageSize(file) : { width: 0, height: 0 };
    const mime = uploadMime(kind, file.type, name, bytes);
    const meta: SpriteAsset = { id, kind, mime, size: bytes.length, ...size, name };
    await this.save({ meta, blob: file.type === mime ? file : new Blob([bytes], { type: mime }) });
    return meta;
  }

  /** A blob: URL for <img>/<audio>/textures. Cached; revoke with `release`. */
  async url(id: string): Promise<string | null> {
    const cached = this.urls.get(id);
    if (cached) return cached;
    const blob = await this.getBlob(id);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    this.urls.set(id, url);
    return url;
  }

  release(id: string): void {
    const url = this.urls.get(id);
    if (url) URL.revokeObjectURL(url);
    this.urls.delete(id);
  }

  private async save(stored: StoredAsset): Promise<void> {
    await this.kv.put('assets', stored.meta.id, stored);
    this.known.add(stored.meta.id);
    this.events.emit('added', stored.meta.id);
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

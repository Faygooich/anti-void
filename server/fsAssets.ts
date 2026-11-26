import { mkdir, readFile, stat, statfs, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetRepository } from '../src/network/assetTransfer';
import { SHA256_HEX } from '../src/utils/hash';
import { storedAssetMime } from '../src/utils/mime';

/** Content-addressed asset store on disk: `<dir>/<sha256>` + `<sha256>.mime`. */
export class FsAssetRepository implements AssetRepository {
  private free: { at: number; bytes: number | null } | null = null;

  constructor(readonly dir: string) {}

  /** Free space on the volume the assets (and the database) live on; looked up at most every 30 s. Null when it can't be told. */
  async freeBytes(): Promise<number | null> {
    const now = Date.now();
    if (this.free && now - this.free.at < 30_000) return this.free.bytes;
    const bytes = await statfs(this.dir).then(
      (s) => Number(s.bavail) * Number(s.bsize),
      () => null,
    );
    this.free = { at: now, bytes };
    return bytes;
  }

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  private file(id: string): string {
    // Ids are validated hex digests, so they can never escape the directory.
    if (!SHA256_HEX.test(id)) throw new Error('bad asset id');
    return path.join(this.dir, id);
  }

  /**
   * Also refreshes the mtime of its `.mime`: whoever asks is usually about to reference it (an
   * upload skipped because the server has it already), so the orphan GC's grace period starts
   * again. Never the asset's own mtime: a differential backup would take it for a new file.
   */
  async has(id: string): Promise<boolean> {
    try {
      await stat(this.file(id));
    } catch {
      return false;
    }
    const t = new Date();
    await utimes(this.file(id) + '.mime', t, t).catch(() => undefined);
    return true;
  }

  /** Where an asset is and what it is, for streaming it without reading it into memory. */
  async locate(id: string): Promise<{ file: string; mime: string; size: number } | null> {
    try {
      const file = this.file(id);
      const [st, mime] = await Promise.all([stat(file), readFile(file + '.mime', 'utf8')]);
      return st.isFile() ? { file, mime: mime.trim(), size: st.size } : null;
    } catch {
      return null;
    }
  }

  async get(id: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
    try {
      const [bytes, mime] = await Promise.all([readFile(this.file(id)), readFile(this.file(id) + '.mime', 'utf8')]);
      return { mime: mime.trim(), bytes: new Uint8Array(bytes) };
    } catch {
      return null;
    }
  }

  /** The type is whatever the uploader said, so only a picture's, a sound's or a font's is kept (storedAssetMime). */
  async put(id: string, mime: string, bytes: Uint8Array): Promise<void> {
    await writeFile(this.file(id), bytes);
    await writeFile(this.file(id) + '.mime', storedAssetMime(mime).replace(/[^\w/+.-]/g, ''));
  }
}

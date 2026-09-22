import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetRepository } from '../src/network/assetTransfer';
import { SHA256_HEX } from '../src/utils/hash';

/** Content-addressed asset store on disk: `<dir>/<sha256>` + `<sha256>.mime`. */
export class FsAssetRepository implements AssetRepository {
  constructor(private readonly dir: string) {}

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  private file(id: string): string {
    // Ids are validated hex digests, so they can never escape the directory.
    if (!SHA256_HEX.test(id)) throw new Error('bad asset id');
    return path.join(this.dir, id);
  }

  async has(id: string): Promise<boolean> {
    try {
      await stat(this.file(id));
      return true;
    } catch {
      return false;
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

  async put(id: string, mime: string, bytes: Uint8Array): Promise<void> {
    await writeFile(this.file(id), bytes);
    await writeFile(this.file(id) + '.mime', mime.replace(/[^\w/+.-]/g, ''));
  }
}

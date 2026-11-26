import { MAX_ASSET_BYTES } from '../config/character';
import { NET } from '../config/net';
import { sha256Hex } from '../utils/hash';
import type { Link } from './link';
import { encodeChunk, type ChunkHeader } from './protocol';

/** Where assets live on one side of the wire: IndexedDB in the browser, disk on the server. */
export interface AssetRepository {
  has(id: string): Promise<boolean>;
  get(id: string): Promise<{ mime: string; bytes: Uint8Array } | null>;
  put(id: string, mime: string, bytes: Uint8Array): Promise<void>;
  /**
   * Downloads the asset into this store by itself (the browser from the Anti-void server over
   * HTTP), true once it is in. Absent or false: it has to come over the room's link.
   */
  download?(id: string): Promise<boolean>;
}

/** Streams one asset in chunks, pausing while the channel buffer is full. */
export async function sendAsset(link: Link, id: string, mime: string, bytes: Uint8Array): Promise<void> {
  const total = Math.max(1, Math.ceil(bytes.length / NET.chunkSize));
  for (let index = 0; index < total; index++) {
    if (link.closed) return;
    if (link.bufferedAmount > NET.highWaterMark) await link.drain();
    const header: ChunkHeader = { type: 'ASSET_CHUNK', id, mime, size: bytes.length, index, total, checksum: id };
    const slice = bytes.subarray(index * NET.chunkSize, Math.min(bytes.length, (index + 1) * NET.chunkSize));
    link.send(encodeChunk(header, slice));
  }
}

interface Partial {
  header: ChunkHeader;
  parts: (Uint8Array | undefined)[];
  received: number;
  /** Bytes kept so far. */
  bytes: number;
}

export type ReceiveResult = { done: false } | { done: true; ok: true; id: string; mime: string; bytes: Uint8Array } | { done: true; ok: false; id: string };

/**
 * Reassembles chunked assets. Only accepts assets that were asked for, checks sizes against the
 * header, and verifies the SHA-256 checksum before handing anything over. It never keeps more of
 * a file than the file says it is long, and (with `maxBuffered`) no more than that of all the
 * unfinished files together: a peer cannot make the other side hold memory for it.
 */
export class AssetReceiver {
  private partial = new Map<string, Partial>();
  private kept = 0;

  constructor(
    private readonly isExpected: (id: string) => boolean,
    /** The most bytes of unfinished files kept at once; the authority sets it for each peer. */
    private readonly maxBuffered = Infinity,
  ) {}

  /** Bytes of unfinished files held right now. */
  get buffered(): number {
    return this.kept;
  }

  async accept(header: ChunkHeader, payload: Uint8Array): Promise<ReceiveResult> {
    if (!this.isExpected(header.id) || header.size > MAX_ASSET_BYTES || header.index >= header.total) return { done: false };
    // More parts than bytes is no file at all.
    if (header.total > Math.max(1, header.size)) return this.fail(header.id);
    let p = this.partial.get(header.id);
    if (!p || p.header.total !== header.total || p.header.size !== header.size) {
      this.drop(header.id);
      p = { header, parts: new Array<Uint8Array | undefined>(header.total), received: 0, bytes: 0 };
      this.partial.set(header.id, p);
    }
    if (!p.parts[header.index]) {
      // Longer than the file it claims to be, or past what this peer may keep unfinished: over.
      if (p.bytes + payload.length > header.size || this.kept + payload.length > this.maxBuffered) return this.fail(header.id);
      // Copy: the payload is a view into a transport buffer that may be reused.
      p.parts[header.index] = payload.slice();
      p.received += 1;
      p.bytes += payload.length;
      this.kept += payload.length;
    }
    if (p.received < header.total) return { done: false };
    this.drop(header.id);
    const bytes = new Uint8Array(header.size);
    let offset = 0;
    for (const part of p.parts) {
      if (!part || offset + part.length > bytes.length) return { done: true, ok: false, id: header.id };
      bytes.set(part, offset);
      offset += part.length;
    }
    if (offset !== header.size) return { done: true, ok: false, id: header.id };
    const hash = await sha256Hex(bytes);
    if (hash !== header.checksum || hash !== header.id) return { done: true, ok: false, id: header.id };
    return { done: true, ok: true, id: header.id, mime: header.mime, bytes };
  }

  private fail(id: string): ReceiveResult {
    this.drop(id);
    return { done: true, ok: false, id };
  }

  drop(id: string): void {
    const p = this.partial.get(id);
    if (!p) return;
    this.kept -= p.bytes;
    this.partial.delete(id);
  }
}

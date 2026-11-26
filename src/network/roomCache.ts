import type { Kv } from '../storage/db';
import type { SubspaceData } from '../types/subspace';
import type { RoomCacheKey } from './protocol';

/**
 * The rooms this browser has been in, as they were when it last saw them (version and epoch from
 * the server). On the next visit HELLO offers the copy; when the server still has that version
 * (or a few ops past it) it sends nothing of the room but those ops: a known room opens without
 * downloading and parsing it again, and the server does not serialize it for every reconnect.
 *
 * Kept in the `meta` store (no new object store, so no database upgrade), at most KEEP rooms.
 */
export interface CachedRoom extends RoomCacheKey {
  handle: string;
  subspace: SubspaceData;
}

interface IndexRow {
  id: string;
  handle: string;
  at: number;
}

const KEEP = 40;
const PREFIX = 'room-cache:';
const INDEX = 'room-cache-index';

export class RoomCache {
  /** The latest copies of this tab, ahead of IndexedDB (a reconnect reads it at once). */
  private memory = new Map<string, CachedRoom>();
  private index: IndexRow[] | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly kv: () => Promise<Kv | null>) {}

  /** The copy of a room by @handle or id, or null. */
  async find(room: string): Promise<CachedRoom | null> {
    const key = room.replace(/^@+/, '');
    const handle = key.toLowerCase();
    for (const c of this.memory.values()) if (c.id === key || c.handle === handle) return c;
    try {
      const kv = await this.kv();
      if (!kv) return null;
      const row = (await this.rows(kv)).find((r) => r.id === key || r.handle === handle);
      if (!row) return null;
      const got = await kv.get<CachedRoom>('meta', PREFIX + row.id);
      return got && got.subspace && typeof got.version === 'number' ? got : null;
    } catch {
      return null;
    }
  }

  /** Keeps this copy (the subspace is copied at its top level: the live one changes in place there). */
  save(entry: CachedRoom): void {
    const copy: CachedRoom = { ...entry, handle: entry.handle.toLowerCase(), subspace: { ...entry.subspace } };
    this.memory.delete(copy.id);
    this.memory.set(copy.id, copy);
    while (this.memory.size > 4) this.memory.delete(this.memory.keys().next().value!);
    this.writing = this.writing.then(() => this.write(copy)).catch(() => undefined);
  }

  /** A copy known to be wrong (the server sent the whole room after all): not offered again. */
  forget(id: string): void {
    this.memory.delete(id);
    this.writing = this.writing
      .then(async () => {
        const kv = await this.kv();
        if (!kv) return;
        const rows = await this.rows(kv);
        this.index = rows.filter((r) => r.id !== id);
        await kv.put('meta', INDEX, this.index);
        await kv.delete('meta', PREFIX + id);
      })
      .catch(() => undefined);
  }

  private async rows(kv: Kv): Promise<IndexRow[]> {
    if (!this.index) {
      const got = await kv.get<IndexRow[]>('meta', INDEX).catch(() => undefined);
      this.index = Array.isArray(got) ? got : [];
    }
    return this.index;
  }

  private async write(entry: CachedRoom): Promise<void> {
    const kv = await this.kv();
    if (!kv) return;
    const rows = (await this.rows(kv)).filter((r) => r.id !== entry.id);
    rows.unshift({ id: entry.id, handle: entry.handle, at: Date.now() });
    const dropped = rows.splice(KEEP);
    this.index = rows;
    // The subspace is cloned here, as it is now (IndexedDB copies it at put).
    await kv.put('meta', PREFIX + entry.id, entry);
    await kv.put('meta', INDEX, rows);
    for (const r of dropped) await kv.delete('meta', PREFIX + r.id);
  }
}

let opened: Promise<Kv | null> | null = null;

/** The one room cache of this tab (its own handle on the game's IndexedDB, opened on first use). */
export const roomCache = new RoomCache(() => {
  opened ??= import('../storage/db').then((m) => m.openKv()).catch(() => null);
  return opened;
});

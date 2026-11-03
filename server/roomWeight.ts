import { musicAssetIds, subspaceAssetIds } from '../src/model/subspace';
import type { SubspaceData } from '../src/types/subspace';
import type { AppDatabase } from './db';
import type { FsAssetRepository } from './fsAssets';

/** Bytes a player downloads on entering this room: all its files except music (it comes on its own later). */
export async function weighRoom(data: Readonly<SubspaceData>, assets: Pick<FsAssetRepository, 'locate'>): Promise<number> {
  const music = new Set(musicAssetIds(data.music));
  let total = 0;
  for (const id of subspaceAssetIds(data)) {
    if (music.has(id)) continue;
    total += (await assets.locate(id))?.size ?? 0;
  }
  return total;
}

/**
 * Room weights, remembered until the room is saved again (its `modifiedAt` is the stamp). Reading
 * every room's data for each list would be slow, so lists only peek: a room not weighed yet shows
 * no label until the background weighing is done (`warmUp` runs it for all rooms at startup).
 */
export class RoomWeights {
  private readonly known = new Map<string, { stamp: string; bytes: number }>();
  private readonly weighing = new Set<string>();

  constructor(
    private readonly db: AppDatabase,
    private readonly assets: Pick<FsAssetRepository, 'locate'>,
  ) {}

  /** The weight if it is known and current; otherwise null, and it is weighed in the background. */
  peek(row: { id: string; modifiedAt: string }): number | null {
    const k = this.known.get(row.id);
    if (k && k.stamp === row.modifiedAt) return k.bytes;
    void this.refresh(row.id);
    return null;
  }

  /** Weighs a room by its stored data; `live` is the newer copy when the room is running. */
  async of(id: string, live?: Readonly<SubspaceData>): Promise<number | null> {
    if (live) return weighRoom(live, this.assets);
    const row = this.db.subspaceRow(id);
    if (!row) return null;
    const k = this.known.get(id);
    if (k && k.stamp === row.modifiedAt) return k.bytes;
    return this.refresh(id);
  }

  private async refresh(id: string): Promise<number | null> {
    if (this.weighing.has(id)) return null;
    this.weighing.add(id);
    try {
      const stored = this.db.loadSubspace(id);
      if (!stored) return null;
      const bytes = await weighRoom(stored.subspace, this.assets);
      this.known.set(id, { stamp: stored.modifiedAt, bytes });
      return bytes;
    } catch {
      return null;
    } finally {
      this.weighing.delete(id);
    }
  }

  /** Weighs every room once, one after another, so the first lists after a restart already have labels. */
  async warmUp(): Promise<void> {
    for (const row of this.db.listPublic()) {
      await this.refresh(row.id);
      await new Promise((r) => setImmediate(r));
    }
  }
}

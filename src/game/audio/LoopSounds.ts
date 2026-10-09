import { objectFloorPosition } from '../../interaction/context';
import type { AssetStore } from '../../storage/AssetStore';
import type { RoomDimensions, SubspaceObject } from '../../types/subspace';

interface Loop {
  assetId: string;
  el: HTMLAudioElement | null;
  /** The element is being made (its file looked up). */
  loading: boolean;
}

/**
 * Objects' looping sounds (a coffee machine's hum, a fire's crackle): each plays round and round
 * while it is on, louder the closer the Матия is, silent past its radius.
 */
export class LoopSounds {
  private readonly loops = new Map<string, Loop>();
  private disposed = false;

  constructor(private readonly assets: AssetStore) {}

  /** Call a few times a second with where the listener (the local Матия) is. */
  update(objects: readonly SubspaceObject[], room: RoomDimensions, x: number, z: number): void {
    const wanted = new Set<string>();
    for (const o of objects) {
      const loop = o.loop;
      if (!loop?.on || !loop.assetId) continue;
      const p = objectFloorPosition(o, room);
      const gain = loop.volume * Math.max(0, 1 - Math.hypot(x - p.x, z - p.z) / loop.radius);
      wanted.add(o.id);
      let l = this.loops.get(o.id);
      if (l && l.assetId !== loop.assetId) {
        this.stop(o.id);
        l = undefined;
      }
      if (!l) {
        l = { assetId: loop.assetId, el: null, loading: false };
        this.loops.set(o.id, l);
      }
      this.play(l, gain);
    }
    for (const id of [...this.loops.keys()]) if (!wanted.has(id)) this.stop(id);
  }

  private play(l: Loop, gain: number): void {
    if (!l.el) {
      if (l.loading || gain <= 0) return;
      l.loading = true;
      void this.assets.url(l.assetId).then((url) => {
        l.loading = false;
        if (!url || this.disposed || ![...this.loops.values()].includes(l)) return;
        const el = new Audio(url);
        el.loop = true;
        el.volume = 0;
        l.el = el;
      });
      return;
    }
    const el = l.el;
    el.volume = Math.min(1, Math.max(0, gain));
    // Out of earshot it pauses (no decoder working for nothing) and picks up where it was.
    if (gain <= 0.001) {
      if (!el.paused) el.pause();
    } else if (el.paused) void el.play().catch(() => {});
  }

  private stop(id: string): void {
    const l = this.loops.get(id);
    this.loops.delete(id);
    if (!l?.el) return;
    l.el.pause();
    l.el.removeAttribute('src');
    l.el.load();
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.loops.keys()]) this.stop(id);
  }
}

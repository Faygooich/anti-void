import { characterAssetIds } from '../model/character';
import { windowLookAssetIds } from '../model/look';
import { profileAssetIds, type ProfileView } from '../model/profile';
import type { AssetStore } from '../storage/AssetStore';

/** How many pictures are fetched at once in the background, so the room's own traffic goes first. */
const BATCH = 3;

/** Every picture a profile shows: its own ones, the Матии, stickers, showcase covers and achievements. */
export function profileViewAssetIds(v: ProfileView): string[] {
  const ids = new Set(profileAssetIds(v.profile));
  const add = (id: string | null | undefined) => id && ids.add(id);
  if (v.matia) for (const id of characterAssetIds(v.matia)) ids.add(id);
  for (const m of Object.values(v.matias)) for (const id of characterAssetIds(m)) ids.add(id);
  for (const s of v.stickers) add(s.drawing);
  for (const r of Object.values(v.rooms)) add(r.cover);
  for (const a of v.achievements) {
    add(a.image);
    if (a.look) for (const id of windowLookAssetIds(a.look)) ids.add(id);
  }
  return [...ids];
}

/**
 * Background preloading while one plays in a subspace: the profiles of the players in the room and
 * the pictures of the subspaces it leads to, one job at a time, a few pictures at a time. Pictures
 * land in the AssetStore (IndexedDB), so entering a room later skips them; the profiles are kept
 * here, so a profile opens at once. `reset` drops the queue when one leaves the room.
 */
export class Preloader {
  private readonly profiles = new Map<string, ProfileView>();
  private queue: (() => Promise<void>)[] = [];
  private running = false;
  private generation = 0;
  private readonly askedProfiles = new Set<string>();
  private readonly askedRooms = new Set<string>();

  constructor(
    private readonly assets: AssetStore,
    private readonly fetchProfile: (username: string) => Promise<ProfileView | null>,
    private readonly fetchRooms: (handles: string[]) => Promise<{ handle: string; assets: string[] }[]>,
  ) {}

  /** A profile fetched ahead (or opened before), shown at once while a fresh one loads. */
  cachedProfile(username: string): ProfileView | null {
    return this.profiles.get(username.toLowerCase()) ?? null;
  }

  rememberProfile(view: ProfileView): void {
    this.profiles.set(view.username.toLowerCase(), view);
  }

  /** Leaving a room: what was queued for it no longer matters. */
  reset(): void {
    this.generation++;
    this.queue = [];
    this.askedProfiles.clear();
    this.askedRooms.clear();
  }

  profilesOf(usernames: readonly string[]): void {
    for (const raw of usernames) {
      const name = raw.toLowerCase();
      if (!name || this.askedProfiles.has(name)) continue;
      this.askedProfiles.add(name);
      this.push(async (alive) => {
        const view = await this.fetchProfile(name).catch(() => null);
        if (!view || !alive()) return;
        this.rememberProfile(view);
        await this.fetchAssets(profileViewAssetIds(view), alive);
      });
    }
  }

  roomsAt(handles: readonly string[]): void {
    const fresh = handles.filter((h) => !this.askedRooms.has(h));
    if (!fresh.length) return;
    for (const h of fresh) this.askedRooms.add(h);
    this.push(async (alive) => {
      const rooms = await this.fetchRooms(fresh).catch(() => []);
      for (const r of rooms) {
        if (!alive()) return;
        await this.fetchAssets(r.assets, alive);
      }
    });
  }

  private async fetchAssets(ids: readonly string[], alive: () => boolean): Promise<void> {
    for (let i = 0; i < ids.length && alive(); i += BATCH) await this.assets.ensure(ids.slice(i, i + BATCH));
  }

  private push(job: (alive: () => boolean) => Promise<void>): void {
    const gen = this.generation;
    const alive = () => gen === this.generation;
    this.queue.push(() => job(alive));
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let job = this.queue.shift(); job; job = this.queue.shift()) await job().catch(() => undefined);
    } finally {
      this.running = false;
    }
  }
}

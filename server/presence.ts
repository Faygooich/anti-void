/**
 * Who has the site open and on screen, not only those inside a subspace. The client says "here"
 * about once a minute while its tab is visible (SITE_BEAT_MS in the client) and "away" when the tab
 * is hidden or closed; someone silent for SITE_TTL_MS is gone. Kept in memory only: the admin's
 * «На сайте». When someone was last here is written to the database now and then (users.seen_ms).
 */
export const SITE_TTL_MS = 150_000;
/** users.seen_ms is written at most this often per account while it stays here. */
const SEEN_WRITE_MS = 5 * 60_000;

export interface SeenStore {
  setSeen(userId: string, ms: number): void;
}

export class SitePresence {
  private readonly last = new Map<string, number>();
  private readonly written = new Map<string, number>();

  constructor(
    private readonly store: SeenStore,
    /** Time on screen heard between two beats (or a beat and "away"), for «Социология». */
    private readonly onTime?: (userId: string, ms: number, atMs: number) => void,
  ) {}

  /** The time since the last beat counts as on the site only while that beat still holds. */
  private count(userId: string, nowMs: number): void {
    const prev = this.last.get(userId);
    if (prev !== undefined && nowMs > prev && nowMs - prev < SITE_TTL_MS) this.onTime?.(userId, nowMs - prev, nowMs);
  }

  beat(userId: string, nowMs = Date.now()): void {
    this.count(userId, nowMs);
    this.last.set(userId, nowMs);
    const written = this.written.get(userId);
    if (written === undefined || nowMs - written >= SEEN_WRITE_MS) {
      this.store.setSeen(userId, nowMs);
      this.written.set(userId, nowMs);
    }
  }

  /** The tab was hidden or closed: gone at once, and the moment is kept. */
  away(userId: string, nowMs = Date.now()): void {
    this.count(userId, nowMs);
    if (!this.last.delete(userId)) return;
    this.written.delete(userId);
    this.store.setSeen(userId, nowMs);
  }

  /** Accounts here now; the silent ones are dropped (their last beat is already written, near enough). */
  here(nowMs = Date.now()): Set<string> {
    const out = new Set<string>();
    for (const [id, at] of this.last) {
      if (nowMs - at < SITE_TTL_MS) out.add(id);
      else {
        this.last.delete(id);
        this.written.delete(id);
        this.store.setSeen(id, at);
      }
    }
    return out;
  }

  /** The last beat heard from this account, if it is still remembered. */
  lastBeat(userId: string): number | undefined {
    return this.last.get(userId);
  }
}

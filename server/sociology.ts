/**
 * «Социология», the admin's statistics: daily totals kept forever, so the numbers outlive the
 * 30-day play history. Per account and Moscow day: time inside subspaces (rebuilt from the play
 * history every few minutes, so it is exact) and time with the site open on screen (from the
 * presence beats). Per subspace and day: time spent inside, stays and different guests. Per hour:
 * how many were online, sampled every few minutes (peak and average). On start the days and hours
 * the play history still covers are filled in, so the charts have a past from the first day.
 */
import { PLAY_HISTORY_MS, type AppDatabase } from './db';

/** Days and weeks are Moscow's (no daylight saving since 2014), like the backups' times. */
export const MSK_OFFSET_MS = 3 * 3600_000;
export const DAY_MS = 24 * 3600_000;
export const HOUR_MS = 3600_000;
/** The day site time began to be counted: before it «на сайте» knows only those who played. */
export const SITE_SINCE_KEY = 'sociology_site_since';
/** How often who is online is counted. */
export const SAMPLE_MS = 5 * 60_000;

/** The Moscow day of a moment, "2026-11-11". */
export function mskDay(ms: number): string {
  return new Date(ms + MSK_OFFSET_MS).toISOString().slice(0, 10);
}

/** When a Moscow day begins (ms). */
export function dayStartMs(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) - MSK_OFFSET_MS;
}

export interface OnlineSource {
  /** Accounts inside a subspace or the Lowerspace now. */
  playingIds(): Iterable<string>;
  /** Accounts with the site open on screen now. */
  hereIds(nowMs: number): Iterable<string>;
}

/** Peak and average number of those inside a subspace for each hour, from stays. */
export function rebuildHours(plays: { userId: string; startedMs: number; endedMs: number }[], fromHour: number, toHour: number): Map<number, { max: number; avg: number }> {
  const out = new Map<number, { max: number; avg: number }>();
  for (let h = fromHour; h < toHour; h += HOUR_MS) {
    const end = h + HOUR_MS;
    const events: [number, number][] = [];
    let total = 0;
    for (const p of plays) {
      const a = Math.max(p.startedMs, h);
      const b = Math.min(p.endedMs, end);
      if (b <= a) continue;
      total += b - a;
      events.push([a, 1], [b, -1]);
    }
    // An end before a start at the same moment: a rejoin is not two at once.
    events.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let now = 0;
    let max = 0;
    for (const [, d] of events) max = Math.max(max, (now += d));
    out.set(h, { max, avg: total / HOUR_MS });
  }
  return out;
}

export class Sociology {
  /** Site time not yet written, by "day|userId". */
  private readonly pendingSite = new Map<string, number>();

  constructor(
    private readonly db: AppDatabase,
    private readonly online: OnlineSource,
    nowMs = Date.now(),
  ) {
    if (!db.getMeta(SITE_SINCE_KEY)) db.setMeta(SITE_SINCE_KEY, mskDay(nowMs));
  }

  /** The presence heard this much time on screen from the account, ending at atMs. */
  addSite(userId: string, ms: number, atMs = Date.now()): void {
    if (ms <= 0) return;
    const key = `${mskDay(atMs)}|${userId}`;
    this.pendingSite.set(key, (this.pendingSite.get(key) ?? 0) + ms);
  }

  /** Writes the site time heard so far. */
  flush(): void {
    if (!this.pendingSite.size) return;
    const rows = [...this.pendingSite].map(([key, ms]) => {
      const [day, userId] = key.split('|') as [string, string];
      return { day, userId, ms: Math.round(ms) };
    });
    this.pendingSite.clear();
    this.db.statAddSite(rows);
  }

  /** Counts who is online now into the current hour. */
  sample(nowMs = Date.now()): void {
    const playing = new Set(this.online.playingIds());
    const all = new Set([...playing, ...this.online.hereIds(nowMs)]);
    this.db.statSample(Math.floor(nowMs / HOUR_MS) * HOUR_MS, playing.size, all.size);
  }

  /** Rebuilds the game time of today and yesterday from the play history. */
  roll(nowMs = Date.now()): void {
    const today = mskDay(nowMs);
    const yesterday = mskDay(dayStartMs(today) - 1);
    for (const day of [yesterday, today]) this.db.statRollDay(day, dayStartMs(day), dayStartMs(day) + DAY_MS, nowMs);
  }

  /**
   * On start: every day the play history still fully covers is rebuilt, and the hours it covers
   * that were never sampled (before this existed, or while the server was down) get its count.
   */
  backfill(nowMs = Date.now()): void {
    const oldest = this.db.oldestPlayMs();
    if (oldest === null) return;
    // The first whole day the history keeps: the pruning may have cut into the day it falls on.
    const cutoff = nowMs - PLAY_HISTORY_MS;
    let day = mskDay(Math.max(oldest, cutoff));
    if (dayStartMs(day) < cutoff) day = mskDay(dayStartMs(day) + DAY_MS);
    for (let start = dayStartMs(day); start < nowMs; start += DAY_MS) this.db.statRollDay(mskDay(start), start, start + DAY_MS, nowMs);

    const fromHour = Math.ceil(Math.max(oldest, nowMs - PLAY_HISTORY_MS) / HOUR_MS) * HOUR_MS;
    const toHour = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
    if (toHour <= fromHour) return;
    const have = this.db.statHoursIn(fromHour, toHour);
    const rebuilt = rebuildHours(this.db.playsBetween(fromHour, toHour, nowMs), fromHour, toHour);
    this.db.statPutRebuilt([...rebuilt].filter(([h]) => !have.has(h)).map(([hourMs, v]) => ({ hourMs, max: v.max, avg: v.avg })), SAMPLES_PER_HOUR);
  }
}

export const SAMPLES_PER_HOUR = HOUR_MS / SAMPLE_MS;

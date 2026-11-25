/**
 * The New Year season 2026-27: one table of dated stages and one pure function. Every decoration of
 * the site and the rooms asks `seasonAt(now)` (through `seasonStore` on the client, `seasonNow()` on
 * the server) and draws itself from the stage number, so nothing checks a date of its own and
 * nothing is "applied" twice. Times are Moscow midnight (UTC+3 all year, as everywhere in the
 * project). Design: artifacts/new-year-2027/calendar.md.
 */

const MSK_OFFSET_MS = 3 * 3600_000;

/** Midnight in Moscow of an ISO day (`2026-12-29`), as a UTC instant. */
export function moscowMidnight(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) - MSK_OFFSET_MS;
}

export const SEASON_STAGES = [
  { n: 1, from: '2026-11-19', id: 'capSnow' },
  { n: 2, from: '2026-11-23', id: 'icons1' },
  { n: 3, from: '2026-12-01', id: 'winter' },
  { n: 4, from: '2026-12-04', id: 'title' },
  { n: 5, from: '2026-12-07', id: 'firstSnow' },
  { n: 6, from: '2026-12-10', id: 'paperFlakes' },
  { n: 7, from: '2026-12-13', id: 'chain' },
  { n: 8, from: '2026-12-15', id: 'tree' },
  { n: 9, from: '2026-12-17', id: 'toys' },
  { n: 10, from: '2026-12-19', id: 'roomSnow' },
  { n: 11, from: '2026-12-24', id: 'gifts' },
  { n: 12, from: '2026-12-29', id: 'ready' },
] as const;

export type SeasonStageId = (typeof SEASON_STAGES)[number]['id'];

/**
 * The New Year 2027 event's decorations (snow everywhere, the dark paper, Церетэл's колпак): from 31.12
 * 00:00 to 3.01 00:00 Moscow (the whole of 2.01), the end not included. Never repeats.
 */
export const NY2027 = { from: moscowMidnight('2026-12-31'), to: moscowMidnight('2027-01-03') } as const;

/**
 * The gift, the badge «2027» and the group photo: from 31.12 00:00 to 5.01 00:00 Moscow (the whole of
 * 4.01). At its end the photo freezes for good.
 */
export const NY2027_PHOTO = { from: NY2027.from, to: moscowMidnight('2027-01-05') } as const;

/** Whether the gift can be caught and the group photo changed at an instant. */
export function photoOpenAt(ms: number): boolean {
  return ms >= NY2027_PHOTO.from && ms < NY2027_PHOTO.to;
}

/**
 * When the whole season comes off (stage 0 again); null = it stays. The author's choice
 * (2026-11-19): together with the event, 5.01 00:00 Moscow.
 */
export const SEASON_END: number | null = NY2027_PHOTO.to;

const STARTS = SEASON_STAGES.map((s) => moscowMidnight(s.from));

export interface Season {
  /** 0 = no decorations; 1..12 = the stage reached (each keeps all before it). */
  stage: number;
  /** Inside the New Year 2027 event's decorations (31.12 to 2.01). */
  event: boolean;
  /** The gift, the badge «2027» and the group photo are open (31.12 to 4.01). */
  photo: boolean;
  /** The next instant anything here changes (a stage, the event's start or end); Infinity = never. */
  nextChangeMs: number;
}

export function seasonAt(ms: number): Season {
  let stage = 0;
  for (let i = 0; i < STARTS.length; i++) if (ms >= STARTS[i]!) stage = SEASON_STAGES[i]!.n;
  if (SEASON_END !== null && ms >= SEASON_END) stage = 0;
  const event = ms >= NY2027.from && ms < NY2027.to;
  const photo = photoOpenAt(ms);
  let nextChangeMs = Infinity;
  for (const t of [...STARTS, NY2027.from, NY2027.to, NY2027_PHOTO.to, SEASON_END ?? Infinity]) if (t > ms && t < nextChangeMs) nextChangeMs = t;
  return { stage, event, photo, nextChangeMs };
}

export function stageNumber(id: SeasonStageId): number {
  return SEASON_STAGES.find((s) => s.id === id)!.n;
}

/** Whether the season has reached a stage (the event counts as the full season). */
export function atLeast(season: Season, id: SeasonStageId): boolean {
  return season.stage >= stageNumber(id);
}

export function sameSeason(a: Season, b: Season): boolean {
  return a.stage === b.stage && a.event === b.event && a.photo === b.photo;
}

/** The home screen's paper darkens 0.01 a day towards New Year, never more than 0.15 (the author's numbers). */
export const DUSK_PER_DAY = 0.01;
export const DUSK_MAX = 0.15;
/** The New Year event's decorations (31.12 to 2.01, whole days): dark, and the words on the page turn light. */
export const DUSK_EVENT = 0.6;

/**
 * How much darker the home screen's (and its menus') paper is at an instant: 0.01 more each Moscow
 * day from 17.12 (0.14 on 30.12), 0.6 through the whole event, the usual paper again from 3.01.
 */
export function duskAt(ms: number): number {
  if (ms >= NY2027.to) return 0;
  if (ms >= NY2027.from) return DUSK_EVENT;
  const days = Math.floor((ms - NY2027.from) / 86_400_000) + Math.round(DUSK_MAX / DUSK_PER_DAY);
  return Math.max(0, Math.min(DUSK_MAX, days * DUSK_PER_DAY));
}

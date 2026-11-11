/**
 * «Социология» → «Активность»: the numbers for one day, one week (Monday to Sunday) or all the
 * time, Moscow days, with the period before for comparison. Built from the daily totals
 * (server/sociology.ts) and the accounts themselves.
 */
import type { AppDatabase } from './db';
import { DAY_MS, dayStartMs, HOUR_MS, mskDay, SITE_SINCE_KEY } from './sociology';

import type { ActivityBucket, ActivityHour, ActivityReport, ActivityTotals, RoomsBucket, RoomsReport, RoomsTopRow, RoomsTotals, SocialReport, SocialTotals, SociologyPeriod as Period, TopMetric, TopsReport } from '../src/model/sociology';
import { GUIDE_USERNAME } from '../src/tutorial/kiss';

/** «Всё время» goes by days up to this many, then by weeks. */
const ALL_BY_DAY_MAX = 120;
/** «День» shows this many days up to it in the charts by day. */
const DAY_CONTEXT = 14;

export const addDays = (day: string, n: number): string => mskDay(dayStartMs(day) + n * DAY_MS);
export const monday = (day: string): string => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const daysBetween = (a: string, b: string) => Math.round((dayStartMs(b) - dayStartMs(a)) / DAY_MS);

type DayRow = { day: string; userId: string; gameMs: number; siteMs: number };
type Hour = ReturnType<AppDatabase['statOnlineHours']>[number];
type Account = ReturnType<AppDatabase['statAccounts']>[number];

function hoursSummary(hours: Hour[]) {
  if (!hours.length) return { peakGame: null, peakAll: null, avgGame: null, avgAll: null, rebuilt: false };
  const samples = hours.reduce((n, h) => n + h.samples, 0);
  return {
    peakGame: Math.max(...hours.map((h) => h.gameMax)),
    peakAll: Math.max(...hours.map((h) => h.allMax)),
    avgGame: samples ? hours.reduce((n, h) => n + h.gameSum, 0) / samples : null,
    avgAll: samples ? hours.reduce((n, h) => n + h.allSum, 0) / samples : null,
    rebuilt: hours.every((h) => h.rebuilt),
  };
}

/** One period of «Социология»: its days, the one before, and the slots of the charts by day. */
export interface Frame {
  today: string;
  firstDay: string;
  /** The day the period was asked around (moved into what there is). */
  at: string;
  from: string;
  to: string;
  prev: { from: string; to: string } | null;
  bucket: 'day' | 'week';
  /** The charts by day: the days up to «День», the week, or everything (by weeks when long). */
  spans: { from: string; to: string }[];
}

export function periodFrame(db: AppDatabase, period: Period, day: string | null, nowMs = Date.now(), accounts = db.statAccounts()): Frame {
  const today = mskDay(nowMs);
  const firstAccount = accounts.length ? mskDay(Math.min(...accounts.map((a) => a.createdMs))) : today;
  const firstStat = db.statFirstDay();
  const firstDay = [firstAccount, firstStat ?? today, today].sort()[0]!;
  const at = day && day <= today ? (day < firstDay ? firstDay : day) : today;

  let from: string;
  let to: string;
  let prev: { from: string; to: string } | null;
  if (period === 'day') {
    from = to = at;
    prev = { from: addDays(at, -1), to: addDays(at, -1) };
  } else if (period === 'week') {
    from = monday(at);
    to = addDays(from, 6);
    prev = { from: addDays(from, -7), to: addDays(from, -1) };
  } else {
    from = firstDay;
    to = today;
    prev = null;
  }

  let bucket: 'day' | 'week' = 'day';
  const spans: { from: string; to: string }[] = [];
  if (period === 'day') for (let i = DAY_CONTEXT - 1; i >= 0; i--) spans.push({ from: addDays(at, -i), to: addDays(at, -i) });
  else if (period === 'week') for (let i = 0; i < 7; i++) spans.push({ from: addDays(from, i), to: addDays(from, i) });
  else if (daysBetween(from, to) + 1 <= ALL_BY_DAY_MAX) for (let d = from; d <= to; d = addDays(d, 1)) spans.push({ from: d, to: d });
  else {
    bucket = 'week';
    for (let d = monday(from); d <= to; d = addDays(d, 7)) spans.push({ from: d, to: addDays(d, 6) });
  }
  return { today, firstDay, at, from, to, prev, bucket, spans };
}

/** Whether a moment falls in the days [a, b]. */
export const within = (ms: number, a: string, b: string): boolean => ms >= dayStartMs(a) && ms < dayStartMs(b) + DAY_MS;

export function activityReport(db: AppDatabase, period: Period, day: string | null, nowMs = Date.now()): ActivityReport {
  const accounts = db.statAccounts();
  const { today, firstDay, at, from, to, prev, bucket, spans } = periodFrame(db, period, day, nowMs, accounts);

  const earliest = [from, prev?.from ?? from, spans[0]!.from].sort()[0]!;
  const latest = [addDays(to, 7), spans.at(-1)!.to].sort().at(-1)!;
  const byDay = new Map<string, DayRow[]>();
  const activeDays = new Map<string, Set<string>>();
  for (const r of db.statUserDays(earliest, latest)) {
    byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
    if (!activeDays.has(r.userId)) activeDays.set(r.userId, new Set());
    activeDays.get(r.userId)!.add(r.day);
  }
  const hours = db.statOnlineHours(dayStartMs(earliest), dayStartMs(latest) + DAY_MS);
  const hoursIn = (a: string, b: string) => hours.filter((h) => h.hourMs >= dayStartMs(a) && h.hourMs < dayStartMs(b) + DAY_MS);
  const rowsIn = (a: string, b: string) => {
    const out: DayRow[] = [];
    for (let d = a; d <= b; d = addDays(d, 1)) out.push(...(byDay.get(d) ?? []));
    return out;
  };
  const madeIn = (a: string, b: string): Account[] => accounts.filter((u) => u.createdMs >= dayStartMs(a) && u.createdMs < dayStartMs(b) + DAY_MS);

  const totals = (a: string, b: string): ActivityTotals => {
    const rows = rowsIn(a, b);
    const h = hoursSummary(hoursIn(a, b));
    const made = madeIn(a, b);
    const back = (u: Account, upTo: number) => {
      const reg = mskDay(u.createdMs);
      const seen = activeDays.get(u.id);
      for (let i = 1; i <= upTo; i++) if (seen?.has(addDays(reg, i))) return true;
      return false;
    };
    return {
      players: new Set(rows.filter((r) => r.gameMs > 0).map((r) => r.userId)).size,
      siteUsers: new Set(rows.map((r) => r.userId)).size,
      peakGame: h.peakGame ?? 0,
      peakAll: h.peakAll ?? 0,
      gameMs: rows.reduce((n, r) => n + r.gameMs, 0),
      siteMs: rows.reduce((n, r) => n + r.siteMs, 0),
      registered: made.length,
      tutorial: made.filter((u) => u.tutorial).length,
      entered: made.filter((u) => u.entered).length,
      back1: made.filter((u) => back(u, 1)).length,
      back7: made.filter((u) => back(u, 7)).length,
    };
  };

  const days: ActivityBucket[] = spans.map((s) => {
    const rows = rowsIn(s.from, s.to);
    const end = dayStartMs(s.to) + DAY_MS;
    return {
      ...s,
      players: new Set(rows.filter((r) => r.gameMs > 0).map((r) => r.userId)).size,
      siteUsers: new Set(rows.map((r) => r.userId)).size,
      gameMs: rows.reduce((n, r) => n + r.gameMs, 0),
      siteMs: rows.reduce((n, r) => n + r.siteMs, 0),
      registered: madeIn(s.from, s.to).length,
      totalUsers: accounts.filter((u) => u.createdMs < end).length,
      ...hoursSummary(hoursIn(s.from, s.to)),
      future: s.from > today,
    };
  });

  let dayHours: ActivityHour[] | null = null;
  if (period === 'day') {
    dayHours = [];
    for (let i = 0; i < 24; i++) {
      const hourMs = dayStartMs(at) + i * HOUR_MS;
      const h = hours.find((x) => x.hourMs === hourMs);
      dayHours.push({ hourMs, ...hoursSummary(h ? [h] : []), future: hourMs > nowMs });
    }
  }

  return {
    period,
    from,
    to,
    prev,
    today,
    firstDay,
    siteSince: db.getMeta(SITE_SINCE_KEY),
    bucket,
    now: totals(from, to),
    before: prev ? totals(prev.from, prev.to) : null,
    hours: dayHours,
    days,
  };
}

const frameOf = (period: Period, f: Frame) => ({ period, from: f.from, to: f.to, prev: f.prev, today: f.today, firstDay: f.firstDay, bucket: f.bucket });
const TOP = 10;

/** «Сабспейсы»: made, guests by day, access now, the most visited of the period. */
export function roomsReport(db: AppDatabase, period: Period, day: string | null, nowMs = Date.now()): RoomsReport {
  const f = periodFrame(db, period, day, nowMs);
  const subs = db.statSubspaces();
  const earliest = [f.from, f.prev?.from ?? f.from, f.spans[0]!.from].sort()[0]!;
  const latest = [f.to, f.spans.at(-1)!.to].sort().at(-1)!;
  const roomDays = db.statRoomDays(earliest, latest);
  const guests = db.statRoomGuests(earliest, latest);
  const inDays = <R extends { day: string }>(rows: R[], a: string, b: string) => rows.filter((r) => r.day >= a && r.day <= b);
  const totals = (a: string, b: string): RoomsTotals => {
    const g = inDays(guests, a, b);
    return {
      created: subs.filter((s) => within(s.createdMs, a, b)).length,
      stays: inDays(roomDays, a, b).reduce((n, r) => n + r.stays, 0),
      visited: new Set(g.map((r) => r.subspaceId)).size,
      guests: new Set(g.map((r) => r.userId)).size,
    };
  };
  const days: RoomsBucket[] = f.spans.map((s) => ({
    ...s,
    ...totals(s.from, s.to),
    total: subs.filter((x) => x.createdMs < dayStartMs(s.to) + DAY_MS).length,
    future: s.from > f.today,
  }));
  const access = { public: 0, link: 0, whitelist: 0, private: 0, password: 0 };
  for (const s of subs) {
    access[s.access] += 1;
    if (s.hasPassword) access.password += 1;
  }
  // The period's subspaces: time and stays from the daily totals, different guests from who was where.
  const per = new Map<string, { gameMs: number; stays: number; guests: Set<string> }>();
  const row = (id: string) => per.get(id) ?? (per.set(id, { gameMs: 0, stays: 0, guests: new Set() }), per.get(id)!);
  for (const r of inDays(roomDays, f.from, f.to)) {
    row(r.subspaceId).gameMs += r.gameMs;
    row(r.subspaceId).stays += r.stays;
  }
  for (const r of inDays(guests, f.from, f.to)) row(r.subspaceId).guests.add(r.userId);
  const byId = new Map(subs.map((s) => [s.id, s]));
  const all: RoomsTopRow[] = [...per].map(([id, v]) => {
    const s = byId.get(id);
    return { id, handle: s?.handle ?? null, name: s?.name ?? null, owner: s?.owner ?? null, guests: v.guests.size, gameMs: v.gameMs, stays: v.stays };
  });
  const pick = new Set<RoomsTopRow>();
  for (const key of ['guests', 'gameMs', 'stays'] as const) for (const r of [...all].sort((x, y) => y[key] - x[key]).slice(0, TOP)) if (r[key] > 0) pick.add(r);
  return { ...frameOf(period, f), now: totals(f.from, f.to), before: f.prev ? totals(f.prev.from, f.prev.to) : null, days, access, top: [...pick] };
}

/** «Общение и творчество»: guestbooks, stickers, achievements, badges and Матии. */
export function socialReport(db: AppDatabase, period: Period, day: string | null, nowMs = Date.now()): SocialReport {
  const f = periodFrame(db, period, day, nowMs);
  const earliest = [f.from, f.prev?.from ?? f.from, f.spans[0]!.from].sort()[0]!;
  const latest = [f.to, f.spans.at(-1)!.to].sort().at(-1)!;
  const s = db.statSocial(dayStartMs(earliest), dayStartMs(latest) + DAY_MS);
  const totals = (a: string, b: string): SocialTotals => {
    const entries = s.entries.filter((e) => within(e.ms, a, b));
    return {
      entries: entries.length,
      drawn: entries.filter((e) => e.drawn).length,
      stickers: s.stickers.filter((ms) => within(ms, a, b)).length,
      achievements: s.achievements.filter((ms) => within(ms, a, b)).length,
      badges: s.badges.filter((x) => within(x.ms, a, b)).length,
      matias: s.matias.filter((x) => within(x.ms, a, b)).length,
    };
  };
  const count = <T>(items: T[], key: (x: T) => string) => {
    const m = new Map<string, number>();
    for (const x of items) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  return {
    ...frameOf(period, f),
    now: totals(f.from, f.to),
    before: f.prev ? totals(f.prev.from, f.prev.to) : null,
    days: f.spans.map((x) => ({ ...x, ...totals(x.from, x.to), future: x.from > f.today })),
    badges: count(s.badges.filter((x) => within(x.ms, f.from, f.to)), (x) => x.id).map(([id, n]) => ({ id, name: s.badgeNames[id] ?? { ru: id, en: id }, count: n })),
    temperaments: count(s.matias.filter((x) => within(x.ms, f.from, f.to)), (x) => x.profile).map(([id, n]) => ({ id, count: n })),
  };
}

/** «Топы»: the first 10 players by each measure; admins and the tutorial's guide take no place. */
export function topsReport(db: AppDatabase, period: Period, day: string | null, nowMs = Date.now()): TopsReport {
  const f = periodFrame(db, period, day, nowMs);
  const people = db.statPeople();
  const counts = db.statTopCounts(f.from, f.to, dayStartMs(f.from), dayStartMs(f.to) + DAY_MS);
  const tops = {} as TopsReport['tops'];
  for (const [metric, rows] of Object.entries(counts) as [TopMetric, { userId: string; n: number }[]][]) {
    tops[metric] = rows
      .flatMap((r) => {
        const p = people.get(r.userId);
        return p && !p.admin && p.username !== GUIDE_USERNAME && r.n > 0 ? [{ username: p.username, n: r.n }] : [];
      })
      .sort((a, b) => b.n - a.n || a.username.localeCompare(b.username))
      .slice(0, TOP);
  }
  return { ...frameOf(period, f), tops };
}

/**
 * «Социология», the admin's statistics: what the server's report of «Активность» holds
 * (server/sociologyReport.ts builds it, the admin screen draws it). Days are Moscow's, weeks go
 * Monday to Sunday, days are "2026-11-11".
 */
export type SociologyPeriod = 'day' | 'week' | 'all';

export interface ActivityTotals {
  /** Different accounts inside a subspace. */
  players: number;
  /** Different accounts on the site at all (playing counts). */
  siteUsers: number;
  /** The most online at once: inside subspaces, and all (playing or on the site). */
  peakGame: number;
  peakAll: number;
  gameMs: number;
  siteMs: number;
  /** Accounts made in the period, and of them: finished the tutorial, ever been inside a subspace. */
  registered: number;
  tutorial: number;
  entered: number;
  /** Of those made in the period: back the next day, back within a week. */
  back1: number;
  back7: number;
}

export interface ActivityBucket {
  from: string;
  to: string;
  players: number;
  siteUsers: number;
  gameMs: number;
  siteMs: number;
  registered: number;
  /** Accounts there were by the bucket's end. */
  totalUsers: number;
  peakGame: number | null;
  peakAll: number | null;
  avgGame: number | null;
  avgAll: number | null;
  /** Every count of it came from the play history: who was only on the site is unknown. */
  rebuilt: boolean;
  /** Not come yet. */
  future: boolean;
}

export interface ActivityHour {
  hourMs: number;
  peakGame: number | null;
  peakAll: number | null;
  avgGame: number | null;
  avgAll: number | null;
  rebuilt: boolean;
  future: boolean;
}

export interface ActivityReport {
  period: SociologyPeriod;
  from: string;
  to: string;
  prev: { from: string; to: string } | null;
  today: string;
  /** The earliest day there is anything about (the ← arrow stops there). */
  firstDay: string;
  /** Since when time on the site is counted; before it only those who played are known. */
  siteSince: string | null;
  bucket: 'day' | 'week';
  now: ActivityTotals;
  before: ActivityTotals | null;
  /** «День» only: its 24 hours. */
  hours: ActivityHour[] | null;
  /** The charts by day: 14 days up to «День», the week, or everything (by weeks when long). */
  days: ActivityBucket[];
}

/** The frame every report of «Социология» shares. */
export interface SociologyFrame {
  period: SociologyPeriod;
  from: string;
  to: string;
  prev: { from: string; to: string } | null;
  today: string;
  firstDay: string;
  bucket: 'day' | 'week';
}

/** «Сабспейсы»: made, guests, access, the most visited. */
export interface RoomsTotals {
  /** Subspaces made in the period (those still there). */
  created: number;
  /** Stays begun in someone else's subspace. */
  stays: number;
  /** Different subspaces that had a guest, and different guests. */
  visited: number;
  guests: number;
}

export interface RoomsBucket {
  from: string;
  to: string;
  created: number;
  /** Subspaces there were by the bucket's end. */
  total: number;
  stays: number;
  visited: number;
  guests: number;
  future: boolean;
}

export interface RoomsTopRow {
  id: string;
  /** null when the subspace has since been deleted. */
  handle: string | null;
  name: string | null;
  owner: string | null;
  guests: number;
  gameMs: number;
  stays: number;
}

export interface RoomsReport extends SociologyFrame {
  now: RoomsTotals;
  before: RoomsTotals | null;
  days: RoomsBucket[];
  /** How many subspaces have each access now; the password ones counted apart too. */
  access: { public: number; link: number; whitelist: number; private: number; password: number };
  /** The top 10 by guests, by time inside and by stays, together (each row once). */
  top: RoomsTopRow[];
}

/** «Общение и творчество». */
export interface SocialTotals {
  entries: number;
  drawn: number;
  stickers: number;
  achievements: number;
  badges: number;
  matias: number;
}

export interface SocialBucket extends SocialTotals {
  from: string;
  to: string;
  future: boolean;
}

export interface SocialReport extends SociologyFrame {
  now: SocialTotals;
  before: SocialTotals | null;
  days: SocialBucket[];
  /** Badges given in the period, the most given first. */
  badges: { id: string; name: { ru: string; en: string }; count: number }[];
  /** Матии made in the period by temperament ("_custom" = a temperament of the player's own), the most first. */
  temperaments: { id: string; count: number }[];
}

/** What the tops of «Социология» rank by, in their cards: Время, Строители, Общительные, Коллекционеры. */
export const TOP_GROUPS = {
  time: ['game', 'site'],
  builders: ['subspaces', 'guests', 'objects'],
  social: ['entries', 'stickers', 'visited'],
  collectors: ['achievements', 'badges'],
} as const;
export type TopGroup = keyof typeof TOP_GROUPS;
export type TopMetric = (typeof TOP_GROUPS)[TopGroup][number];

export interface TopsReport extends SociologyFrame {
  /** The first 10 of each (admins and the tutorial's guide left out), the biggest first. */
  tops: Record<TopMetric, { username: string; n: number }[]>;
}

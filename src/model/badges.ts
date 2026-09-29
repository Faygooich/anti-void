/** What a profile counts about its player (the server works it out). */
export interface ProfileStats {
  /** Subspaces they own. */
  rooms: number;
  /** Different players who have been inside their subspaces. */
  guests: number;
  /** Drawings guests left in their subspaces' guestbooks. */
  drawings: number;
  /** Stickers others stuck on their profile (hanging or in the archive). */
  stickers: number;
  /** Time spent inside subspaces, seconds. */
  playedSeconds: number;
  /** Матии they have made. */
  matias: number;
}

export const emptyStats = (): ProfileStats => ({ rooms: 0, guests: 0, drawings: 0, stickers: 0, playedSeconds: 0, matias: 0 });

/** Badges, in the order they are shown. */
export const BADGES = ['admin', 'moderator', 'year', 'firstRoom', 'guests10', 'guests100', 'drawings10', 'drawings100'] as const;
export type Badge = (typeof BADGES)[number];

const YEAR_MS = 365 * 24 * 3600_000;

/** Badges come by themselves, for what the player has done (and staff for being staff). */
export function badgesFor(stats: ProfileStats, role: 'user' | 'moderator' | 'admin', createdAt: string, now = Date.now()): Badge[] {
  const has: Record<Badge, boolean> = {
    admin: role === 'admin',
    moderator: role === 'moderator',
    year: now - Date.parse(createdAt) >= YEAR_MS,
    firstRoom: stats.rooms >= 1,
    guests10: stats.guests >= 10 && stats.guests < 100,
    guests100: stats.guests >= 100,
    drawings10: stats.drawings >= 10 && stats.drawings < 100,
    drawings100: stats.drawings >= 100,
  };
  return BADGES.filter((b) => has[b]);
}

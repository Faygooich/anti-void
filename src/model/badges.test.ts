import { describe, expect, it } from 'vitest';
import { badgesFor, emptyStats } from './badges';

describe('badges', () => {
  const now = Date.parse('2026-09-29T00:00:00Z');
  it('come for what the player has done; the bigger step replaces the smaller', () => {
    expect(badgesFor(emptyStats(), 'user', '2026-09-01T00:00:00Z', now)).toEqual([]);
    expect(badgesFor({ ...emptyStats(), rooms: 2, guests: 12, drawings: 150 }, 'user', '2026-09-01T00:00:00Z', now)).toEqual(['firstRoom', 'guests10', 'drawings100']);
  });
  it('staff and old-timers get theirs', () => {
    expect(badgesFor(emptyStats(), 'admin', '2025-01-01T00:00:00Z', now)).toEqual(['admin', 'year']);
    expect(badgesFor(emptyStats(), 'moderator', '2026-01-01T00:00:00Z', now)).toEqual(['moderator']);
  });
});

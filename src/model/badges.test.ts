import { describe, expect, it } from 'vitest';
import { autoEligible, badgeBoardSchema, badgeDataSchema, BUILTIN_BADGES, emptyStats, hangingIds } from './badges';

describe('badges', () => {
  const now = Date.parse('2026-09-29T00:00:00Z');
  it('come by themselves for numbers, account age and the staff role', () => {
    const stats = { ...emptyStats(), rooms: 2, guests: 12, drawings: 150, playedSeconds: 7200 };
    expect(autoEligible({ kind: 'stat', stat: 'guests', min: 10 }, stats, 'user', '2026-09-01T00:00:00Z', now)).toBe(true);
    expect(autoEligible({ kind: 'stat', stat: 'guests', min: 100 }, stats, 'user', '2026-09-01T00:00:00Z', now)).toBe(false);
    expect(autoEligible({ kind: 'stat', stat: 'hours', min: 2 }, stats, 'user', '2026-09-01T00:00:00Z', now)).toBe(true);
    expect(autoEligible({ kind: 'age', days: 365 }, stats, 'user', '2025-01-01T00:00:00Z', now)).toBe(true);
    expect(autoEligible({ kind: 'age', days: 365 }, stats, 'user', '2026-01-01T00:00:00Z', now)).toBe(false);
    expect(autoEligible({ kind: 'role', role: 'moderator' }, stats, 'moderator', '2026-01-01T00:00:00Z', now)).toBe(true);
    expect(autoEligible({ kind: 'role', role: 'admin' }, stats, 'moderator', '2026-01-01T00:00:00Z', now)).toBe(false);
  });
  it('given another way are not decided here', () => {
    expect(autoEligible({ kind: 'manual' }, emptyStats(), 'admin', '2020-01-01T00:00:00Z', now)).toBeNull();
    expect(autoEligible({ kind: 'event', event: 'cereteelCatch' }, emptyStats(), 'admin', '2020-01-01T00:00:00Z', now)).toBeNull();
    expect(autoEligible({ kind: 'firstCreators', n: 100 }, emptyStats(), 'admin', '2020-01-01T00:00:00Z', now)).toBeNull();
  });
  it('built in ones are all valid, admin and moderator differ', () => {
    const parsed = BUILTIN_BADGES.map((b) => badgeDataSchema.parse(b.data));
    const admin = parsed[BUILTIN_BADGES.findIndex((b) => b.id === 'admin')]!;
    const mod = parsed[BUILTIN_BADGES.findIndex((b) => b.id === 'moderator')]!;
    expect(admin.fallback.glyph).not.toBe(mod.fallback.glyph);
    expect(new Set(BUILTIN_BADGES.map((b) => b.id)).size).toBe(BUILTIN_BADGES.length);
  });
});

describe('the plate', () => {
  const pin = (id: string) => ({ id, x: 50, y: 50, rot: 0 });
  it('hangs the placed ones first, then the newest not taken off, with no count limit but the safety cap', () => {
    const board = badgeBoardSchema.parse({ pins: [pin('b'), pin('gone')], stowed: ['c'] });
    expect(hangingIds(board, ['a', 'b', 'c', 'd'])).toEqual(['b', 'a', 'd']);
    const many = Array.from({ length: 20 }, (_, i) => `x${i}`);
    expect(hangingIds(badgeBoardSchema.parse({}), many)).toHaveLength(20);
  });
});

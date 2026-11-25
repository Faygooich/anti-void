import { describe, expect, it, vi } from 'vitest';
import { readSeasonShift } from './season';

describe('readSeasonShift', () => {
  const now = Date.parse('2026-11-18T12:00:00+03:00');

  it('is 0 without the variable', () => {
    expect(readSeasonShift({}, false, now)).toBe(0);
  });

  it('moves a local server to a Moscow time', () => {
    expect(readSeasonShift({ SEASON_SHIFT: '2026-12-31T10:00' }, false, now)).toBe(Date.parse('2026-12-31T10:00:00+03:00') - now);
  });

  it('is refused on the hosting and in production', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readSeasonShift({ SEASON_SHIFT: '2026-12-31T10:00' }, true, now)).toBe(0);
    expect(readSeasonShift({ SEASON_SHIFT: '2026-12-31T10:00', NODE_ENV: 'production' }, false, now)).toBe(0);
    expect(readSeasonShift({ SEASON_SHIFT: 'soon' }, false, now)).toBe(0);
    warn.mockRestore();
  });
});

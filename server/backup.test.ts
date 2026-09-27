import { describe, expect, it } from 'vitest';
import { backupCaption, backupDue, moscowClock, parseTime, splitIntoParts } from './backup';

const utc = (iso: string) => Date.parse(iso);

describe('daily backup schedule', () => {
  it('uses Moscow time, UTC+3', () => {
    expect(moscowClock(utc('2026-09-27T12:00:00Z'))).toEqual({ day: '2026-09-27', minutes: 15 * 60 });
    expect(moscowClock(utc('2026-09-27T22:30:00Z'))).toEqual({ day: '2026-09-28', minutes: 90 });
  });

  it('is due from 15:00 Moscow until sent that day', () => {
    const at = parseTime('15:00');
    expect(backupDue(utc('2026-09-27T11:59:00Z'), at, null)).toBe(false);
    expect(backupDue(utc('2026-09-27T12:00:00Z'), at, '2026-09-26')).toBe(true);
    expect(backupDue(utc('2026-09-27T18:00:00Z'), at, '2026-09-27')).toBe(false);
    // Missed while the server was down: sent on the next start the same day.
    expect(backupDue(utc('2026-09-27T19:00:00Z'), at, '2026-09-26')).toBe(true);
  });

  it('rejects a malformed time', () => {
    expect(() => parseTime('25:00')).toThrow();
    expect(() => parseTime('3pm')).toThrow();
    expect(parseTime('9:05')).toBe(9 * 60 + 5);
  });
});

describe('splitIntoParts', () => {
  it('keeps each part under the limit, in order', () => {
    const f = (size: number) => ({ size });
    expect(splitIntoParts([f(10), f(30), f(50), f(20), f(90)], 60).map((p) => p.map((x) => x.size))).toEqual([[10, 30], [50], [20], [90]]);
    expect(splitIntoParts([], 60)).toEqual([]);
  });
});

describe('backupCaption', () => {
  const base = {
    day: '2026-09-27', minutes: 15 * 60, part: 1, parts: 1, fileName: 'anti-void-2026-09-27.zip',
    archiveBytes: 3 * 1024 * 1024, files: 12, dataBytes: 5 * 1024 * 1024,
    stats: { users: 12, matias: 30, subspaces: 8, guestbook: 5 },
  };

  it('shows the counts with the change since the last backup', () => {
    const text = backupCaption({ ...base, previous: { users: 10, matias: 31, subspaces: 8, guestbook: 5 } });
    expect(text).toContain('27 сентября 2026, 15:00 МСК');
    expect(text).toContain('Аккаунты — <b>12</b> <i>(+2)</i>');
    expect(text).toContain('Матии — <b>30</b> <i>(−1)</i>');
    expect(text).toContain('Подпространства — <b>8</b>\n');
    expect(text).toContain('3,0 МБ');
  });

  it('keeps later parts short', () => {
    const text = backupCaption({ ...base, previous: null, part: 2, parts: 3 });
    expect(text.split('\n')).toHaveLength(3);
    expect(text).toContain('Часть <b>2</b> из 3');
  });
});

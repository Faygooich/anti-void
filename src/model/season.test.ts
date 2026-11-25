import { describe, expect, it } from 'vitest';
import { atLeast, duskAt, moscowMidnight, NY2027, NY2027_PHOTO, photoOpenAt, SEASON_STAGES, seasonAt } from './season';

const msk = (iso: string) => Date.parse(`${iso}+03:00`);

describe('seasonAt', () => {
  it('is plain before the first stage', () => {
    expect(seasonAt(msk('2026-11-18T23:59:59.999'))).toMatchObject({ stage: 0, event: false });
  });

  it('switches every stage exactly at Moscow midnight', () => {
    let prev = 0;
    for (const s of SEASON_STAGES) {
      const t = moscowMidnight(s.from);
      expect(seasonAt(t - 1).stage).toBe(prev);
      expect(seasonAt(t).stage).toBe(s.n);
      prev = s.n;
    }
  });

  it('keeps 24.12 through the quiet days, 29.12 to the end of 4.01, then takes it all off (5.01)', () => {
    for (const d of ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28']) expect(seasonAt(msk(`${d}T15:00`)).stage).toBe(11);
    expect(seasonAt(msk('2027-01-04T23:59:59.999')).stage).toBe(12);
    expect(seasonAt(msk('2027-01-05T00:00')).stage).toBe(0);
    expect(seasonAt(msk('2027-01-05T12:00')).stage).toBe(0);
  });

  it('holds the decorations from 31.12 00:00 up to but not at 3.01 00:00', () => {
    expect(seasonAt(msk('2026-12-30T23:59:59.999')).event).toBe(false);
    expect(seasonAt(msk('2026-12-31T00:00')).event).toBe(true);
    expect(seasonAt(msk('2027-01-02T23:59:59.999')).event).toBe(true);
    expect(seasonAt(msk('2027-01-03T00:00')).event).toBe(false);
    expect(NY2027.to - NY2027.from).toBe(3 * 86_400_000);
  });

  it('keeps the gift, the badge and the photo open through the whole of 4.01', () => {
    expect(photoOpenAt(msk('2026-12-30T23:59:59.999'))).toBe(false);
    expect(seasonAt(msk('2026-12-31T00:00')).photo).toBe(true);
    expect(seasonAt(msk('2027-01-03T12:00'))).toMatchObject({ event: false, photo: true });
    expect(photoOpenAt(msk('2027-01-04T23:59:59.999'))).toBe(true);
    expect(seasonAt(msk('2027-01-05T00:00')).photo).toBe(false);
    expect(NY2027_PHOTO.to - NY2027_PHOTO.from).toBe(5 * 86_400_000);
  });

  it('never repeats the event a year later', () => {
    expect(seasonAt(msk('2027-12-31T12:00')).event).toBe(false);
  });

  it('names the nearest change', () => {
    expect(seasonAt(msk('2026-11-18T10:00')).nextChangeMs).toBe(moscowMidnight('2026-11-19'));
    expect(seasonAt(msk('2026-12-29T10:00')).nextChangeMs).toBe(NY2027.from);
    expect(seasonAt(msk('2027-01-01T10:00')).nextChangeMs).toBe(NY2027.to);
    expect(seasonAt(msk('2027-01-03T10:00')).nextChangeMs).toBe(NY2027_PHOTO.to);
    expect(seasonAt(msk('2027-01-05T10:00')).nextChangeMs).toBe(Infinity);
  });

  it('answers atLeast by stage', () => {
    const s = seasonAt(msk('2026-12-15T10:00'));
    expect(atLeast(s, 'tree')).toBe(true);
    expect(atLeast(s, 'toys')).toBe(false);
  });
});

describe('duskAt', () => {
  it('darkens 0.01 a day from 17.12, is 0.6 through the whole event, then is gone', () => {
    expect(duskAt(msk('2026-12-16T23:59:59'))).toBe(0);
    expect(duskAt(msk('2026-12-17T00:00'))).toBeCloseTo(0.01);
    expect(duskAt(msk('2026-12-24T12:00'))).toBeCloseTo(0.08);
    expect(duskAt(msk('2026-12-30T23:59'))).toBeCloseTo(0.14);
    expect(duskAt(msk('2026-12-31T00:00'))).toBeCloseTo(0.6);
    expect(duskAt(msk('2026-12-31T12:00'))).toBeCloseTo(0.6);
    expect(duskAt(msk('2027-01-02T23:59'))).toBeCloseTo(0.6);
    expect(duskAt(msk('2027-01-03T00:00'))).toBe(0);
  });
});

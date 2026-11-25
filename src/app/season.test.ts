import { describe, expect, it } from 'vitest';
import { NY2027_PHOTO, seasonAt } from '../model/season';
import { decorOf } from './season';

describe('«Новогоднее оформление» switched off', () => {
  it('takes every decoration away in the event, keeps the gifts and the photo open', () => {
    const s = seasonAt(NY2027_PHOTO.from + 3_600_000);
    expect(s.event && s.photo && s.stage > 0).toBe(true);
    const off = decorOf(s, false);
    expect(off.stage).toBe(0);
    expect(off.event).toBe(false);
    expect(off.photo).toBe(true);
    expect(decorOf(s, true)).toBe(s);
  });

  it('does nothing before the event (the switch is only offered 31.12-4.01)', () => {
    const s = seasonAt(NY2027_PHOTO.from - 3_600_000);
    expect(decorOf(s, false)).toBe(s);
  });
});

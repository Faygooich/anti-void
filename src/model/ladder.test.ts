import { describe, expect, it } from 'vitest';
import { nextStep } from './ladder';

describe('the ladder hint', () => {
  it('gives four warnings, then mutes growing, then a week ban, then a ban for good', () => {
    expect([0, 1, 2, 3].map((n) => nextStep(n).kind)).toEqual(['warn', 'warn', 'warn', 'warn']);
    expect(nextStep(4)).toEqual({ kind: 'mute', minutes: 10 });
    expect(nextStep(5)).toEqual({ kind: 'mute', minutes: 60 });
    expect(nextStep(6)).toEqual({ kind: 'mute', minutes: 1440 });
    expect(nextStep(7)).toEqual({ kind: 'mute', minutes: 10080 });
    expect(nextStep(8)).toEqual({ kind: 'ban', minutes: 7 * 1440 });
    expect(nextStep(9)).toEqual({ kind: 'ban', minutes: null });
    expect(nextStep(40)).toEqual({ kind: 'ban', minutes: null });
  });
});

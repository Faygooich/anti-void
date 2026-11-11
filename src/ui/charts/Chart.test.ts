import { describe, expect, it } from 'vitest';
import { niceMax, tickText } from './Chart';

const ticks = (max: number, integer = false, unit?: string) => {
  const { step } = niceMax(max, integer);
  return [0, 1, 2, 3, 4].map((i) => tickText(i * step, step, unit));
};

describe('chart axis', () => {
  it('round steps, never two ticks alike', () => {
    expect(ticks(0)).toEqual(['0', '1', '2', '3', '4']);
    expect(ticks(39)).toEqual(['0', '10', '20', '30', '40']);
    expect(ticks(2.1, false, 'ч')).toEqual(['0', '1 ч', '2 ч', '3 ч', '4 ч']);
    expect(ticks(1.9, false, 'ч')).toEqual(['0', '0.5 ч', '1 ч', '1.5 ч', '2 ч']);
    expect(ticks(0.22)).toEqual(['0', '0.1', '0.2', '0.3', '0.4']);
    expect(ticks(0.09)).toEqual(['0', '0.025', '0.05', '0.075', '0.1']);
    for (const max of [0.3, 0.7, 1.3, 7, 13, 77, 113, 999]) expect(new Set(ticks(max)).size).toBe(5);
  });

  it('counts step by whole numbers', () => {
    expect(ticks(1, true)).toEqual(['0', '1', '2', '3', '4']);
    expect(ticks(3, true)).toEqual(['0', '1', '2', '3', '4']);
    expect(ticks(9, true)).toEqual(['0', '3', '6', '9', '12']);
  });
});

import { describe, expect, it } from 'vitest';
import { evalNumber } from './mathExpr';

describe('arithmetic in number fields', () => {
  it('reads plain numbers as before', () => {
    expect(evalNumber('12')).toBe(12);
    expect(evalNumber('-1,5')).toBe(-1.5);
    expect(evalNumber('.5')).toBe(0.5);
    expect(evalNumber('3.')).toBe(3);
  });

  it('counts with the usual order and brackets', () => {
    expect(evalNumber('1.5+2')).toBe(3.5);
    expect(evalNumber('2+3*4')).toBe(14);
    expect(evalNumber('(2+3)*4')).toBe(20);
    expect(evalNumber('10/4')).toBe(2.5);
    expect(evalNumber('2^3')).toBe(8);
    expect(evalNumber('-2^2')).toBe(-4);
    expect(evalNumber('4 - -1')).toBe(5);
    expect(evalNumber('3 × 2 ÷ 4')).toBe(1.5);
    expect(evalNumber('−45° + 10')).toBe(-35);
    expect(evalNumber('1,5*2')).toBe(3);
  });

  it('gives up on what is not a sum', () => {
    for (const bad of ['', 'abc', '1+', '(1+2', '1/0', '2**3', '1 2']) expect(evalNumber(bad)).toBeNull();
  });
});

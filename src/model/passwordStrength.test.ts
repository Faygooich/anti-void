import { describe, expect, it } from 'vitest';
import { passwordFill, passwordLevel } from './passwordStrength';

describe('passwordLevel', () => {
  it('calls short, one-kind, common and name-like passwords weak', () => {
    expect(passwordLevel('abc12')).toBe('weak');
    expect(passwordLevel('12345678')).toBe('weak');
    expect(passwordLevel('abcdefghijkl')).toBe('weak');
    expect(passwordLevel('Qwerty123')).toBe('weak');
    expect(passwordLevel('matia_fan99', 'matia_fan')).toBe('weak');
  });
  it('calls 8+ of two kinds medium and 12+ or three kinds strong', () => {
    expect(passwordLevel('secret-pass')).toBe('medium');
    expect(passwordLevel('котик2024')).toBe('medium');
    expect(passwordLevel('longer-secret-pass')).toBe('strong');
    expect(passwordLevel('Kot1k-24')).toBe('strong');
  });
});

describe('passwordFill', () => {
  it('is empty for nothing and grows with the level', () => {
    expect(passwordFill('')).toBe(0);
    const weak = passwordFill('abc');
    const medium = passwordFill('secret-pass');
    const strong = passwordFill('Kot1k-24-long-one');
    expect(weak).toBeLessThan(medium);
    expect(medium).toBeLessThan(strong);
    expect(strong).toBeLessThanOrEqual(1);
  });
});

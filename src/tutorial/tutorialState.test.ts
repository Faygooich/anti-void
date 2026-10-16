import { afterEach, describe, expect, it } from 'vitest';
import { setTutorialState, showsCircle, tutorialKey, tutorialState } from './tutorialState';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  },
});

describe('tutorial state', () => {
  afterEach(() => store.clear());

  it('is unanswered for a new account and for junk', () => {
    expect(tutorialState('a1')).toBeNull();
    store.set(tutorialKey('a1'), 'maybe');
    expect(tutorialState('a1')).toBeNull();
  });

  it('is kept per account', () => {
    setTutorialState('a1', 'declined');
    expect(tutorialState('a1')).toBe('declined');
    expect(tutorialState('a2')).toBeNull();
  });

  it('keeps the circle until the tutorial is done', () => {
    expect(showsCircle(null)).toBe(false);
    expect(showsCircle('declined')).toBe(true);
    expect(showsCircle('started')).toBe(true);
    expect(showsCircle('done')).toBe(false);
  });
});

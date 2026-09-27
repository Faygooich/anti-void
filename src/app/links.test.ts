import { describe, expect, it } from 'vitest';
import { addressFor, linkTarget } from './links';

describe('links to players and subspaces', () => {
  it('reads /@name, the older ?join=@name and nothing else', () => {
    expect(linkTarget({ pathname: '/@FayGooich', search: '' })).toBe('@faygooich');
    expect(linkTarget({ pathname: '/@garden/', search: '' })).toBe('@garden');
    expect(linkTarget({ pathname: '/', search: '?join=@garden&server=x' })).toBe('@garden');
    expect(linkTarget({ pathname: '/', search: '' })).toBeNull();
    expect(linkTarget({ pathname: '/@a/b', search: '' })).toBeNull();
    expect(linkTarget({ pathname: '/assets/x.js', search: '' })).toBeNull();
  });

  it('writes /@name and / keeping other parameters', () => {
    expect(addressFor('garden', 'https://anti-void.ru/?join=@old&e2e=1')).toBe('https://anti-void.ru/@garden?e2e=1');
    expect(addressFor(null, 'https://anti-void.ru/@garden?e2e=1#x')).toBe('https://anti-void.ru/?e2e=1');
  });
});

describe('share links', () => {
  it('are /@name with only ?server= when the server is elsewhere', async () => {
    const { shareLink } = await import('./links');
    Object.assign(globalThis, { location: new URL('https://anti-void.ru/@garden?e2e=1') });
    expect(shareLink('garden', 'https://anti-void.ru')).toBe('https://anti-void.ru/@garden');
    expect(shareLink('garden', 'https://other.example')).toBe('https://anti-void.ru/@garden?server=https%3A%2F%2Fother.example');
  });
});

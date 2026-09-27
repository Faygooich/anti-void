import { describe, expect, it } from 'vitest';
import { clientIp, normalizeIp } from './ip';

const req = (remoteAddress: string | undefined, xff?: string | string[]) => ({
  socket: { remoteAddress } as never,
  headers: xff === undefined ? {} : { 'x-forwarded-for': xff },
});

describe('normalizeIp', () => {
  it('unwraps IPv4-mapped IPv6 addresses', () => {
    expect(normalizeIp('::ffff:10.0.0.7')).toBe('10.0.0.7');
    expect(normalizeIp('::FFFF:10.0.0.7')).toBe('10.0.0.7');
    expect(normalizeIp('2001:db8::1')).toBe('2001:db8::1');
    expect(normalizeIp(' 1.2.3.4 ')).toBe('1.2.3.4');
  });
});

describe('clientIp', () => {
  it('uses the socket without trusted proxies, ignoring the header', () => {
    expect(clientIp(req('::ffff:192.168.1.5', '6.6.6.6'), 0)).toBe('192.168.1.5');
  });

  it('takes the entry the nearest trusted proxy appended', () => {
    expect(clientIp(req('10.1.0.1', '203.0.113.9'), 1)).toBe('203.0.113.9');
    // A client forging the header only adds entries on the left.
    expect(clientIp(req('10.1.0.1', '6.6.6.6, 203.0.113.9'), 1)).toBe('203.0.113.9');
    expect(clientIp(req('10.1.0.1', '6.6.6.6, 203.0.113.9, 10.2.0.1'), 2)).toBe('203.0.113.9');
    expect(clientIp(req('10.1.0.1', ['6.6.6.6', '::ffff:203.0.113.9']), 1)).toBe('203.0.113.9');
  });

  it('falls back to the socket when the header is missing or too short', () => {
    expect(clientIp(req('10.1.0.1'), 1)).toBe('10.1.0.1');
    expect(clientIp(req('10.1.0.1', ' , '), 1)).toBe('10.1.0.1');
    expect(clientIp(req('10.1.0.1', '203.0.113.9'), 2)).toBe('10.1.0.1');
    expect(clientIp(req(undefined), 0)).toBe('?');
  });
});

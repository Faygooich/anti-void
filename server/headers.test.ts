import { describe, expect, it } from 'vitest';
import { securityHeaders } from './headers';

describe('Security #12: response headers', () => {
  it('a page is never framed by another site and its type is never guessed', () => {
    const h = securityHeaders({ headers: {} }, true);
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Content-Security-Policy']).toBe("frame-ancestors 'self'");
    expect(h['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(h['Strict-Transport-Security']).toBeUndefined();
  });

  it('HTTPS is pinned only for a visitor who came over HTTPS (not on a LAN address)', () => {
    expect(securityHeaders({ headers: { 'x-forwarded-proto': 'https' } }, false)['Strict-Transport-Security']).toBe('max-age=15552000');
    expect(securityHeaders({ headers: { 'x-forwarded-proto': 'http' } }, false)['Strict-Transport-Security']).toBeUndefined();
    expect(securityHeaders({ headers: {} }, false)['Content-Security-Policy']).toBeUndefined();
  });
});

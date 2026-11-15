/**
 * Response headers that keep the game's pages and API answers from being misread or framed:
 * no type guessing, no page of the game inside someone else's frame (clickjacking), no full
 * address of a room leaked to other sites, and HTTPS only once the visitor came over HTTPS.
 */
import type { IncomingMessage } from 'node:http';

/** For every answer. */
export const BASE_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

/** For pages (HTML): never inside another site's frame. */
export const PAGE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': "frame-ancestors 'self'",
  'X-Frame-Options': 'SAMEORIGIN',
};

/** Behind the hosting's HTTPS proxy the browser is told to stay on HTTPS; on a LAN address (plain HTTP) nothing is said. */
export function transportHeaders(req: Pick<IncomingMessage, 'headers'>): Record<string, string> {
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]!.trim();
  return proto === 'https' ? { 'Strict-Transport-Security': 'max-age=15552000' } : {};
}

/** The headers of one answer. */
export function securityHeaders(req: Pick<IncomingMessage, 'headers'>, page: boolean): Record<string, string> {
  return { ...BASE_HEADERS, ...(page ? PAGE_HEADERS : {}), ...transportHeaders(req) };
}

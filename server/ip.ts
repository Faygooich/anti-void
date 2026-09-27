import type { IncomingMessage } from 'node:http';

/** "::ffff:1.2.3.4" (an IPv4 address on a dual-stack socket) → "1.2.3.4". */
export function normalizeIp(ip: string): string {
  const s = ip.trim();
  return /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(s) ? s.slice(7) : s;
}

/**
 * The address of the person on the other end. Behind `trustedHops` reverse proxies (Amvera's
 * envoy: 1) the socket is the proxy, so the address comes from X-Forwarded-For — the entry the
 * nearest trusted proxy appended, counting from the right. Entries further left are whatever the
 * client sent and are never trusted. Without proxies (or a header too short to hold the proxy's
 * entry) the socket address is used.
 */
export function clientIp(req: Pick<IncomingMessage, 'headers' | 'socket'>, trustedHops: number): string {
  const socketIp = normalizeIp(req.socket.remoteAddress ?? '?');
  if (trustedHops <= 0) return socketIp;
  const header = req.headers['x-forwarded-for'];
  const list = (Array.isArray(header) ? header.join(',') : (header ?? ''))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const entry = list[list.length - trustedHops];
  return entry ? normalizeIp(entry) : socketIp;
}

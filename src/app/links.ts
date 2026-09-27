import { IS_PAGES } from '../config/target';

/**
 * Addresses of players and subspaces. On a server it is anti-void.ru/@name — a player's profile,
 * else a subspace (they share one @name space). The GitHub Pages edition is static hosting with
 * no such paths, so it keeps the older ?join=@handle.
 */

const PATH_RE = /^\/@([A-Za-z0-9_]{1,40})\/?$/;

/** "@name" that the address opens — "/@name" or the older "?join=@name" — or null. */
export function linkTarget(loc: { pathname: string; search: string }): string | null {
  const join = new URLSearchParams(loc.search).get('join');
  if (join) return join;
  if (IS_PAGES) return null;
  const m = PATH_RE.exec(loc.pathname);
  return m ? `@${m[1]!.toLowerCase()}` : null;
}

/** This page's address pointing at `name` (null: the main page); other parameters are kept. */
export function addressFor(name: string | null, href: string = location.href): string {
  const url = new URL(href);
  url.hash = '';
  if (IS_PAGES) {
    if (name) url.searchParams.set('join', `@${name}`);
    else url.searchParams.delete('join');
  } else {
    url.searchParams.delete('join');
    url.pathname = name ? `/@${name}` : '/';
  }
  return url.toString();
}

/** A link to share: opens the game at `name` (and on this server, when it isn't the page's own). */
export function shareLink(name: string, serverUrl: string | null): string {
  const url = new URL(addressFor(name));
  for (const key of [...url.searchParams.keys()]) if (key !== 'join') url.searchParams.delete(key);
  if (serverUrl && serverUrl !== location.origin) url.searchParams.set('server', serverUrl);
  return url.toString();
}

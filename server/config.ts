import { existsSync } from 'node:fs';
import path from 'node:path';

/** On Amvera the persistent volume is mounted at /data — and requests arrive through its envoy proxy. */
const onAmvera = existsSync('/data');

/** Server settings, all overridable through environment variables. */
export const SERVER = {
  port: Number(process.env.PORT ?? 8080),
  /** 0.0.0.0 so RadminVPN / Hamachi / LAN peers can reach it, not only localhost. */
  host: process.env.HOST ?? '0.0.0.0',
  /**
   * The database (anti-void.db) and assets are kept here between restarts. On hosting with a
   * persistent volume at /data (Amvera) that is used automatically — everything else in the
   * container is wiped on every deploy.
   */
  dataDir: path.resolve(process.env.DATA_DIR ?? (onAmvera ? '/data' : 'server-data')),
  /** The built game (npm run build). */
  staticDir: path.resolve(process.env.STATIC_DIR ?? 'dist'),
  saveDebounceMs: 1500,
  /** A room nobody is in stays loaded this long, then lives only in the database. */
  idleUnloadMs: 10 * 60_000,
  /** LOWER_WALK_S: a shorter walk in Lowerspace before the music box, only to try the ending out (default 4:13). */
  lowerWalkMs: process.env.LOWER_WALK_S ? Math.max(0, Number(process.env.LOWER_WALK_S)) * 1000 : undefined,
  maxSubspacesPerUser: Number(process.env.MAX_SUBSPACES_PER_USER ?? 30),
  maxMatiasPerUser: Number(process.env.MAX_MATIAS_PER_USER ?? 50),
  openRegistration: (process.env.OPEN_REGISTRATION ?? 'true') !== 'false',
  /** Usernames that are always admins: the server's owners. They appoint moderators themselves. */
  admins: (process.env.ADMINS ?? 'faygooich')
    .split(',')
    .map((s) => s.trim().replace(/^@+/, '').toLowerCase())
    .filter(Boolean),
  /** Origins allowed to use the API from another site (e.g. a GitHub Pages build). */
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  /**
   * How many reverse proxies in front of the server append to X-Forwarded-For (TRUST_PROXY).
   * With 0 the socket address is the client; behind a proxy it would be the proxy for everyone,
   * so rate limits and IP bans would hit the whole site. Amvera (envoy): 1.
   */
  trustProxy: Math.max(0, Math.floor(Number(process.env.TRUST_PROXY ?? (onAmvera ? 1 : 0)) || 0)),
} as const;

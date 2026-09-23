import { existsSync } from 'node:fs';
import path from 'node:path';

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
  dataDir: path.resolve(process.env.DATA_DIR ?? (existsSync('/data') ? '/data' : 'server-data')),
  /** The built game (npm run build). */
  staticDir: path.resolve(process.env.STATIC_DIR ?? 'dist'),
  saveDebounceMs: 1500,
  /** A room nobody is in stays loaded this long, then lives only in the database. */
  idleUnloadMs: 10 * 60_000,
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
} as const;

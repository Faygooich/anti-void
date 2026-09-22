import path from 'node:path';

/** Server settings, all overridable through environment variables. */
export const SERVER = {
  port: Number(process.env.PORT ?? 8080),
  /** 0.0.0.0 so RadminVPN / Hamachi / LAN peers can reach it, not only localhost. */
  host: process.env.HOST ?? '0.0.0.0',
  /** Where hosted subspaces and their assets are kept between restarts. */
  dataDir: path.resolve(process.env.DATA_DIR ?? 'server-data'),
  /** The built game (npm run build). */
  staticDir: path.resolve(process.env.STATIC_DIR ?? 'dist'),
  maxRooms: Number(process.env.MAX_ROOMS ?? 200),
  saveDebounceMs: 1500,
  /** Origins allowed to use the API from another site (e.g. the GitHub Pages build). */
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
} as const;

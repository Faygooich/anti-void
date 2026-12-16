/**
 * Anti-void server. It
 *  1. serves the built game (so LAN friends over RadminVPN/Hamachi just open http://<ip>:8080);
 *  2. keeps accounts, every player's Матии and every subspace in a SQLite database (DATA_DIR);
 *  3. runs the rooms: a subspace's authority lives in this process while anyone is inside.
 */
import { CONSENT_VERSION } from '../src/model/consent';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { APP_VERSION } from '../src/config/app';
import { LOWERSPACE } from '../src/config/lowerspace';
import { PROTOCOL_VERSION } from '../src/config/net';
import { parseClientMessage, type ServerMessage } from '../src/network/protocol';
import { createApi, limitKey } from './api';
import { startAssetGc } from './assetGc';
import { backupSettingsFromEnv, startDailyBackup } from './backup';
import { startCereteelVisits } from './cereteelVisits';
import { SERVER } from './config';
import { AppDatabase } from './db';
import { errorPage, pickLang } from './errorPages';
import { securityHeaders } from './headers';
import { FsAssetRepository } from './fsAssets';
import { startImageMigration } from './imageMigration';
import { startMusicMigration } from './musicMigration';
import { SitePresence } from './presence';
import { roomCacheEpoch } from './roomEpoch';
import { RoomRegistry } from './rooms';
import { SAMPLE_MS, Sociology } from './sociology';
import { clientIp } from './ip';
import { ConnectionCounter, helloFrameOk } from './wsGuard';
import { wsLink } from './wsLink';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/** The build writes `.br` and `.gz` next to these (vite.config.ts); served when the browser takes them. */
const PRECOMPRESSED = new Set(['.html', '.js', '.css', '.svg', '.json', '.webmanifest']);
const ENCODINGS = [
  ['br', '.br'],
  ['gzip', '.gz'],
] as const;
/** A connection that hasn't said HELLO by then is dropped. */
const HELLO_TIMEOUT_MS = 15_000;
const DAY_MS = 24 * 3600_000;

const assets = new FsAssetRepository(path.join(SERVER.dataDir, 'assets'));
const db = new AppDatabase(path.join(SERVER.dataDir, 'anti-void.db'), SERVER.admins);
const rooms = new RoomRegistry(db, assets, SERVER.saveDebounceMs, SERVER.idleUnloadMs, SERVER.lowerWalkMs);
// Browsers keep the rooms they were in and get only what changed since (src/network/roomCache.ts).
const cacheEpoch = roomCacheEpoch(db);
rooms.cacheEpoch = cacheEpoch.epoch;
// «На сайте» and «Социология»: who has the site on screen, and the daily totals kept forever.
const sociology = new Sociology(db, { playingIds: () => rooms.whereIsEveryone().keys(), hereIds: (now) => presence.here(now) });
const presence = new SitePresence(db, (userId, ms, at) => sociology.addSite(userId, ms, at));
const api = createApi(db, rooms, assets, presence, sociology);

/** Encodings the request accepts ("br;q=0" means no). */
function acceptedEncodings(req: IncomingMessage): Set<string> {
  const out = new Set<string>();
  const header = req.headers['accept-encoding'];
  for (const part of (Array.isArray(header) ? header.join(',') : (header ?? '')).split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    const q = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find((v) => v !== undefined);
    if (name && (q === undefined || Number(q) > 0)) out.add(name);
  }
  return out;
}

const isFile = (file: string) => stat(file).then(
  (st) => st.isFile(),
  () => false,
);

/** An error as a page in the game's look (the browser's own plain text for HEAD). */
function sendError(req: IncomingMessage, res: ServerResponse, status: number, missingName?: string): void {
  const html = errorPage(status, pickLang(req.headers['accept-language']), missingName);
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...securityHeaders(req, true) });
  res.end(req.method === 'HEAD' ? undefined : html);
}

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let rel: string;
  try {
    rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
  } catch {
    // "//" isn't a path to URL, "%E0" isn't UTF-8: nothing to serve either way.
    sendError(req, res, 400);
    return;
  }
  // anti-void.ru/@name: a player's profile or a subspace — the game opens it; neither is a 404.
  const at = /^@([A-Za-z0-9_]{1,40})\/?$/.exec(rel);
  if (at) {
    const name = at[1]!.toLowerCase();
    if (!db.resolveName(name)) return sendError(req, res, 404, name);
    // The page's files are relative ("./assets/…"), so "/@name/" would look for them under /@name/.
    if (rel.endsWith('/')) {
      res.writeHead(301, { Location: `/@${at[1]}${new URL(req.url ?? '/', 'http://x').search}` }).end();
      return;
    }
    rel = 'index.html';
  }
  // anti-void.ru/support: «Поддержать игру», the game opens it (also for ЮKassa's moderator and on the way back from paying);
  // /oferta, /refund, /privacy, /rules and /consent open the site's texts in a window over the receipt;
  // /space is «Расширение памяти», a receipt of its own (also given to ЮKassa).
  const supportPage = /^(support|space|oferta|refund|privacy|rules|consent)\/?$/.exec(rel);
  if (supportPage && rel.endsWith('/')) {
    res.writeHead(301, { Location: `/${supportPage[1]}${new URL(req.url ?? '/', 'http://x').search}` }).end();
    return;
  }
  if (supportPage) rel = 'index.html';
  const file = path.resolve(SERVER.staticDir, rel);
  // Refuse anything that resolves outside the static directory.
  if (file !== SERVER.staticDir && !file.startsWith(SERVER.staticDir + path.sep)) {
    sendError(req, res, 403);
    return;
  }
  const st = await stat(file).catch(() => null);
  const target = st?.isDirectory() ? path.join(file, 'index.html') : file;
  if (!st || !(await isFile(target))) {
    if (rel === 'index.html') console.error('No game to serve: run `npm run build` first.');
    sendError(req, res, 404);
    return;
  }
  const ext = path.extname(target).toLowerCase();
  const headers: Record<string, string | number> = {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    // Pages and the service worker are checked every time; hashed assets never change.
    'Cache-Control': ext === '.html' || rel === 'sw.js' ? 'no-cache' : 'public, max-age=31536000, immutable',
    ...securityHeaders(req, ext === '.html'),
  };
  let body = target;
  if (PRECOMPRESSED.has(ext)) {
    headers.Vary = 'Accept-Encoding';
    const accepted = acceptedEncodings(req);
    for (const [encoding, suffix] of ENCODINGS) {
      if (accepted.has(encoding) && (await isFile(target + suffix))) {
        headers['Content-Encoding'] = encoding;
        body = target + suffix;
        break;
      }
    }
  }
  const size = (await stat(body).catch(() => null))?.size;
  if (size !== undefined) headers['Content-Length'] = size;
  // Headers go out only once the file is open, so a file gone in between (a rebuild) is still a clean error.
  const stream = createReadStream(body);
  stream.on('error', (err) => {
    console.error('Serving', body, 'failed:', err.message);
    if (!res.headersSent) sendError(req, res, 500);
    else res.destroy();
  });
  stream.once('open', () => {
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      stream.destroy();
      res.end();
    } else stream.pipe(res);
  });
  res.on('close', () => stream.destroy());
}

/** Last line of defence: a request that fails unexpectedly gets a 500, never an unhandled rejection. */
const guarded = (handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>) => (req: IncomingMessage, res: ServerResponse) => {
  handler(req, res).catch((err: unknown) => {
    console.error(`${req.method} ${req.url} failed:`, err);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Server error');
    else res.destroy();
  });
};
const handleApi = guarded((req, res) => api.handle(req, res));
const handleStatic = guarded(serveStatic);

const http = createServer((req, res) => {
  if (req.url?.startsWith('/api/')) return handleApi(req, res);
  handleStatic(req, res);
});

const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 8 * 1024 * 1024 });

const connections = new ConnectionCounter();

wss.on('connection', (socket, req) => {
  // One address holds only so many connections: the rest are closed before anything is read from them.
  const address = limitKey(clientIp(req, SERVER.trustProxy));
  if (!connections.take(address)) return socket.close(1013, 'too many connections');
  socket.once('close', () => connections.release(address));
  const link = wsLink(socket);
  // A refused HELLO ends the connection: the ERROR goes out first, then the close frame.
  const refuse = (msg: ServerMessage) => {
    link.send(JSON.stringify(msg));
    link.close();
  };
  const helloTimer = setTimeout(() => link.close(), HELLO_TIMEOUT_MS);
  socket.once('close', () => clearTimeout(helloTimer));
  // Until HELLO says who this is and which room, the router owns the link.
  link.onMessage = (data) => {
    // Nobody is known yet: a frame that can't be a HELLO is dropped unread.
    if (!helloFrameOk(data)) return link.close();
    const msg = parseClientMessage(data);
    if (!msg || msg.type !== 'HELLO') return link.close();
    if (msg.proto !== PROTOCOL_VERSION) return refuse({ type: 'ERROR', code: 'version' });
    const user = api.userFromToken(msg.token);
    if (!user) return refuse({ type: 'ERROR', code: 'unauthorized' });
    // No room before «Правила» + «Согласие» of this edition are accepted (the client asks for them first).
    if ((user.consent ?? 0) < CONSENT_VERSION) return refuse({ type: 'ERROR', code: 'forbidden' });
    // Staff status comes from the account, never from anything the client says.
    const member = { id: user.id, username: user.username, staff: user.role !== 'user', rank: user.role === 'user' ? undefined : user.role, adult: user.age === 18 };
    // Lowerspace lets in only someone a room has just seen walk far enough out into the void.
    if (msg.room === LOWERSPACE.room) {
      if (!rooms.joinLower(link, member)) return refuse({ type: 'ERROR', code: 'roomNotFound' });
      clearTimeout(helloTimer);
      link.onMessage?.(data);
      return;
    }
    if (!rooms.join(msg.room, link, member)) return refuse({ type: 'ERROR', code: 'roomNotFound' });
    clearTimeout(helloTimer);
    link.onMessage?.(data); // replay the HELLO into the room
  };
});

function lanAddresses(): string[] {
  const out: string[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const hint = a.address.startsWith('26.') ? ' (RadminVPN)' : a.address.startsWith('25.') ? ' (Hamachi)' : '';
      out.push(`http://${a.address}:${SERVER.port}  — ${name}${hint}`);
    }
  }
  return out;
}

await assets.init();
http.listen(SERVER.port, SERVER.host, () => {
  const stats = db.stats();
  console.log(`Anti-void server ${APP_VERSION}: ${stats.users} account(s), ${stats.subspaces} subspace(s), data in ${SERVER.dataDir}`);
  console.log(`  local:   http://localhost:${SERVER.port}`);
  for (const line of lanAddresses()) console.log(`  network: ${line}`);
  if (SERVER.trustProxy) console.log(`  proxy:   client addresses from X-Forwarded-For (${SERVER.trustProxy} trusted hop(s))`);
  const backup = backupSettingsFromEnv();
  if (backup) startDailyBackup(db, SERVER.dataDir, backup);
  else console.log('  backup:  off (set BACKUP_TELEGRAM_TOKEN and BACKUP_TELEGRAM_CHAT)');
  startAssetGc(db, () => rooms.liveSubspaces(), assets.dir);
  startMusicMigration(db, assets, () => new Set(rooms.liveSubspaces().map((s) => s.id)));
  startImageMigration(db, assets, () => new Set(rooms.liveSubspaces().map((s) => s.id)));
  startCereteelVisits(() => rooms.visitRooms());
});

// Once, with the security fixes of 2026-11: the staff signs in again (a session could have been taken through an uploaded file).
{
  const n = db.resetStaffSessionsOnce('security-2026-11');
  if (n) console.log(`Signed the staff out once (${n} session(s)): security fixes 2026-11`);
}

// Sessions unused for SESSION_TTL_MS are signed out: now and once a day. Addresses not seen for 90 days are forgotten with them.
const pruneSessions = () => {
  try {
    const n = db.pruneSessions();
    if (n) console.log(`Signed out ${n} expired session(s)`);
    const ips = db.pruneIps();
    if (ips) console.log(`Forgot ${ips} address(es) of accounts not seen for 90 days`);
  } catch (err) {
    console.error('Pruning sessions failed:', err);
  }
};
pruneSessions();
setInterval(pruneSessions, DAY_MS).unref();

// Accounts whose owners asked to delete them 30 days ago are erased: now and once a day. Their
// subspaces go to the admin and become private; a running one is shut first.
const purgeDeleted = () => {
  try {
    const gone = db.purgeDeleted(Date.now(), (id) => rooms.remove(id));
    if (gone.length) console.log(`Erased ${gone.length} account(s) at their owners' wish`);
  } catch (err) {
    console.error('Erasing deleted accounts failed:', err);
  }
};
purgeDeleted();
setInterval(purgeDeleted, DAY_MS).unref();

// Play history for the admin: stays a crash left open end when last confirmed; open ones are
// confirmed every minute; stays older than 30 days are forgotten daily.
const closed = db.playCloseDangling();
if (closed) console.log(`Closed ${closed} play stay(s) left open by the previous run`);
setInterval(() => {
  db.playTouchOpen();
  rooms.checkAlone();
  // The group photo: the room copied at 31.12 00:00 (if not yet), frozen at 5.01 00:00.
  try {
    api.photoTick();
  } catch (err) {
    console.error('[photo] tick failed:', err);
  }
}, 60_000).unref();
const prunePlays = () => {
  try {
    db.prunePlays();
  } catch (err) {
    console.error('Pruning play history failed:', err);
  }
};
prunePlays();
setInterval(prunePlays, DAY_MS).unref();

// The staff's action log keeps two weeks.
const pruneAudit = () => {
  try {
    db.pruneAudit();
    db.pruneSanctions();
  } catch (err) {
    console.error('Pruning the staff log failed:', err);
  }
};
pruneAudit();
setInterval(pruneAudit, DAY_MS).unref();
setInterval(() => {
  try {
    db.compact();
  } catch (err) {
    console.error('Database compact failed:', err);
  }
}, DAY_MS).unref();

// «Социология»: the days and hours the play history covers are filled in once; then who is online
// is counted every 5 minutes (site time written with it) and today's game time rebuilt every 10.
const sociologyStep = (what: string, fn: () => void) => {
  try {
    fn();
  } catch (err) {
    console.error(`Sociology ${what} failed:`, err);
  }
};
sociologyStep('backfill', () => sociology.backfill());
setInterval(() => sociologyStep('sample', () => {
  sociology.sample();
  sociology.flush();
}), SAMPLE_MS).unref();
setInterval(() => sociologyStep('roll', () => sociology.roll()), 2 * SAMPLE_MS).unref();

const shutdown = () => {
  sociologyStep('flush', () => sociology.flush());
  rooms.endAllStays();
  sociologyStep('roll', () => sociology.roll());
  rooms.flushAll();
  cacheEpoch.markClean();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// A stray rejection is a bug to log, not a reason to take every room down with it.
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
// After an uncaught exception the process state is unknown: save what the rooms hold, then exit.
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception, saving and exiting:', err);
  try {
    rooms.flushAll();
    db.close();
  } finally {
    process.exit(1);
  }
});

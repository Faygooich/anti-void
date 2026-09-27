/**
 * Anti-void server. It
 *  1. serves the built game (so LAN friends over RadminVPN/Hamachi just open http://<ip>:8080);
 *  2. keeps accounts, every player's Матии and every subspace in a SQLite database (DATA_DIR);
 *  3. runs the rooms: a subspace's authority lives in this process while anyone is inside.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { APP_VERSION } from '../src/config/app';
import { PROTOCOL_VERSION } from '../src/config/net';
import { parseClientMessage, type ServerMessage } from '../src/network/protocol';
import { createApi } from './api';
import { backupSettingsFromEnv, startDailyBackup } from './backup';
import { SERVER } from './config';
import { AppDatabase } from './db';
import { FsAssetRepository } from './fsAssets';
import { RoomRegistry } from './rooms';
import { wsLink } from './wsLink';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const assets = new FsAssetRepository(path.join(SERVER.dataDir, 'assets'));
const db = new AppDatabase(path.join(SERVER.dataDir, 'anti-void.db'), SERVER.admins);
const rooms = new RoomRegistry(db, assets, SERVER.saveDebounceMs, SERVER.idleUnloadMs);
const api = createApi(db, rooms, assets);

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://x');
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(SERVER.staticDir, rel);
  // Refuse anything that resolves outside the static directory.
  if (file !== SERVER.staticDir && !file.startsWith(SERVER.staticDir + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const st = await stat(file);
    const target = st.isDirectory() ? path.join(file, 'index.html') : file;
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    createReadStream(target).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end(
      'Not found. Run `npm run build` first so the server has a game to serve.',
    );
  }
}

const http = createServer((req, res) => {
  if (req.url?.startsWith('/api/')) return void api.handle(req, res);
  void serveStatic(req, res);
});

const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 8 * 1024 * 1024 });

wss.on('connection', (socket) => {
  const link = wsLink(socket);
  const reply = (msg: ServerMessage) => link.send(JSON.stringify(msg));
  // Until HELLO says who this is and which room, the router owns the link.
  link.onMessage = (data) => {
    if (typeof data !== 'string') return link.close();
    const msg = parseClientMessage(data);
    if (!msg || msg.type !== 'HELLO') return link.close();
    if (msg.proto !== PROTOCOL_VERSION) return reply({ type: 'ERROR', code: 'version' });
    const user = api.userFromToken(msg.token);
    if (!user) return reply({ type: 'ERROR', code: 'unauthorized' });
    // Staff status comes from the account, never from anything the client says.
    const member = { id: user.id, username: user.username, staff: user.role !== 'user' };
    if (!rooms.join(msg.room, link, member)) return reply({ type: 'ERROR', code: 'roomNotFound' });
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
  const backup = backupSettingsFromEnv();
  if (backup) startDailyBackup(db, SERVER.dataDir, backup);
  else console.log('  backup:  off (set BACKUP_TELEGRAM_TOKEN and BACKUP_TELEGRAM_CHAT)');
});

const shutdown = () => {
  rooms.flushAll();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

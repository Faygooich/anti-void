/**
 * Anti-void server — optional. It does two things:
 *  1. serves the built game (so LAN friends over RadminVPN/Hamachi just open http://<ip>:8080);
 *  2. hosts subspaces: a room lives here (its authority runs in this process) and keeps going
 *     after the creator closes the tab. Rooms and assets persist in DATA_DIR.
 *
 * P2P rooms (the default on GitHub Pages) never touch this server.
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
import { SERVER } from './config';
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
};

const assets = new FsAssetRepository(path.join(SERVER.dataDir, 'assets'));
const rooms = new RoomRegistry(path.join(SERVER.dataDir, 'rooms'), assets, SERVER.maxRooms, SERVER.saveDebounceMs);

function cors(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', SERVER.corsOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
}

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
  if (req.url?.startsWith('/api/')) {
    cors(res);
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    if (req.url === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return void res.end(JSON.stringify({ app: 'anti-void', version: APP_VERSION, proto: PROTOCOL_VERSION, rooms: rooms.size }));
    }
    return void res.writeHead(404).end();
  }
  void serveStatic(req, res);
});

const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 8 * 1024 * 1024 });

wss.on('connection', (socket) => {
  const link = wsLink(socket);
  const reply = (msg: ServerMessage) => link.send(JSON.stringify(msg));
  // Until the first message says which room this is, the router owns the link.
  link.onMessage = (data) => {
    if (typeof data !== 'string') return link.close();
    const msg = parseClientMessage(data);
    if (!msg) return link.close();
    if (msg.type === 'CREATE_ROOM') {
      if (msg.proto !== PROTOCOL_VERSION) return reply({ type: 'ERROR', code: 'version' });
      void rooms.create(msg.subspace, msg.ownerToken).then((created) => {
        if (!created) return reply({ type: 'ERROR', code: 'server' });
        console.log(`[${created.code}] created «${msg.subspace.name}»`);
        created.authority.addPeer(link, { canEdit: false });
        reply({ type: 'ROOM_CREATED', code: created.code, ownerToken: created.ownerToken });
      });
      return;
    }
    if (msg.type === 'HELLO') {
      const authority = msg.code ? rooms.get(msg.code) : undefined;
      if (!authority) return reply({ type: 'ERROR', code: 'roomNotFound' });
      authority.addPeer(link, { canEdit: false });
      link.onMessage?.(data); // replay the HELLO into the room
      return;
    }
    link.close();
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
await rooms.load();
http.listen(SERVER.port, SERVER.host, () => {
  console.log(`Anti-void server ${APP_VERSION}: ${rooms.size} saved room(s), data in ${SERVER.dataDir}`);
  console.log(`  local:   http://localhost:${SERVER.port}`);
  for (const line of lanAddresses()) console.log(`  network: ${line}`);
});

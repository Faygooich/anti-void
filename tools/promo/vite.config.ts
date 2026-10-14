import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

// The promo video renderer: a dev-only page that builds rooms with the game's own scene code
// (../../src) and renders the film frame by frame on a fixed clock, so nothing ever lags.
// Rooms come from .local/rooms, frames are written to .local/frames/<shot>/<n>.png.
//   npx vite --config tools/promo/vite.config.ts
const here = fileURLToPath(new URL('.', import.meta.url));
const repo = fileURLToPath(new URL('../..', import.meta.url));
const local = join(here, '.local');

function promoFs(): Plugin {
  return {
    name: 'promo-fs',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://x');
        if (req.method === 'GET' && url.pathname.startsWith('/local/')) {
          res.setHeader('Access-Control-Allow-Origin', '*');
          const file = normalize(join(local, decodeURIComponent(url.pathname.slice('/local/'.length))));
          // Missing is a 404, never vite's index.html (a missing frame must show, not fail to decode).
          if (!file.startsWith(local) || !existsSync(file)) return void res.writeHead(404).end();
          res.setHeader('Content-Type', 'application/octet-stream');
          return void createReadStream(file).pipe(res);
        }
        // The site's /api/looks as saved in .local/looks.json, for the live guestbook's avatars.
        if (url.pathname === '/api/looks') {
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Content-Type', 'application/json');
          return void createReadStream(join(local, 'looks.json')).pipe(res);
        }
        if (req.method === 'POST' && url.pathname === '/frame') {
          // A folder under .local, e.g. films/launch/frames/03-room; nothing outside it.
          const rel = (url.searchParams.get('dir') ?? 'frames/test').replace(/[^\w/-]/g, '');
          const n = Number(url.searchParams.get('n') ?? 0);
          const dir = normalize(join(local, rel));
          if (!dir.startsWith(local) || rel.includes('..')) return void res.writeHead(400).end();
          const chunks: Buffer[] = [];
          req.on('data', (c: Buffer) => chunks.push(c));
          req.on('end', () => {
            mkdirSync(dir, { recursive: true });
            writeFileSync(join(dir, `${String(n).padStart(5, '0')}.png`), Buffer.concat(chunks));
            res.end('ok');
          });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/log') {
          const chunks: Buffer[] = [];
          req.on('data', (c: Buffer) => chunks.push(c));
          req.on('end', () => {
            console.log('[page]', Buffer.concat(chunks).toString());
            res.end('ok');
          });
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  root: here,
  envDir: repo,
  publicDir: false,
  plugins: [promoFs()],
  server: {
    host: '127.0.0.1',
    port: 5195,
    strictPort: true,
    fs: { allow: [repo] },
    watch: { ignored: ['**/.local/**'] },
  },
});

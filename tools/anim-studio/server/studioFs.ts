import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { formatJson } from './formatJson';

/** Everything the studio may read or write lives here, as .json (plus the generated id list). */
const CONTENT_DIR = 'src/content/anim';
const MAX_BODY = 4 * 1024 * 1024;

/**
 * Dev-server middleware of the animation studio:
 * - `GET /__studio/file?path=x.json` reads a content file (null when absent);
 * - `GET /__studio/dir?path=emotes` reads every .json in a folder, by file name;
 * - `POST /__studio/save {path, data}` writes one, formatted for diffs;
 * - `POST /__studio/delete {path}` removes one.
 * After a save or delete in emotes/ or styles/, ids.gen.ts is rewritten so the game's id types and
 * schemas know the keyframed emotes and styles.
 * Only paths inside src/content/anim are allowed, and only with the studio's own header, so no
 * other page open in the browser can write files through it.
 */
export function studioFs(repoRoot: string): Plugin {
  const base = resolve(repoRoot, CONTENT_DIR);
  const target = (path: unknown): string | null => {
    if (typeof path !== 'string' || !path.endsWith('.json')) return null;
    const full = resolve(base, path);
    return full.startsWith(base + sep) ? full : null;
  };
  return {
    name: 'anim-studio-fs',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__studio', (req, res) => {
        handle(req, res, target, base).catch((err: Error) => send(res, 500, { error: err.message }));
      });
    },
  };
}

async function handle(req: IncomingMessage, res: ServerResponse, target: (p: unknown) => string | null, base: string): Promise<void> {
  if (req.headers['x-anim-studio'] !== '1') return send(res, 403, { error: 'studio header missing' });
  const url = new URL(req.url ?? '/', 'http://studio');
  if (req.method === 'GET' && url.pathname === '/file') {
    const file = target(url.searchParams.get('path'));
    if (!file) return send(res, 400, { error: 'bad path' });
    try {
      return send(res, 200, { data: JSON.parse(await readFile(file, 'utf8')) as unknown });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return send(res, 200, { data: null });
      throw err;
    }
  }
  if (req.method === 'GET' && url.pathname === '/dir') {
    const dir = url.searchParams.get('path');
    if (dir !== 'emotes' && dir !== 'styles') return send(res, 400, { error: 'bad folder' });
    const out: Record<string, unknown> = {};
    for (const name of await readdir(resolve(base, dir)).catch(() => [] as string[])) {
      if (name.endsWith('.json')) out[name] = JSON.parse(await readFile(resolve(base, dir, name), 'utf8')) as unknown;
    }
    return send(res, 200, { files: out });
  }
  if (req.method === 'POST' && url.pathname === '/delete') {
    const body = JSON.parse(await readBody(req)) as { path?: unknown };
    const file = target(body.path);
    if (!file) return send(res, 400, { error: 'bad path' });
    await rm(file, { force: true });
    await writeIds(base);
    return send(res, 200, { deleted: body.path });
  }
  if (req.method === 'POST' && url.pathname === '/save') {
    const body = JSON.parse(await readBody(req)) as { path?: unknown; data?: unknown };
    const file = target(body.path);
    if (!file || body.data === undefined) return send(res, 400, { error: 'bad path or data' });
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, formatJson(body.data), 'utf8');
    await writeIds(base);
    return send(res, 200, { saved: body.path });
  }
  send(res, 404, { error: 'unknown studio route' });
}

/** Rewrites ids.gen.ts from the files in emotes/ and styles/ (only when it changes). */
async function writeIds(base: string): Promise<void> {
  const ids = async (dir: string) =>
    (await readdir(resolve(base, dir)).catch(() => [] as string[]))
      .filter((n) => n.endsWith('.json'))
      .map((n) => n.slice(0, -5))
      .sort();
  const list = (xs: string[]) => (xs.length ? `[${xs.map((x) => `'${x}'`).join(', ')}]` : '[]');
  const text = `// Written by the animation studio (tools/anim-studio) on every save — do not edit by hand.
// Ids of the keyframed emotes and styles in this folder, so the id types and schemas know them.

export const KEYED_EMOTE_IDS = ${list(await ids('emotes'))} as const;
export const KEYED_STYLE_IDS = ${list(await ids('styles'))} as const;
`;
  const file = resolve(base, 'ids.gen.ts');
  const old = await readFile(file, 'utf8').catch(() => '');
  if (old !== text) await writeFile(file, text, 'utf8');
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        fail(new Error('body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

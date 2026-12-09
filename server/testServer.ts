/**
 * A whole API on a free local port, for tests only: an in-memory database, assets in a temporary
 * folder, the real `createApi` behind a real HTTP server. Nothing here touches server-data/.
 */
import { createHash } from 'node:crypto';
import { CONSENT_VERSION } from '../src/model/consent';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApi, type Api } from './api';
import { AppDatabase } from './db';
import { FsAssetRepository } from './fsAssets';
import { RoomRegistry } from './rooms';

export interface TestServer {
  url: string;
  db: AppDatabase;
  assets: FsAssetRepository;
  rooms: RoomRegistry;
  api: Api;
  /** Registers an account straight in the database and signs it in. */
  account(username: string, password?: string): Promise<{ id: string; token: string }>;
  /** A JSON call; `token` signs it. */
  call(method: string, route: string, opts?: { token?: string; body?: unknown; headers?: Record<string, string> }): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }>;
  close(): Promise<void>;
}

export const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

export async function startTestServer(admins: readonly string[] = ['boss']): Promise<TestServer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'anti-void-api-'));
  const db = new AppDatabase(':memory:', admins);
  const assets = new FsAssetRepository(path.join(dir, 'assets'));
  await assets.init();
  const rooms = new RoomRegistry(db, assets, 60_000, 60_000);
  const api = createApi(db, rooms, assets);
  const http: Server = createServer((req, res) => void api.handle(req, res));
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  return {
    url,
    db,
    assets,
    rooms,
    api,
    async account(username, password = 'Long-enough-pass-7') {
      const user = await db.createUser(username, password);
      if (!user) throw new Error(`could not create ${username}`);
      // As if both ticks of the registration were set (model/consent.ts); a test of the consent takes it back.
      db.acceptConsent(user.id, CONSENT_VERSION);
      return { id: user.id, token: db.createSession(user.id) };
    },
    async call(method, route, opts = {}) {
      const headers: Record<string, string> = { ...(opts.headers ?? {}) };
      if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
      if (opts.body !== undefined && !(opts.body instanceof Uint8Array)) headers['Content-Type'] ??= 'application/json';
      const body = opts.body === undefined ? undefined : opts.body instanceof Uint8Array ? new Blob([opts.body.slice()]) : JSON.stringify(opts.body);
      const res = await fetch(url + route, { method, headers, body });
      const text = await res.text();
      let json: Record<string, unknown>;
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        json = { raw: text };
      }
      return { status: res.status, body: json, headers: res.headers };
    },
    async close() {
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      db.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

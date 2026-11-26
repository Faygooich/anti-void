// The network speed-ups on a real server with two players:
//  - moves go out and come in as bytes (moveCodec), never as JSON;
//  - a room this browser was in comes back from its own copy: ROOM_STATE without the room, then only
//    the ops it missed (roomCache + the authority's recent ops);
//  - after the server dies (not a clean exit) the copy is refused once and the room comes whole;
//  - the HUD's contrast test reads the frame through the GPU (fenceSync), not by drawing the WebGL
//    canvas into a 2D one.
// Starts its own server (build first, e.g. into a scratch dir):
//   SERVER=<server.mjs> STATIC_DIR=<dist> DATA_DIR=<empty dir> PORT=8097 node e2e/net-speed.mjs     HEADED=1 to watch
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

// Not a port another session's test server may hold: Windows lets 0.0.0.0 and 127.0.0.1 share one,
// and a dead server's players then land on the other one.
const PORT = process.env.PORT ?? '8131';
const DATA_DIR = process.env.DATA_DIR;
if (!DATA_DIR) throw new Error('DATA_DIR (an empty directory) is required');
const SERVER = process.env.SERVER ?? 'dist-server/server.mjs';
const BASE = `http://localhost:${PORT}/`;
const OUT = 'e2e/out/net-speed';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server = null;
async function startServer() {
  server = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT, DATA_DIR, HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => log('[server]', String(d).trim().slice(0, 300)));
  if (process.env.SERVER_LOG) server.stdout.on('data', (d) => log('[out]', String(d).trim().slice(0, 300)));
  for (let i = 0; i < 200; i++) {
    const ok = await fetch(`${BASE}api/health`).then(
      (r) => r.status < 500,
      () => false,
    );
    if (ok) return;
    await sleep(100);
  }
  throw new Error('server did not start');
}
function killServer() {
  server?.kill();
  server = null;
}

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

/** Counts what goes over the game's WebSocket, and how the HUD reads the frame. */
function tap() {
  const W = window.WebSocket;
  const wire = { outText: 0, outBin: 0, outMoveText: 0, inBin: 0, inTypes: {}, states: [] };
  window.__wire = wire;
  window.WebSocket = class extends W {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', (e) => {
        if (typeof e.data !== 'string') {
          wire.inBin++;
          return;
        }
        let m = null;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        wire.inTypes[m.type] = (wire.inTypes[m.type] ?? 0) + 1;
        if (m.type === 'ERROR' || m.type === 'KICKED') (wire.errors ??= []).push(`${m.type}:${m.code ?? m.reason}@${Date.now() % 100000}`);
        if (m.type === 'ROOM_STATE') wire.states.push({ withRoom: 'subspace' in m, version: m.version, epoch: m.epoch ?? null, chars: e.data.length });
      });
    }
    send(d) {
      if (typeof d === 'string') {
        wire.outText++;
        if (d.includes('"PLAYER_MOVE"')) wire.outMoveText++;
      } else wire.outBin++;
      return super.send(d);
    }
  };
  const gl = { fences: 0, drawWebgl: 0 };
  window.__gl = gl;
  const fence = WebGL2RenderingContext.prototype.fenceSync;
  WebGL2RenderingContext.prototype.fenceSync = function (...a) {
    gl.fences++;
    return fence.apply(this, a);
  };
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (src, ...a) {
    if (src instanceof HTMLCanvasElement && src.getContext && src.closest?.('.game-canvas, canvas')) {
      try {
        if (src.getContext('webgl2')) gl.drawWebgl++;
      } catch {
        /* not a WebGL canvas */
      }
    }
    return draw.call(this, src, ...a);
  };
}

await startServer();
const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});

async function player(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1100, height: 760 });
  page.on('pageerror', (e) => log(`PAGEERROR ${name}`, e.message));
  await page.evaluateOnNewDocument(tap);
  await page.goto(`${BASE}?e2e=1`);
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 120000 });
  const r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-123'), name);
  if (r) throw new Error(`register ${name}: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  await page.evaluate(async (n) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: n }, { kind: 'home' });
  }, name);
  return page;
}
const inGame = (page) => page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && !!window.__antiVoid.game, { timeout: 60000 });
const wire = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__wire)));
const lastState = async (page) => (await wire(page)).states.at(-1);

try {
  const alice = await player('alice_ns');
  await alice.evaluate(() => window.__antiVoid.createSubspace('Speed', 'speed_ns', null));
  await inGame(alice);
  const bob = await player('bob_ns');
  await bob.evaluate(() => window.__antiVoid.visit('@speed_ns'));
  await inGame(bob);
  await sleep(1500);

  log('moves');
  await bob.evaluate(() => {
    window.__seen = null;
    window.__antiVoid.screen.get().session.client.events.on('playerMove', (m) => (window.__seen = m.state.position));
  });
  // Straight through the room's client (a window in the background may have its game loop held back).
  for (const [x, z] of [[1, 1], [2, 0], [2.5, -1.5]]) {
    await alice.evaluate((p) => window.__antiVoid.screen.get().session.client.sendMove({ position: { x: p[0], y: 0, z: p[1] }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'walk', emote: null }), [x, z]);
    await sleep(300);
  }
  await sleep(800);
  const aw = await wire(alice);
  const seen = await bob.evaluate(() => window.__seen);
  check(aw.outBin > 0 && aw.outMoveText === 0, `alice sends moves as bytes (${aw.outBin} binary, ${aw.outMoveText} JSON moves)`);
  check((await wire(bob)).inBin > 0, 'bob gets them as bytes');
  check(!!seen && Math.hypot(seen.x - 2.5, seen.z + 1.5) < 0.3, `bob sees alice where she is (${seen && `${seen.x.toFixed(2)}, ${seen.z.toFixed(2)}`})`);

  log('the room kept in the browser');
  const first = await lastState(bob);
  check(first?.withRoom && !!first.epoch, `first visit: the whole room (${first?.chars} chars, epoch ${first?.epoch})`);
  await bob.evaluate(() => window.__antiVoid.leaveGame());
  await bob.waitForFunction(() => window.__antiVoid.screen.get().name !== 'game', { timeout: 20000 });
  await alice.evaluate(() => window.__antiVoid.screen.get().session.client.setVariable('ns', 7));
  await sleep(500);
  await bob.evaluate(() => window.__antiVoid.visit('@speed_ns'));
  await inGame(bob);
  await sleep(1000);
  const back = await lastState(bob);
  check(back && !back.withRoom, `back again: no room in ROOM_STATE (${back?.chars} chars)`);
  const sync = await Promise.all([alice, bob].map((p) => p.evaluate(() => {
    const c = window.__antiVoid.screen.get().session.client;
    return { v: c.state.version, ns: c.state.subspace.variables.ns, objects: c.state.subspace.objects.length };
  })));
  check(sync[0].v === sync[1].v && sync[1].ns === 7, `bob caught up with the op he missed (v${sync[1].v} = v${sync[0].v}, ns=${sync[1].ns})`);
  await bob.screenshot({ path: `${OUT}/bob-back.png` });

  log('the server dies and comes back');
  killServer();
  await sleep(2500);
  await startServer();
  await bob.waitForFunction(() => window.__antiVoid.reconnecting.get() === false && window.__antiVoid.screen.get().name === 'game', { timeout: 60000 });
  await alice.waitForFunction(() => window.__antiVoid.reconnecting.get() === false && window.__antiVoid.screen.get().name === 'game', { timeout: 60000 });
  await sleep(1500);
  const rejoin = await lastState(bob);
  check(rejoin?.withRoom && rejoin.epoch !== first.epoch, `after a crash the copy is refused: whole room, new epoch (${rejoin?.epoch})`);
  const ns = await bob.evaluate(() => window.__antiVoid.screen.get().session?.client.state.subspace.variables.ns);
  check(ns === 7, `the room is as it was (ns=${ns})`);

  log('HUD tone');
  const gl = await alice.evaluate(() => window.__gl);
  check(gl.fences > 0 && gl.drawWebgl === 0, `the frame is read through the GPU (${gl.fences} fences, ${gl.drawWebgl} WebGL→2D draws)`);
  await alice.screenshot({ path: `${OUT}/alice.png` });
} finally {
  await browser.close();
  killServer();
}
log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);

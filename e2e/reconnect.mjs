// Auto-reconnect: the server goes down under a player and comes back; the game stays on screen,
// shows "Переподключение...", gets back into the same room at the same spot and says so.
// Starts its own server (build first: npm run build:server && npx vite build):
//   DATA_DIR=<empty dir> PORT=8097 node e2e/reconnect.mjs          HEADED=1 to watch
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = process.env.PORT ?? '8097';
const DATA_DIR = process.env.DATA_DIR;
if (!DATA_DIR) throw new Error('DATA_DIR (an empty directory) is required');
const BASE = `http://localhost:${PORT}/`;
const OUT = 'e2e/out/reconnect';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server = null;
async function startServer() {
  server = spawn(process.execPath, ['dist-server/server.mjs'], { env: { ...process.env, PORT, DATA_DIR, HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => log('[server]', String(d).trim()));
  for (let i = 0; i < 100; i++) {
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

await startServer();
const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => log('PAGEERROR', e.message));
  const waitScreen = (name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);

  await page.goto(`${BASE}?e2e=1`);
  await waitScreen('auth');
  const r = await page.evaluate(() => window.__antiVoid.authenticate('register', 'rejoiner', 'secret-pass'));
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await waitScreen('home');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Tester' }, { kind: 'home' });
    await a.createSubspace('Blip', 'blip', null);
  });
  await waitScreen('game');
  await page.waitForFunction(() => !!window.__antiVoid.game, { timeout: 20000 });
  await sleep(1500);
  await page.evaluate(() => window.__antiVoid.game.teleport(2, -1.5));
  await sleep(800);
  const sessionBefore = await page.evaluate(() => (window.__first = window.__antiVoid.screen.get().session, true));
  check(sessionBefore, 'in the room');

  log('killing the server');
  const killedAt = Date.now();
  killServer();
  // The socket's close event, or failing that the silence watchdog (20 s), notices it.
  await page.waitForFunction(() => window.__antiVoid.reconnecting.get() === true, { timeout: 30000 });
  log('noticed after', ((Date.now() - killedAt) / 1000).toFixed(1), 's');
  await sleep(400);
  const during = await page.evaluate(() => ({
    screen: window.__antiVoid.screen.get().name,
    pill: document.querySelector('.reconnect-pill')?.textContent ?? null,
  }));
  check(during.screen === 'game', `game stays on screen while reconnecting (${during.screen})`);
  check(during.pill?.includes('Переподключение'), `indicator shown (${during.pill})`);
  await page.screenshot({ path: `${OUT}/reconnecting.png` });

  await sleep(3000);
  log('starting the server again');
  await startServer();
  await page.waitForFunction(() => window.__antiVoid.reconnecting.get() === false, { timeout: 30000 });
  await sleep(1500);
  const after = await page.evaluate(() => {
    const s = window.__antiVoid.screen.get();
    return {
      screen: s.name,
      handle: s.session?.client.room.get().handle,
      fresh: s.session !== window.__first,
      pos: { x: window.__antiVoid.game?.player.x, z: window.__antiVoid.game?.player.z },
      text: document.body.innerText,
    };
  });
  check(after.screen === 'game' && after.fresh, 'back in the game with a new session');
  check(after.handle === 'blip', `same room (@${after.handle})`);
  check(Math.hypot(after.pos.x - 2, after.pos.z + 1.5) < 0.6, `same spot (${after.pos.x?.toFixed(2)}, ${after.pos.z?.toFixed(2)})`);
  check(after.text.includes('Соединение восстановлено'), 'toast "Соединение восстановлено"');
  await page.screenshot({ path: `${OUT}/restored.png` });

  log('killing the server for good');
  killServer();
  await page.waitForFunction(() => window.__antiVoid.reconnecting.get() === true, { timeout: 30000 });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'game', { timeout: 90000 });
  const end = await page.evaluate(() => ({ screen: window.__antiVoid.screen.get().name, text: document.body.innerText }));
  check(end.screen === 'worlds', `gave up to the menu (${end.screen})`);
  check(end.text.includes('Соединение с сабспейсом потеряно'), 'connectionLost shown');
} finally {
  await browser.close();
  killServer();
}
log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);

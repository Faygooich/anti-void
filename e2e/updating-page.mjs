// Error pages: a missing path gets the game-styled 404, and while the server restarts for a
// new version (Amvera's proxy answering 503) a returning visitor sees "update loading" instead,
// which opens the game by itself once the server is back.
// Starts its own server from a build: npm run build && npm run build:server first.
//   node e2e/updating-page.mjs          HEADED=1 to watch, PORT to change the port (8094)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.PORT ?? 8094);
const BASE = `http://localhost:${PORT}/`;
const OUT = process.env.OUT ?? 'e2e/out/updating';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

const dataDir = mkdtempSync(path.join(process.env.DATA_TMP ?? tmpdir(), 'av-updating-'));
function startServer() {
  const proc = spawn(process.execPath, [process.env.SERVER_BUNDLE ?? 'dist-server/server.mjs'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, STATIC_DIR: process.env.STATIC_DIR ?? 'dist' },
    stdio: 'ignore',
  });
  return proc;
}
async function waitUp() {
  for (let i = 0; i < 60; i++) {
    const ok = await fetch(`${BASE}api/info`).then((r) => r.ok, () => false);
    if (ok) return;
    await sleep(250);
  }
  throw new Error('server did not start');
}
/** What Amvera's proxy does while the app restarts: 503 with its own page for everything. */
function startFakeProxy() {
  const srv = createServer((_req, res) => {
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', server: 'envoy' });
    res.end('<!doctype html><title>503 Service Unavailable</title><h1>503 Service Unavailable</h1><p>Упс! С приложением что-то не так.</p>');
  });
  return new Promise((r) => srv.listen(PORT, () => r(srv)));
}

let server = startServer();
await waitUp();
log('server up');

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });

try {
  log('== 404');
  const r404 = await fetch(`${BASE}no-such-page`, { headers: { 'Accept-Language': 'ru' } });
  const body404 = await r404.text();
  check(r404.status === 404 && body404.includes('Здесь пустота') && body404.includes('На главную'), 'a missing path gets the styled 404');
  await page.goto(`${BASE}no-such-page`);
  await page.screenshot({ path: `${OUT}/01-404.png` });
  const r400 = await fetch(`${BASE}%E0`);
  check(r400.status === 400 && (await r400.text()).includes('Странная ссылка'), 'a broken address gets the styled 400');

  log('== a visit keeps the updating page');
  await page.goto(BASE);
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready, { timeout: 20000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await sleep(1500);
  const cached = await page.evaluate(async () => !!(await caches.match('/updating.html')));
  check(cached, 'the service worker keeps "update loading" at hand');

  log('== the server restarts: the proxy answers 503');
  server.kill();
  await sleep(500);
  const proxy = await startFakeProxy();
  await page.goto(BASE).catch(() => undefined);
  await sleep(1200);
  const shown = await page.evaluate(() => ({ title: document.title, h1: document.querySelector('h1')?.innerText ?? '', text: document.body.innerText }));
  log('   shown:', JSON.stringify(shown.h1));
  await page.screenshot({ path: `${OUT}/02-updating.png` });
  check(shown.h1.includes('Обновление загружается') && !shown.text.includes('503'), 'a reload shows "update loading", not the proxy\'s 503');

  log('== the server is back: the page opens the game by itself');
  await new Promise((r) => proxy.close(r));
  proxy.closeAllConnections?.();
  server = startServer();
  await waitUp();
  await page.waitForFunction(() => !!document.getElementById('root') && !document.body.innerText.includes('Обновление загружается'), { timeout: 20000 }).catch(() => undefined);
  await sleep(1500);
  const back = await page.evaluate(() => ({ root: !!document.getElementById('root'), text: document.body.innerText.slice(0, 80) }));
  await page.screenshot({ path: `${OUT}/03-back.png` });
  check(back.root, `the game is back without a manual reload (${JSON.stringify(back.text)})`);
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
await browser.close();
server.kill();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);

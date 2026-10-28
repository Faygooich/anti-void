// The page opened but the server does not answer (a restart, a slow phone link): the game shows
// "Сервер не отвечает" with no address field, keeps asking, and opens the game by itself once
// the server answers again.
// Starts its own server from a build: npm run build && npm run build:server first.
//   node e2e/server-down.mjs          HEADED=1 to watch, PORT to change the port (8196)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.PORT ?? 8196);
const INNER = PORT + 1;
const BASE = `http://localhost:${PORT}/`;
const OUT = process.env.OUT ?? 'e2e/out/server-down';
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

const dataDir = mkdtempSync(path.join(process.env.DATA_TMP ?? tmpdir(), 'av-server-down-'));
const server = spawn(process.execPath, [process.env.SERVER_BUNDLE ?? 'dist-server/server.mjs'], {
  env: { ...process.env, PORT: String(INNER), DATA_DIR: dataDir, STATIC_DIR: process.env.STATIC_DIR ?? 'dist' },
  stdio: 'ignore',
});
for (let i = 0; ; i++) {
  if (await fetch(`http://localhost:${INNER}/api/info`).then((r) => r.ok, () => false)) break;
  if (i > 60) throw new Error('server did not start');
  await sleep(250);
}
log('server up');

/** In front of the server: pages and files always pass, /api only while `apiUp`. */
let apiUp = false;
const front = createServer((req, res) => {
  if (process.env.DEBUG) log('   ', req.method, req.url, apiUp ? 'up' : 'down');
  if (req.url?.startsWith('/api') && !apiUp) {
    res.writeHead(503).end();
    return;
  }
  const up = request({ host: 'localhost', port: INNER, path: req.url, method: req.method, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => res.writeHead(502).end());
  req.pipe(up);
});
await new Promise((r) => front.listen(PORT, r));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();

try {
  for (const [name, w, h] of [
    ['desktop', 1280, 800],
    ['phone', 390, 760],
  ]) {
    log(`== ${name}: the page opens, the server does not answer`);
    apiUp = false;
    await page.setViewport({ width: w, height: h });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' }).catch((e) => log('   goto:', e.message));
    await page.waitForFunction(() => document.body.innerText.includes('Сервер не отвечает'), { timeout: 30000 }).catch(() => undefined);
    await sleep(1500); // the card fades in
    const shown = await page.evaluate(() => ({ text: document.body.innerText, inputs: document.querySelectorAll('input').length, wide: document.documentElement.scrollWidth > innerWidth }));
    await page.screenshot({ path: `${OUT}/${name}-down.png` });
    log('   shown:', JSON.stringify(shown.text.slice(0, 160)));
    check(shown.text.includes('Сервер не отвечает') && shown.text.includes('Попробовать снова'), 'shows "Сервер не отвечает" with a retry button');
    check(!shown.text.includes('npm run server') && shown.inputs === 0, 'no server address field and no npm run server');
    check(!shown.wide, 'fits the screen');

    log(`== ${name}: the server answers again`);
    apiUp = true;
    const t0 = Date.now();
    const back = await page
      .waitForFunction(() => !document.body.innerText.includes('Сервер не отвечает') && document.querySelectorAll('input[type=password]').length > 0, { timeout: 15000 })
      .then(() => true, () => false);
    await page.screenshot({ path: `${OUT}/${name}-back.png` });
    check(back, `the sign-in opens by itself (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
await browser.close();
front.close();
server.kill();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);

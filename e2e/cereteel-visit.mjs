// Церетэл drops in: the admin's /summon in a fresh subspace - he comes out of a point somewhere in
// the room at half his size, looks round, winks, goes into a point, his cap after him; the chat shows
// him come and go. Needs a server with a fresh DATA_DIR (@faygooich is admin there by default):
//   PORT=8131 DATA_DIR=<empty dir> npm run server ; DEV_API=http://localhost:8131 npx vite --port 5231
//   BASE=http://localhost:5231/ node e2e/cereteel-visit.mjs        HEADED=1 to watch, GIF=1 to film
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5231/';
const OUT = 'e2e/out/cereteel-visit';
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

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 700 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const waitScreen = (n, timeout = 60000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);

const film = async (name, fn) => {
  if (process.env.GIF !== '1') return fn();
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const loop = (async () => {
    while (on) {
      const t = Date.now();
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
      times.push(t);
    }
  })();
  await fn();
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
};

const chatLines = () => page.evaluate(() => [...document.querySelectorAll('.chat-line')].map((e) => e.textContent));
const say = async (text) => {
  await page.keyboard.press('Slash');
  await page.waitForSelector('.chat-input');
  await page.type('.chat-input', text);
  await page.keyboard.press('Enter');
};

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitScreen('auth', 120000);
  let r = await page.evaluate(() => window.__antiVoid.authenticate('register', 'faygooich', 'secret-pass'));
  if (r?.error === 'auth_usernameTaken') r = await page.evaluate(() => window.__antiVoid.authenticate('login', 'faygooich', 'secret-pass'));
  if (r) throw new Error(`sign in: ${JSON.stringify(r)}`);
  await waitScreen('home');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Админ' }, { kind: 'home' });
  });
  const sfx = Math.random().toString(36).slice(2, 6);
  await page.evaluate((h) => window.__antiVoid.createSubspace('Визит', h, null), `visit_${sfx}`);
  await waitScreen('game');
  await sleep(2500);

  await say('/help');
  await sleep(500);
  check((await chatLines()).some((l) => l.includes('/summon')), '/help lists /summon');

  // He is part of the system: loaded at start, warm on the room's GPU - his drop-in must not wait.
  await page.evaluate(() => window.__antiVoid.game.cereteel.kit);
  let t0 = 0;
  await film('summon', async () => {
    t0 = Date.now();
    await say('/summon');
    await page.waitForFunction(() => [...document.querySelectorAll('.chat-line')].some((e) => e.textContent.includes('@cereteel зашёл')), { timeout: 15000 });
    const waited = Date.now() - t0;
    log('he is in after', waited, 'ms');
    check(waited < 3000, 'he is there at once, nothing loads on the call');
    await page.waitForFunction(() => [...document.querySelectorAll('.chat-line')].some((e) => e.textContent.includes('@cereteel вышел')), { timeout: 20000 });
    log('he is gone');
    await sleep(600);
  });
  const lines = await chatLines();
  check(lines.some((l) => l.includes('@cereteel зашёл')), 'the chat: @cereteel зашёл');
  check(lines.some((l) => l.includes('@cereteel вышел')), 'the chat: @cereteel вышел');
  await page.screenshot({ path: `${OUT}/after.png` });
} catch (e) {
  failures++;
  log('FAILED', e.message);
  await page.screenshot({ path: `${OUT}/failed.png` }).catch(() => {});
} finally {
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  log(failures ? `${failures} FAILED` : 'ALL OK');
  process.exit(failures ? 1 : 0);
}

// Step 3 of Lowerspace: 160 m out of the wall the void lets go; the last frame hangs, goes black, and the
// Матия comes down into Lowerspace at her subspace's spot. The stay ends on its own: out to the main menu
// with «Тьма». Run the server with a short walk so the ending comes in two minutes:
//   PORT=8150 DATA_DIR=<dir> LOWER_WALK_S=20 node <server bundle>  and  DEV_API=http://127.0.0.1:8150 npx vite --port 5250
//   BASE=http://127.0.0.1:5250/ node e2e/lowerspace.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5250/';
const OUT = 'e2e/out/lowerspace';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ok', what);
  else {
    failures++;
    log('  FAIL', what);
  }
};

const suffix = Math.random().toString(36).slice(2, 6);
const name = `low${suffix}`;
const PASSWORD = 'secret-pass-1';
const reg = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password: PASSWORD }) });
if (!reg.ok) throw new Error(`register: ${reg.status}`);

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
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(300000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
const bad = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, PASSWORD);
if (bad) throw new Error(`login: ${JSON.stringify(bad)}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 40000 });
await page.evaluate(async (n) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: n }, { kind: 'home' });
  await a.createSubspace('Пустота', `oo${Math.random().toString(36).slice(2, 8)}`, null);
}, name);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 40000 });
await sleep(2500);
// The tutorial offer would sit over the screen.
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await sleep(600);
const roomId = await page.evaluate(() => window.__antiVoid.screen.get().session.client.room.get().id);
log('walking out to 161 m');
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(6 + 161, 0));
const t0 = Date.now();
await page.waitForFunction(() => window.__antiVoid.game?.lower, { timeout: 40000 });
const took = Date.now() - t0;
check(took >= 1500, `the last frame hangs before the way down (${took} ms)`);
await sleep(800);
await page.screenshot({ path: `${OUT}/1-dark.png` });
await sleep(3500);
const down = await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const c = window.__antiVoid.screen.get().session.client;
  return { room: c.room.get().id, lower: c.lower.get(), x: g.player.x, z: g.player.z, roomShown: g.roomView.group.visible, url: location.pathname };
});
log('down:', JSON.stringify(down));
await page.screenshot({ path: `${OUT}/2-lowerspace.png` });
check(down.room === 'lowerspace' && down.lower, 'in Lowerspace');
check(!down.roomShown, 'no room is drawn down here');
check(Math.hypot(down.x - down.lower.spawn.x, down.z - down.lower.spawn.z) < 1, 'she came down at the spot her subspace leads to');
check(down.url === '/', 'the address leads nowhere');
log('origin subspace', roomId);

log('walking 300 m: no walls, no void effects');
await page.evaluate(() => {
  const g = window.__antiVoid.game;
  g.player.teleportFree(g.player.x + 300, g.player.z);
});
await sleep(1500);
const walked = await page.evaluate(() => ({ dark: window.__antiVoid.game.engine.voidFx.dark, warp: window.__antiVoid.game.engine.voidFx.warp, x: window.__antiVoid.game.player.x }));
check(walked.dark === 0 && walked.warp === 0, 'no void effects in Lowerspace');

log('waiting for the end of the stay (LOWER_WALK_S=20: about 2 minutes)');
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 200000, polling: 500 });
await sleep(2500);
await page.screenshot({ path: `${OUT}/3-menu.png` });
check(!(await page.evaluate(() => !!window.__antiVoid.game)), 'out of the game, in the main menu');

check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

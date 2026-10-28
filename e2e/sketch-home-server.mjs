// The server edition of the home screen drawn from the template: three players leave a line in the
// main-page guestbook, a fourth looks at the home screen — the guestbook card, the @nick in the links
// row, the Матия's name in Buccaneer. Screenshots in e2e/out/sketch-home-server.
// Needs a server with a fresh DATA_DIR and the dev server pointed at it:
//   PORT=8081 DATA_DIR=<empty dir> npm run server
//   DEV_API=http://127.0.0.1:8081 npx vite --port 5193 --host 127.0.0.1
//   BASE=http://127.0.0.1:5193/ node e2e/sketch-home-server.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5193/';
const OUT = 'e2e/out/sketch-home-server';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const errors = [];

async function player(name, username, line) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${username}] ${e.message}`));
  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(`${BASE}?e2e=1`);
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 90000 });
  const err = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  if (err) throw new Error(`register ${username}: ${JSON.stringify(err)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 40000 });
  await page.evaluate(async (n) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((r) => setTimeout(r, 500));
    await a.finishMatia({ ...a.screen.get().character, name: n }, { kind: 'home' });
  }, name);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  if (line) {
    const e = await page.evaluate((t) => window.__antiVoid.postHomeGuestbook({ text: t, portrait: null, drawing: null, link: null }), line);
    if (e) throw new Error(`guestbook ${username}: ${e}`);
  }
  return page;
}

const sfx = Math.random().toString(36).slice(2, 5);
for (const [name, line] of [
  ['Ася', 'Привет! Тут уютно.'],
  ['Боря', 'Сделал комнату с озером, заходите'],
  ['Вика', 'Матия-призрак — лучшая'],
]) {
  const p = await player(name, `${name === 'Ася' ? 'asya' : name === 'Боря' ? 'borya' : 'vika'}_${sfx}`, line);
  await p.close();
  await sleep(300);
}
log('three lines signed');

const me = await player('Фейга', `faygooich_${sfx}`, null);
await me.reload();
await me.waitForSelector('.gb-preview', { timeout: 30000 });
await sleep(3500);
await me.click('.whats-new-x').catch(() => undefined);
await sleep(1200);
await me.screenshot({ path: `${OUT}/home.png` });
await me.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 3 });
await sleep(800);
await me.screenshot({ path: `${OUT}/zoom-card.png`, clip: { x: 780, y: 440, width: 360, height: 480 } });
log('shots done; errors:', JSON.stringify(errors));
await browser.close();
if (errors.length) process.exitCode = 1;

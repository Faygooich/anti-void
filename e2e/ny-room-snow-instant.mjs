// The event's snow in a subspace: lying at once on coming in (no 2 s growing), and on the walls drawn
// smooth with a pencil edge like the floor's. Pages edition on a local Vite:
//   BASE=http://127.0.0.1:5197/ node e2e/ny-room-snow-instant.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-room-snow-instant';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c, what) => {
  if (!c) failures++;
  console.log(c ? '  ✓' : '  ✗', what);
};
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.goto(`${BASE}?e2e=1&seasonAt=2026-12-31T12:00`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
  await sleep(2000);
  await page.evaluate(() => document.querySelector('.season-dev button')?.textContent === 'Свернуть' && document.querySelector('.season-dev button').click());
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
    await a.createSubspace('Снег', `roomsnow${Date.now() % 100000}`, null);
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  const early = await page.evaluate(() => {
    const g = window.__antiVoid.game;
    const f = g.ambience.fields ?? [];
    return { snow: g.ambience.seasonSnow, fields: f.map((x) => [x.kind, x.opacity]) };
  });
  await page.screenshot({ path: `${OUT}/1-coming-in.png` });
  console.log('  coming in:', JSON.stringify(early));
  check(early.snow === true && early.fields.some(([k, o]) => o >= 0.99), 'coming in: the snow is falling at full at once');
  await sleep(3000);
  const walls = await page.evaluate(() => {
    const rv = window.__antiVoid.game.roomView;
    return [...rv.surfaces.values()].map((s) => [s.key, s.mesh.visible, +s.mesh.material.opacity.toFixed(2)]);
  });
  console.log('  surfaces:', JSON.stringify(walls));
  await page.screenshot({ path: `${OUT}/2-room.png` });
  // the far walls from another side, and from close
  for (const [k, yaw] of [[3, Math.PI * 0.75], [4, -Math.PI * 0.25]]) {
    await page.evaluate((yaw) => window.__antiVoid.game.cameraCtl.faceYaw(yaw), yaw);
    await sleep(2500);
    await page.screenshot({ path: `${OUT}/${k}-side.png` });
  }
} catch (e) {
  failures++;
  console.log('FAILED', e.stack ?? e);
}
console.log(errors.length ? 'PAGE ERRORS\n' + [...new Set(errors)].slice(0, 10).join('\n') : 'no page errors');
console.log(failures ? `${failures} FAILED` : 'ALL GREEN');
await browser.close();

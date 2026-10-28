// «Сесть или лечь здесь» with «Рисовать: Поверх объекта» in the real game: the Матия sits on a
// solid stool at a raised seat point and shows whole over it. Shots: the fix, then the same seat
// with the stool writing depth again (the old behaviour) for comparison.
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/seat-over.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/seat-over';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 820 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Табурет', `seat${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};

await page.evaluate(async () => {
  // A solid brown stool picture: the old bug hid the half of the sitter behind it.
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8a5a2b';
  g.fillRect(20, 40, 216, 50);
  g.fillRect(40, 90, 30, 166);
  g.fillRect(186, 90, 30, 166);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const asset = (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'stool.png', { type: 'image/png' }), 'stool.png', 'image')).id;
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const stool = m.createSpatialObject('Табурет', 0, 1);
  stool.id = 'o_stool';
  stool.sprite = { ...stool.sprite, assetId: asset, frameWidth: 256, frameHeight: 256, frameCount: 1 };
  stool.size = { w: 1, h: 1 };
  stool.collision = { ...stool.collision, enabled: false };
  stool.rules = [
    {
      id: 'sit',
      name: 'Сесть',
      enabled: true,
      trigger: { type: 'interact' },
      conditions: [],
      actions: [{ type: 'sitOn', pose: 'sit', facing: 0, atPoint: true, relative: true, x: 0, y: 0.35, z: -0.4, layer: 'over' }],
      cooldown: 1,
    },
  ];
  client.createObject(stool);
  await new Promise((r) => setTimeout(r, 900));
});

await page.evaluate(() => window.__antiVoid.game.player.teleportFree(0, 1.8));
await sleep(700);
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await page.keyboard.down('KeyE');
await sleep(100);
await page.keyboard.up('KeyE');
await sleep(1800);
const seat = await page.evaluate(() => window.__antiVoid.game.player.seat);
log('seat', JSON.stringify(seat));
if (seat?.over !== 'o_stool') fail(`not seated over the stool: ${JSON.stringify(seat)}`);
const depth = () =>
  page.evaluate(() => {
    const v = [...window.__antiVoid.game.objects.drawables()].find((d) => d.id === 'o_stool');
    return v.mesh.material.depthWrite;
  });
if ((await depth()) !== false) fail('the stool still writes depth under the sitter');
await shot('01-fixed');

// The old behaviour: the stool writes depth again.
await page.evaluate(() => {
  const v = [...window.__antiVoid.game.objects.drawables()].find((d) => d.id === 'o_stool');
  v.setUnderSeat = () => {};
  v.underSeat = false;
});
await sleep(500);
await shot('02-old');

// Up and away: the stool is solid again.
await page.evaluate(() => {
  const v = [...window.__antiVoid.game.objects.drawables()].find((d) => d.id === 'o_stool');
  delete v.setUnderSeat;
});
await page.keyboard.down('KeyS');
await sleep(600);
await page.keyboard.up('KeyS');
await sleep(500);
if ((await depth()) !== true) fail('the stool did not get its depth back after the sitter left');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

// The room editor's object list: dragging a row (mouse on the whole row, finger on the grip)
// reorders the room's objects; a plain click still selects. Uses the Pages edition:
//   npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/object-reorder.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/object-reorder';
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
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Порядок', `order${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(600);
};
const order = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.map((o) => o.name).join(''));
const listed = () => page.evaluate(() => [...document.querySelectorAll('.object-panel .object-list-item')].map((b) => b.querySelector('.grow').textContent).join(''));
const selected = () => page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId);
/** Centre of the row named `name` (or of its grip). */
const rowAt = (name, grip = false) =>
  page.evaluate(
    (n, g) => {
      const row = [...document.querySelectorAll('.object-panel .object-list-item')].find((b) => b.querySelector('.grow').textContent === n);
      const r = (g ? row.querySelector('.object-list-grip') : row).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
    },
    name,
    grip,
  );

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  ['A', 'B', 'C', 'D'].forEach((n, i) => client.createObject(m.createWallObject(n, 'north', -2 + i * 0.6, 1.5)));
  await new Promise((r) => setTimeout(r, 600));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await shot('01-list');
if ((await order()) !== 'ABCD') fail(`start order ${await order()}`);

// Mouse: drag A down past C, pausing midway to see the rows step aside.
let a = await rowAt('A');
const c = await rowAt('C');
await page.mouse.move(a.x - 60, a.y);
await page.mouse.down();
const targetY = c.y + c.h * 0.3;
for (let k = 1; k <= 12; k++) {
  await page.mouse.move(a.x - 60, a.y + ((targetY - a.y) * k) / 12);
  await sleep(30);
}
await sleep(300);
await shot('02-mouse-dragging');
const midList = await listed();
if (midList !== 'ABCD') fail(`the list reordered before the drop: ${midList}`);
await page.mouse.up();
await sleep(800);
await shot('03-mouse-dropped');
if ((await order()) !== 'BCAD') fail(`after the mouse drag the room is ${await order()}, want BCAD`);
if ((await listed()) !== 'BCAD') fail(`after the mouse drag the list shows ${await listed()}`);
if ((await selected()) !== null) fail(`the drag's click selected ${await selected()}`);
log('mouse drag ok', await order());

// A plain click still selects.
const b = await rowAt('B');
await page.mouse.click(b.x - 60, b.y);
await sleep(600);
const selB = await selected();
const idB = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'B').id);
if (selB !== idB) fail(`a click on B selected ${selB}`);
await page.evaluate(() => window.__antiVoid.game.select(null)); // a picked object's card replaces the list
await sleep(500);

// A small wobble of the mouse is still a click, not a drag.
let d = await rowAt('D');
await page.mouse.move(d.x - 60, d.y);
await page.mouse.down();
await page.mouse.move(d.x - 58, d.y + 2);
await page.mouse.up();
await sleep(600);
if ((await order()) !== 'BCAD') fail(`a wobbly click reordered: ${await order()}`);
log('clicks ok');
await page.evaluate(() => window.__antiVoid.game.select(null)); // a picked object's card replaces the list
await sleep(500);

// Finger on the grip: D to the top. Pointer events as a touch screen sends them.
d = await rowAt('D', true);
const top = await rowAt('B');
await page.evaluate(
  async (from, toY) => {
    const grip = document.elementFromPoint(from.x, from.y).closest('.object-list-grip');
    const ev = (type, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: from.x, clientY: y });
    grip.dispatchEvent(ev('pointerdown', from.y));
    for (let k = 1; k <= 10; k++) {
      grip.dispatchEvent(ev('pointermove', from.y + ((toY - from.y) * k) / 10));
      await new Promise((r) => setTimeout(r, 30));
    }
    window.__touchUp = () => grip.dispatchEvent(ev('pointerup', toY));
  },
  d,
  top.y - top.h * 0.3,
);
await sleep(300);
await shot('04-touch-dragging');
await page.evaluate(() => window.__touchUp());
await sleep(800);
await shot('05-touch-dropped');
if ((await order()) !== 'DBCA') fail(`after the touch drag the room is ${await order()}, want DBCA`);
log('touch drag ok', await order());

// A pointercancel (the browser took the gesture) puts everything back.
a = await rowAt('A', true);
await page.evaluate(async (from) => {
  const grip = document.elementFromPoint(from.x, from.y).closest('.object-list-grip');
  const ev = (type, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 8, pointerType: 'touch', isPrimary: true, clientX: from.x, clientY: y });
  grip.dispatchEvent(ev('pointerdown', from.y));
  grip.dispatchEvent(ev('pointermove', from.y - 60));
  await new Promise((r) => setTimeout(r, 50));
  grip.dispatchEvent(ev('pointercancel', from.y - 60));
}, a);
await sleep(600);
if ((await order()) !== 'DBCA') fail(`a cancelled drag reordered: ${await order()}`);
const leftover = await page.evaluate(() => [...document.querySelectorAll('.object-list-item')].some((r) => r.style.transform) || 'dragSort' in document.body.dataset);
if (leftover) fail('rows kept a transform after a cancelled drag');

// Draw order: overlapping posters, the one lower in the list on top — and a drag swaps them.
await page.evaluate(async () => {
  const store = window.__antiVoid.persistence.assets;
  const client = window.__antiVoid.screen.get().session.client;
  const colour = { A: '#e0453a', B: '#3a7be0', C: '#3ab86a', D: '#e0b23a' };
  for (const o of client.state.subspace.objects) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = colour[o.name];
    g.fillRect(0, 0, 64, 64);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const id = (await store.importFile(new File([blob], `${o.name}.png`, { type: 'image/png' }), `${o.name}.png`, 'image')).id;
    const i = 'DBCA'.indexOf(o.name);
    client.updateObject({ ...o, local: { x: -0.6 + i * 0.4, y: 1.6 + i * 0.25 }, sprite: { ...o.sprite, assetId: id, frameWidth: 64, frameHeight: 64, frameCount: 1 } });
  }
  await new Promise((r) => setTimeout(r, 800));
  window.__antiVoid.game.select(null);
});
await sleep(1500);
await shot('06-overlap-DBCA');
a = await rowAt('A');
const cRow = await rowAt('C');
await page.mouse.move(a.x - 60, a.y);
await page.mouse.down();
for (let k = 1; k <= 10; k++) {
  await page.mouse.move(a.x - 60, a.y + ((cRow.y - cRow.h * 0.3 - a.y) * k) / 10);
  await sleep(30);
}
await page.mouse.up();
await sleep(1200);
if ((await order()) !== 'DBAC') fail(`after moving A above C the room is ${await order()}, want DBAC`);
await page.evaluate(() => window.__antiVoid.game.select(null));
await sleep(800);
await shot('07-overlap-DBAC');

// A phone-sized screen: the grip stays inside the row.
await page.setViewport({ width: 844, height: 390 });
await sleep(800);
await shot('08-narrow');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
log(process.exitCode ? 'FAILED' : 'ALL OK');

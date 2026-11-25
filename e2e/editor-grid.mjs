// The editor's coordinate grid: the button in the tools row and the key H show it on the floor, a
// patch at the selected object's height, x/z under the cursor; «Настройки редактора» has its step,
// the snapping and its colour. Uses the Pages edition:
//   node node_modules/vite/bin/vite.js --mode pages --host 127.0.0.1 --port 5243
//   BASE=http://127.0.0.1:5243/ node e2e/editor-grid.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5243/';
const OUT = 'e2e/out/editor-grid';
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

await page.goto(`${BASE}?e2e=1`, { timeout: 120000 }).catch(() => page.goto(`${BASE}?e2e=1`, { timeout: 120000 }));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  localStorage.removeItem('anti-void.editorGrid');
  localStorage.removeItem('anti-void.editorColors');
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Сетка', `grid${Math.random().toString(36).slice(2, 8)}`, null);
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
const state = () =>
  page.evaluate(() => {
    const g = window.__antiVoid.game;
    const grid = g.grid;
    const count = (grp) => grp.children.reduce((n, c) => n + (c.geometry?.attributes.position?.count ?? 0) / 2, 0);
    return {
      visible: grid.group.visible,
      floorLines: count(grid.floor),
      highLines: count(grid.high),
      cursor: grid.cursor.visible ? grid.cursorKey.split('|')[0] : null,
      button: document.querySelector('.editor-tools button[aria-label="Сетка координат"]')?.getAttribute('aria-pressed'),
    };
  });

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const shelf = m.createSpatialObject('полка', 2.3, -1.2);
  shelf.id = 'o_shelf';
  shelf.position.y = 1.5;
  client.createObject(shelf);
  await new Promise((r) => setTimeout(r, 800));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1500);
let s = await state();
log('opened', s);
if (s.visible) fail('the grid is shown before it was asked for');
if (s.button !== 'false') fail(`the grid button is missing or pressed: ${s.button}`);

// H shows it.
await page.mouse.move(640, 300);
await page.keyboard.press('KeyH');
await sleep(400);
await page.mouse.move(700, 420);
await sleep(400);
s = await state();
log('after H', s);
if (!s.visible) fail('H did not show the grid');
if (s.button !== 'true') fail('the button does not show the grid as on');
if (s.floorLines < 10) fail(`too few lines on the floor: ${s.floorLines}`);
if (!s.cursor || !/^x -?[\d.]+  z -?[\d.]+$/.test(s.cursor)) fail(`no readout under the cursor: ${s.cursor}`);
await shot('01-grid-on');

// The selected object above the floor gets a patch at its height.
await page.evaluate(() => window.__antiVoid.game.select('o_shelf'));
await sleep(800);
s = await state();
log('shelf selected', s);
if (s.highLines < 4) fail(`no grid at the shelf's height: ${s.highLines}`);
await shot('02-height');
await page.evaluate(() => window.__antiVoid.game.select(null));
await sleep(400);

// «Настройки редактора»: the grid section, step 6 and snapping on.
await page.click('[data-editor-colors-toggle]');
await sleep(500);
await shot('03-settings');
const before = (await state()).floorLines;
await clickText('6 (клетка)', '.editor-colors button');
await clickText('Притягивать к сетке', '.editor-colors label, .editor-colors button');
await sleep(400);
s = await state();
log('step 6 + snap', s, await page.evaluate(() => localStorage.getItem('anti-void.editorGrid')));
if (s.floorLines >= before) fail(`step 6 did not thin the lines: ${before} -> ${s.floorLines}`);
const snapped = await page.evaluate(() => window.__antiVoid.game.snapPlacement({ kind: 'floor', x: 4.2, z: -2.7 }));
log('snapped spot', snapped);
if (snapped.x !== 6 || snapped.z !== 0) fail(`a picked spot did not land on the grid: ${JSON.stringify(snapped)}`);
await page.mouse.move(760, 460);
await sleep(400);
s = await state();
if (!s.cursor || !/^x -?\d+  z -?\d+$/.test(s.cursor) || s.cursor.split(/\s+/).some((v, i) => i % 2 === 1 && Number(v) % 6 !== 0)) fail(`the readout is not on the grid: ${s.cursor}`);
await shot('04-step6-snap');
await clickText('1', '.editor-colors .segmented button, .editor-colors [role="radio"]').catch(() => {});

// H again hides it; typing in a field never does.
await page.click('[data-editor-colors-toggle]');
await sleep(300);
await page.keyboard.press('KeyH');
await sleep(400);
s = await state();
if (s.visible) fail('H did not hide the grid');
await shot('05-grid-off');

if (errors.length) fail(`page errors: ${errors.slice(0, 5).join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

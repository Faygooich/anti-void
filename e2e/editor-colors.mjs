// The editor's own colours: a small card behind the palette button in the object editor's header.
// Markers in the room and the panel's accent change at once and are remembered on this device.
// Uses the Pages edition: node node_modules/vite/bin/vite.js --mode pages --host 127.0.0.1 --port 5243
//   BASE=http://127.0.0.1:5243/ node e2e/editor-colors.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5243/';
const OUT = 'e2e/out/editor-colors';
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
  localStorage.removeItem('anti-void.editorColors');
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Цвета', `colors${Math.random().toString(36).slice(2, 8)}`, null);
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
/** Colours of the markers now drawn in the room, and of the selected object's tint. */
const drawn = () =>
  page.evaluate(() => {
    const g = window.__antiVoid.game;
    const views = g.markers.views.map((v) => v.ring.material.color.getHexString());
    const obj = g.objects.views.get('o_lever');
    return { markers: views, tint: obj?.mesh.material.color.getHexString() ?? null };
  });
const panelAccent = () => page.evaluate(() => getComputedStyle(document.querySelector('.object-panel')).getPropertyValue('--accent').trim());
const menuOpen = () => page.evaluate(() => !!document.querySelector('.editor-colors'));
const openMenu = async () => {
  await page.click('[data-editor-colors-toggle]');
  await sleep(500);
};
/** Clicks a swatch of the menu row labelled `row`. */
const pickSwatch = (row, color) =>
  page.evaluate(
    (r, c) => {
      const rowEl = [...document.querySelectorAll('.editor-color-row')].find((e) => e.querySelector('span').textContent.trim() === r);
      [...rowEl.querySelectorAll('button.swatch')].find((b) => b.style.background && getComputedStyle(b).backgroundColor === c).click();
    },
    row,
    color,
  );

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const lever = m.createSpatialObject('рычаг', -1, 0);
  lever.id = 'o_lever';
  client.createObject(lever);
  await new Promise((r) => setTimeout(r, 800));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1500);
await page.evaluate(() => window.__antiVoid.game.select('o_lever'));
await sleep(1200);
let d = await drawn();
log('default', d, await panelAccent());
if (!d.markers.includes('7482ee')) fail(`default object marker is not blue: ${d.markers}`);
// The panel itself is the interface's ink by default (its tint the lavender), only the markers are coloured.
if ((await panelAccent()) !== '#2c2a27') fail(`default panel accent is ${await panelAccent()}, not ink`);
if (d.tint !== 'dde6ff') log('note: default tint', d.tint);
await shot('01-default');

// The palette button opens the card; its rows start at the default colours.
await openMenu();
if (!(await menuOpen())) fail('the palette button did not open the card');
await shot('02-menu-open');

// Pink markers for the object, green accent for the panel: both at once, no reload.
await pickSwatch('Объект', 'rgb(255, 126, 182)');
await sleep(500);
await pickSwatch('Акцент', 'rgb(62, 207, 122)');
await sleep(600);
d = await drawn();
const accent = await panelAccent();
log('after pink + green', d, accent);
if (!d.markers.includes('ff7eb6')) fail(`object marker did not turn pink: ${d.markers}`);
if (d.tint === 'dde6ff' || d.tint === 'ffffff') fail(`selected object tint did not follow the marker: ${d.tint}`);
if (accent !== '#3ecf7a') fail(`panel accent is ${accent}, not green`);
await shot('03-pink-markers-green-accent');

// The free picker: a colour of one's own through the rainbow swatch.
await page.evaluate(() => {
  const rowEl = [...document.querySelectorAll('.editor-color-row')].find((e) => e.querySelector('span').textContent.trim() === 'Спавн');
  const input = rowEl.querySelector('.swatch-own input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(input, '#123456');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(400);
const own = await page.evaluate(async () => (await import('/src/game/editor/editorColors.ts')).editorColors.get().spawn);
if (own !== '#123456') fail(`own spawn colour not taken: ${own}`);

// A click in the room keeps the card; a click elsewhere in the panel closes it; Esc too, without letting go of the object.
const canvas = await page.evaluate(() => {
  const r = window.__antiVoid.game.engine.canvas.getBoundingClientRect();
  return { x: r.left + 120, y: r.top + r.height - 60 };
});
await page.mouse.click(canvas.x, canvas.y);
await sleep(400);
if (!(await menuOpen())) fail('a click in the room closed the card');
await page.evaluate(() => document.querySelector('.object-panel .editor-view').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
await sleep(400);
if (await menuOpen()) fail('a click in the panel did not close the card');
await page.evaluate(() => window.__antiVoid.game.select('o_lever'));
await sleep(400);
await openMenu();
await page.keyboard.press('Escape');
await sleep(400);
if (await menuOpen()) fail('Esc did not close the card');
const still = await page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId);
if (still !== 'o_lever') fail(`Esc on the card let go of the object (${still})`);
// The button toggles it too.
await openMenu();
await openMenu();
if (await menuOpen()) fail('a second press on the palette did not close the card');

// Remembered on this device: after a reload the colours are still there.
const saved = await page.evaluate(() => localStorage.getItem('anti-void.editorColors'));
log('saved', saved);
if (!saved?.includes('#ff7eb6')) fail('colours not saved');
await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name, { timeout: 60000 });
const after = await page.evaluate(async () => (await import('/src/game/editor/editorColors.ts')).editorColors.get());
log('after reload', after);
if (after.object !== '#ff7eb6' || after.accent !== '#3ecf7a') fail(`colours lost on reload: ${JSON.stringify(after)}`);

// Reset brings everything back.
await page.evaluate(async () => {
  const m = await import('/src/game/editor/editorColors.ts');
  m.setEditorColors({ ...m.DEFAULT_EDITOR_COLORS });
});

if (errors.length) fail(`page errors:\n${errors.join('\n')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

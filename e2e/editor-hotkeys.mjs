// The room editor's keys: Ctrl+Z / Ctrl+Y, Delete, Ctrl+D, Ctrl+C / Ctrl+V, Esc, and that
// Ctrl+Z neither turns the camera nor steals a text field's own undo. Uses the Pages edition:
//   npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/editor-hotkeys.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/editor-hotkeys';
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
  await a.createSubspace('Клавиши', `keys${Math.random().toString(36).slice(2, 8)}`, null);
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
const objects = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.map((o) => ({ id: o.id, name: o.name, x: o.kind === 'spatial' ? o.position.x : o.local.x })));
const selected = () => page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId);
const depth = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.history.depth.get());
const combo = async (...keys) => {
  for (const k of keys) await page.keyboard.down(k);
  for (const k of [...keys].reverse()) await page.keyboard.up(k);
  await sleep(700);
};
// Keys go to the page, not to whatever button was clicked last.
const blur = () => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const box = m.createSpatialObject('коробка', -1, 0);
  box.id = 'o_box';
  client.createObject(box);
  await new Promise((r) => setTimeout(r, 600));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await clickText('Полный', '.editor-mode button');
await page.evaluate(() => window.__antiVoid.game.select('o_box'));
await sleep(800);
// The coordinates are on the card's «Место» tab.
await clickText('Место', '.editor-tabs-row button');
await shot('01-editor-open');

// A typed X, then Ctrl+Z / Ctrl+Y.
const xInput = () => [...document.querySelectorAll('.object-panel label.field')].find((l) => l.querySelector('span')?.textContent.trim() === 'X')?.querySelector('input');
await page.evaluate(`(${xInput})().focus(); (${xInput})().select();`);
await page.keyboard.type('2.5');
await blur();
await sleep(900);
let o = await objects();
if (o.find((b) => b.id === 'o_box')?.x !== 2.5) fail(`X not typed in: ${JSON.stringify(o)}`);
const yaw0 = await page.evaluate(() => window.__antiVoid.game.cameraCtl.viewYaw);
await page.keyboard.down('Control');
await page.keyboard.down('KeyZ');
await sleep(500);
await page.keyboard.up('KeyZ');
await page.keyboard.up('Control');
await sleep(800);
const yaw1 = await page.evaluate(() => window.__antiVoid.game.cameraCtl.viewYaw);
if (Math.abs(yaw1 - yaw0) > 1e-3) fail(`Ctrl+Z turned the camera: ${yaw0} → ${yaw1}`);
o = await objects();
if (o.find((b) => b.id === 'o_box')?.x !== -1) fail(`Ctrl+Z did not put X back: ${JSON.stringify(o)}`);
const formX = await page.evaluate(`(${xInput})()?.value`);
if (Number(formX) !== -1) fail(`the form still shows X ${formX} after the undo`);
await shot('02-after-undo');
await combo('Control', 'KeyY');
o = await objects();
if (o.find((b) => b.id === 'o_box')?.x !== 2.5) fail(`Ctrl+Y did not redo: ${JSON.stringify(o)}`);
await combo('Control', 'Shift', 'KeyZ');
o = await objects();
if (o.find((b) => b.id === 'o_box')?.x !== 2.5) fail('Ctrl+Shift+Z with nothing to redo changed something');
await combo('Control', 'KeyZ');
await combo('Control', 'Shift', 'KeyZ');
o = await objects();
if (o.find((b) => b.id === 'o_box')?.x !== 2.5) fail(`Ctrl+Shift+Z did not redo: ${JSON.stringify(o)}`);
log('undo/redo ok');

// Delete asks first: Esc keeps the object, Delete again and Enter deletes it; Ctrl+Z brings it back under the same id.
const asked = () => page.evaluate(() => document.querySelector('[data-delete-confirm] h2')?.textContent ?? null);
await combo('Delete');
const question = await asked();
if (!question?.includes('Удалить «')) fail(`Delete did not ask first: ${question}`);
if (!(await objects()).some((b) => b.id === 'o_box')) fail('Delete deleted before the answer');
await shot('01b-delete-asks');
await combo('Escape');
if (await asked()) fail('Esc did not close the question');
if (!(await objects()).some((b) => b.id === 'o_box')) fail('Esc on the question deleted the object');
if ((await selected()) !== 'o_box') fail('Esc on the question let go of the object');
await combo('Delete');
await combo('Enter');
o = await objects();
if (o.some((b) => b.id === 'o_box')) fail('Delete + Enter did not delete');
if ((await selected()) !== null) fail('the deleted object stays selected');
await combo('Control', 'KeyZ');
o = await objects();
if (!o.some((b) => b.id === 'o_box')) fail(`Ctrl+Z did not bring the object back: ${JSON.stringify(o)}`);
if ((await selected()) !== 'o_box') fail('the restored object is not selected');
log('delete + undo ok');

// Ctrl+D duplicates and selects the copy; Ctrl+C / Ctrl+V pastes another.
await combo('Control', 'KeyD');
o = await objects();
if (o.length !== 2) fail(`Ctrl+D: ${o.length} objects`);
const dup = await selected();
if (!dup || dup === 'o_box') fail(`the copy is not selected: ${dup}`);
await combo('Control', 'KeyC');
await combo('Control', 'KeyV');
await combo('Control', 'KeyV');
o = await objects();
if (o.length !== 4) fail(`Ctrl+V twice: ${o.length} objects`);
const xs = o.map((b) => b.x);
if (new Set(xs).size !== xs.length) fail(`pasted copies sit on top of each other: ${JSON.stringify(xs)}`);
await shot('03-duplicated-pasted');
await combo('Control', 'KeyZ');
o = await objects();
if (o.length !== 3) fail(`Ctrl+Z after a paste: ${o.length} objects`);
log('duplicate / copy / paste ok');

// Esc lets go of the selection.
await combo('Escape');
if ((await selected()) !== null) fail('Esc did not deselect');

// In a text field Ctrl+Z is the field's own, not the room's.
await page.evaluate(() => window.__antiVoid.game.select('o_box'));
await sleep(600);
await clickText('Вид', '.editor-tabs-row button');
const before = await depth();
const nameInput = () => [...document.querySelectorAll('.object-panel label.field')].find((l) => l.querySelector('span')?.textContent.trim() === 'Название')?.querySelector('input');
if (!(await page.evaluate(`!!(${nameInput})()`))) fail('no name field');
await page.evaluate(`(${nameInput})().focus()`);
await page.keyboard.press('End');
await page.keyboard.type('!');
await sleep(1300);
const afterType = await depth();
await combo('Control', 'KeyZ');
o = await objects();
// The field's own undo may send the name without "!" as a new edit, but nothing is taken back.
if ((await depth()).redo !== 0) fail('Ctrl+Z in the name field undid a room step');
log('depth', before, afterType, await depth());
await blur();

// The room tab: the spawn point typed in, then undone.
const spawn0 = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.spawn);
await page.evaluate(() => window.__antiVoid.game.select(null)); // the room tab is beside the list
await sleep(400);
await clickText('Комната');
await sleep(600);
await page.evaluate(() => window.__antiVoid.screen.get().session.client.setSpawn({ x: 3, y: 3 }));
await sleep(1300);
await blur();
await combo('Control', 'KeyZ');
const spawn1 = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.spawn);
if (spawn1.x !== spawn0.x || spawn1.y !== spawn0.y) fail(`Ctrl+Z did not put the spawn back: ${JSON.stringify(spawn0)} → ${JSON.stringify(spawn1)}`);
log('spawn undo ok');

// The buttons in the header and the keys in Menu → Keys.
await page.evaluate(() => window.__antiVoid.game.select('o_box'));
await sleep(600);
await page.mouse.move(1, 1);
await page.evaluate(() => document.querySelector('.object-panel')?.scrollIntoView());
await shot('04-header-buttons');
const undoBtn = await page.$('.object-panel button[aria-label^="Отменить"]');
if (!undoBtn) fail('no undo button');
else {
  const n0 = (await objects()).length;
  const d0 = await depth();
  await undoBtn.click();
  await sleep(800);
  const d1 = await depth();
  if (d1.undo !== d0.undo - 1) fail(`the undo button did nothing: ${JSON.stringify(d0)} → ${JSON.stringify(d1)} (${n0} objects)`);
}

await clickText('Готово');
await clickText('Меню');
await clickText('Настройки');
await clickText('Клавиши');
await sleep(600);
await page.evaluate(() => {
  const list = document.querySelector('.keys-list');
  list.scrollTop = list.scrollHeight;
});
await sleep(300);
await shot('05-keys-dialog');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'ALL OK');
await browser.close();

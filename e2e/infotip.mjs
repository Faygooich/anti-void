// Help badges «i» in the room editor: a press opens a small card by the badge, inside the screen
// (laptop and phone), a press elsewhere or Esc closes it, Esc keeps the editor's selection, and
// the hints that used to stand under fields are in the cards now. Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/infotip.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/infotip';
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
await page.setViewport({ width: 1366, height: 768 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(() => localStorage.removeItem('anti-void.editorMode'));
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Справка', `help${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const box = m.createSpatialObject('Столик', -1, 0);
  box.id = 'o_table';
  client.createObject(box);
  await new Promise((r) => setTimeout(r, 600));
});

const shot = async (name) => {
  await sleep(350);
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
/** Presses the badge of help `id` (the first one on screen). */
const openTip = async (id) => {
  const ok = await page.evaluate((i) => {
    const b = document.querySelector(`.info-tip[data-help="${i}"]`);
    b?.click();
    return !!b;
  }, id);
  if (!ok) fail(`no badge ${id}`);
  await sleep(400);
};
/** The open card: its text and whether it is wholly on screen. */
const card = () =>
  page.evaluate(() => {
    const c = document.querySelector('.info-card');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { text: c.textContent, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
  });

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
const badges = await page.evaluate(() => document.querySelectorAll('.object-panel .info-tip').length);
log('badges on the list view:', badges);
if (badges < 2) fail(`too few badges: ${badges}`);

// The mode switch explains itself.
await openTip('editorMode');
let c = await card();
if (!c?.text.includes('Простом')) fail(`editorMode card: ${c?.text}`);
if (!c?.inside) fail('the editorMode card runs off the screen');
await shot('01-mode-card');

// Esc closes the card and nothing else.
await page.evaluate(() => window.__antiVoid.game.select('o_table'));
await sleep(800);
await openTip('sizeSimple');
c = await card();
if (!c?.text.includes('Размер')) fail(`size card: ${c?.text}`);
await shot('02-size-card');
await page.keyboard.press('Escape');
await sleep(400);
if (await card()) fail('Esc did not close the card');
const sel = await page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId);
if (sel !== 'o_table') fail(`Esc also let go of the object: ${sel}`);

// A press elsewhere closes it; a second badge replaces the first.
await clickText('Место', '.editor-tabs-row button');
await openTip('placeByClick');
await openTip('rotation');
const open = await page.evaluate(() => document.querySelectorAll('.info-card').length);
if (open !== 1) fail(`${open} cards open at once`);
await page.mouse.click(300, 400);
await sleep(400);
if (await card()) fail('a press in the room did not close the card');
// (a press on the floor also lets go of the object in the editor)
await page.evaluate(() => window.__antiVoid.game.select('o_table'));
await sleep(700);

// The hints moved from under the fields into the cards (the full editor).
await clickText('Полный', '.editor-mode button');
await clickText('Вид', '.editor-tabs-row button');
const grey = await page.evaluate(() => document.querySelector('.object-panel')?.textContent.includes('Лист кадров'));
if (grey) fail('the sheet hint still stands under the field');
await openTip('sheetFrames');
c = await card();
if (!c?.text.includes('Лист кадров')) fail(`sheet card: ${c?.text}`);
await shot('03-sheet-card');
await page.keyboard.press('Escape');
await openTip('animation');
c = await card();
if (!c?.text.includes('Проигрывает кадры')) fail(`animation card: ${c?.text}`);
await page.keyboard.press('Escape');

// A rule: the words and the kinds have their cards, the kind's old hint inside.
await clickText('Простой', '.editor-mode button');
await clickText('Поведение', '.editor-tabs-row button');
await clickText('Добавить правило', '.simple-rules button');
await sleep(500);
await openTip('ruleWhen');
c = await card();
if (!c?.text.includes('запускает')) fail(`ruleWhen card: ${c?.text}`);
await shot('04-rule-when');
await page.keyboard.press('Escape');
await openTip('a_showText');
c = await card();
if (!c?.inside) fail('the showText card runs off the screen');
await shot('05-rule-action');
await page.keyboard.press('Escape');

// The room: a section's badge.
await page.evaluate(() => window.__antiVoid.game.select(null));
await sleep(400);
await clickText('Комната', '.editor-tabs button');
await openTip('ambienceLight');
c = await card();
if (!c?.text.includes('Туман, свет')) fail(`ambience card: ${c?.text}`);
await shot('06-room-card');
await page.keyboard.press('Escape');

// A phone on its side: the card stays on screen.
await page.setViewport({ width: 844, height: 390 });
await sleep(800);
await clickText('Объекты', '.editor-tabs button');
await openTip('editorMode');
c = await card();
if (!c?.inside) fail('on a phone the card runs off the screen');
await shot('07-phone-card');

// «Настройки» (Меню, so out of the editor) turn the badges off everywhere, the editor too, and back on.
const badgesSwitch = async () => {
  await page.evaluate(() => window.__antiVoid.game.exitEditor());
  await sleep(600);
  await clickText('Меню');
  await clickText('Настройки', '.menu-pop button');
  await sleep(400);
  await clickText('Показывать значки', '.dialog label');
  await page.keyboard.press('Escape');
  await sleep(300);
  await clickText('Меню');
  await clickText('Редактор');
  await sleep(1200);
  return page.evaluate(() => document.querySelectorAll('.info-tip').length);
};
await page.keyboard.press('Escape');
const left = await badgesSwitch();
if (left !== 0) fail(`${left} badges after turning them off`);
await shot('08-badges-off');
if (!(await badgesSwitch())) fail('the badges did not come back');

if (errors.length) fail(`page errors: ${errors.slice(0, 5).join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

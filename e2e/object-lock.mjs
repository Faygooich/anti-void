// The room editor's object list: the eye hides and shows an object, the lock locks it. A locked
// object lets a click in the room through, keeps its place fields greyed out, and Delete leaves it.
// Uses the Pages edition:
//   npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/object-lock.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/object-lock';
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
  // Firefox can take a minute or two to start here.
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

// A cold Vite compiles the whole game on the first load.
page.setDefaultNavigationTimeout(300000);
await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' }).catch(() => page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' }));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Замок', `lock${Math.random().toString(36).slice(2, 8)}`, null);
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
const obj = (name) => page.evaluate((n) => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === n) ?? null, name);
const selected = () => page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId);
/** Clicks the eye (0) or the lock (1) in the row named `name`. */
const toggle = async (name, which) => {
  await page.evaluate(
    (n, w) => {
      const row = [...document.querySelectorAll('.object-panel .object-list-row')].find((r) => r.querySelector('.grow').textContent === n);
      row.querySelectorAll('.object-list-toggle')[w].click();
    },
    name,
    which,
  );
  await sleep(700);
};
const screenOf = (id) =>
  page.evaluate((id) => {
    const g = window.__antiVoid.game;
    const v = new g.engine.camera.position.constructor();
    if (!g.objects.centerOf(id, v)) return null;
    v.project(g.engine.camera);
    const r = g.engine.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, id);

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  [
    ['Стол', -1.6],
    ['Лампа', 0],
    ['Ковёр', 1.6],
  ].forEach(([n, x]) => client.createObject(m.createSpatialObject(n, x, -1)));
  await new Promise((r) => setTimeout(r, 600));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await shot('01-list');

// The eye hides Лампа and shows it back; the lock locks Ковёр.
await toggle('Лампа', 0);
if ((await obj('Лампа')).visible !== false) fail('the eye did not hide Лампа');
await toggle('Ковёр', 1);
if ((await obj('Ковёр')).locked !== true) fail('the lock did not lock Ковёр');
if ((await selected()) !== null) fail('a toggle in the list picked the object');
await shot('02-hidden-and-locked');
await page.mouse.move(640, 790);
await sleep(300);
await page.evaluate(() => document.querySelector('.object-panel .object-list-row').scrollIntoView());
await page.screenshot({ path: `${OUT}/03-list-close.png`, clip: await page.evaluate(() => {
  const r = document.querySelector('.object-panel').getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: Math.min(r.height, 420) };
}) });
await toggle('Лампа', 0);
if ((await obj('Лампа')).visible !== true) fail('the eye did not show Лампа back');

// In the room: a click on Стол picks it, a click on the locked Ковёр goes through.
const table = await obj('Стол');
const rug = await obj('Ковёр');
let p = await screenOf(table.id);
await page.mouse.click(p.x, p.y);
await sleep(700);
if ((await selected()) !== table.id) fail(`a click on Стол picked ${await selected()}`);
await page.evaluate(() => window.__antiVoid.game.select(null));
await sleep(500);
p = await screenOf(rug.id);
await page.mouse.click(p.x, p.y);
await sleep(700);
if ((await selected()) === rug.id) fail('a click in the room picked the locked Ковёр');
log('room clicks ok');

// From the list it opens; its place tab is greyed out, and Delete leaves it.
await page.evaluate(() => window.__antiVoid.game.select(null));
await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('.object-panel .object-list-pick')].find((b) => b.textContent.includes('Ковёр')).click());
await sleep(800);
if ((await selected()) !== rug.id) fail('the list did not open Ковёр');
await clickText('Место');
await sleep(500);
const disabled = await page.evaluate(() => document.querySelector('.object-panel fieldset.locked-fields')?.disabled ?? null);
if (disabled !== true) fail(`the place fields are not disabled (${disabled})`);
await shot('04-place-locked');
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await page.keyboard.press('Delete');
await sleep(800);
if (!(await obj('Ковёр'))) fail('Delete removed the locked Ковёр');
await clickText('Поведение');
await sleep(500);
await shot('05-behaviour-toggle');

// «Разблокировать» in the note lets it go again.
await clickText('Место');
await clickText('Разблокировать');
if ((await obj('Ковёр')).locked !== undefined) fail('«Разблокировать» left the lock on');
await shot('06-unlocked');

// A phone-sized screen.
await page.evaluate(() => window.__antiVoid.game.select(null));
await page.setViewport({ width: 844, height: 390 });
await sleep(800);
await shot('07-narrow');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
log(process.exitCode ? 'FAILED' : 'ALL OK');

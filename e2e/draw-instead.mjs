// The pencil beside «Загрузить картинку»: the drawing editor in a window, and the drawing comes
// to the place as a chosen file would. An object's picture (draw, «Готово», draw again over it,
// sizes, «Что сделать с рисунком?» → crop / stretch, the leave question) and a Матия's part (the
// canvas is its frame, the PNG exactly that big). Screenshots of the places with the pencil.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/draw-instead.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/draw-instead';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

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
await page.setViewport({ width: 1366, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const shot = async (name) => {
  await sleep(350);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(500);
};
/** The draw window's canvas: its pixel size and how many pixels show something. */
/** Back from the whole screen to the window's form (where «Размер» is since 26w49a: the form has no ⚙). */
async function toForm() {
  if (await page.$('.draw-full')) {
    await page.$eval('.draw-collapse', (b) => b.click());
    await sleep(400);
  }
}
const canvasInfo = async () =>
  (await toForm(),
  page.evaluate(() => {
    const c = document.querySelector('.draw-dialog .draw-canvas');
    if (!c) return null;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    return { w: c.width, h: c.height, inked: n };
  }));
async function stroke() {
  await toForm();
  const r = await page.$eval('.draw-dialog .draw-canvas', (c) => {
    c.scrollIntoView({ block: 'nearest' });
    const b = c.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  });
  await page.mouse.move(r.x + r.w * 0.2, r.y + r.h * 0.3);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(r.x + r.w * (0.2 + 0.05 * i), r.y + r.h * (0.3 + 0.03 * i));
  await page.mouse.up();
  await sleep(300);
}
const dialogOpen = () => page.evaluate(() => !!document.querySelector('.draw-dialog'));
const resizeAsked = () => page.evaluate(() => !!document.getElementById('draw-resize-title'));
const openPencil = async (scope) => {
  await page.evaluate((s) => document.querySelector(`${s} .draw-open-btn`).click(), scope);
  await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
  await sleep(600);
};

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });

// ── A Матия's part: the canvas is the part's frame, the PNG exactly that big ──
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
const partPencil = await page.$('.draw-open-btn');
check(!!partPencil, 'the Матия editor has a pencil');
if (partPencil) {
  await shot('01-matia-part');
  await partPencil.click();
  await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
  await sleep(500);
  const noSizes = await page.evaluate(() => !document.querySelector('.draw-dialog-size'));
  check(noSizes, 'no size choice for a part');
  const c = await canvasInfo();
  const fields = await page.evaluate(() => [...document.querySelectorAll('input[type="number"], input[inputmode]')].map((i) => Number(i.value)).filter((v) => v > 0));
  log('  part canvas', c, 'number fields on screen', fields.slice(0, 6));
  await stroke();
  await shot('02-matia-part-drawing');
  await clickText('Готово', '.draw-dialog button');
  await sleep(1200);
  check(!(await dialogOpen()), 'the window closed after «Готово»');
  const problem = await page.evaluate(() => document.querySelector('.note-error, .note[data-tone="error"]')?.textContent ?? null);
  check(!problem, `the part took the drawing${problem ? ` (problem: ${problem})` : ''}`);
  await shot('02b-matia-part-done');
  // The part's thumbnail is the drawing itself: its pixels are the PNG's.
  const png = await page.evaluate(() => {
    const img = [...document.querySelectorAll('.thumb img')].find((i) => i.naturalWidth);
    return img ? [img.naturalWidth, img.naturalHeight] : null;
  });
  check(png && png[0] === c.w && png[1] === c.h, `the part's PNG is exactly its frame ${JSON.stringify(png)} = ${c.w}×${c.h}`);
}
// The temperament step: a Дива's particle slots have the pencil too.
await clickText('Дальше');
await clickText('Дива', '.profile-card');
await sleep(500);
await page.evaluate(() => document.querySelector('.particle-slot')?.scrollIntoView({ block: 'center' }));
check(await page.evaluate(() => [...document.querySelectorAll('.particle-slot')].every((s) => s.querySelector('.draw-open-btn'))), 'every particle slot has a pencil');
await shot('02c-particle-slots');
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Рисовалка', `draw${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

// ── An object's picture ──
const id = await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const o = m.createSpatialObject('Рисунок', 0, 0);
  client.createObject(o);
  await new Promise((r) => setTimeout(r, 600));
  return o.id;
});
await clickText('Меню');
await clickText('Редактор');
await sleep(1000);
await page.evaluate((id) => window.__antiVoid.game.select(id), id);
await sleep(1200);
await shot('03-object-card');
await openPencil('.object-panel');
let c = await canvasInfo();
check(c && c.w === 400 && c.h === 400 && c.inked === 0, `a clean 200×200 (PNG 400×400) square to start ${JSON.stringify(c)}`);
await stroke();
await shot('04-object-drawing');
await clickText('Готово', '.draw-dialog button');
await page.waitForFunction((id) => !!window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.id === id)?.sprite.assetId, { timeout: 20000 }, id).catch(() => null);
await sleep(300);
const sprite = await page.evaluate(async (id) => {
  const o = window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.id === id);
  const m = o.sprite.assetId ? await window.__antiVoid.persistence.assets.getMeta(o.sprite.assetId) : null;
  return { asset: o.sprite.assetId, w: m?.width, h: m?.height, frame: [o.sprite.frameWidth, o.sprite.frameHeight] };
}, id);
check(!!sprite.asset && sprite.w === 400 && sprite.h === 400, `the object took the drawing as its picture ${JSON.stringify(sprite)}`);
await shot('05-object-with-drawing');

// Again: the picture lies under the drawing; a new size over it alone needs no question.
await openPencil('.object-panel');
c = await canvasInfo();
await shot('05b-reopened');
check(c && c.inked > 0, `the object's picture lies under the drawing (${c?.inked} px)`);
/** «Размер» (over the whole screen since 26w49a: the form keeps only drawing): the two numbers, then «Изменить». */
async function pixels(w, h) {
  if (!(await page.$('.draw-full'))) {
    await page.$eval('.draw-dialog .draw-expand', (b) => b.click());
    await page.waitForSelector('.draw-full .draw-canvas-size');
    await sleep(400);
  }
  for (const [label, v] of [['Ширина', w], ['Высота', h]]) {
    const sel = `.draw-full .draw-canvas-size input[aria-label="${label}"]`;
    await page.$eval(sel, (i) => i.select());
    await page.type(sel, String(v));
    await page.$eval(sel, (i) => i.blur());
  }
  await sleep(150);
  await page.evaluate(() => [...document.querySelectorAll('.draw-full .draw-canvas-size button')].find((b) => b.textContent.trim() === 'Изменить').click());
  await sleep(600);
}
check(!(await page.$('.draw-dialog-size')), 'no ready sizes over the canvas: the size is in «Размер»');
// The place's picture is a layer now («Картинка»): a new size asks what to do with it too.
await pixels(800, 400);
check(await resizeAsked(), 'the picture counts as drawn: a new size asks');
await clickText('Обрезать или расширить', '[role="alertdialog"] button');
await clickText('Изменить', '[role="alertdialog"] button');
await sleep(800);
c = await canvasInfo();
check(c && c.w === 800 && c.h === 400 && c.inked > 0, `800×400 with the picture kept in the middle ${JSON.stringify(c)}`);
await stroke();
await pixels(400, 800);
check(await resizeAsked(), '«Что сделать с рисунком?» after drawing');
await clickText('Обрезать или расширить', '[role="alertdialog"] button');
await sleep(200);
await shot('06-resize-question');
await clickText('Изменить', '[role="alertdialog"] button');
await sleep(800);
c = await canvasInfo();
check(c && c.w === 400 && c.h === 800 && c.inked > 0, `«Обрезать или расширить» → 400×800, the drawing kept ${JSON.stringify(c)}`);
await shot('07-cropped');
await stroke();
await pixels(400, 400);
await clickText('Изменить', '[role="alertdialog"] button');
await sleep(800);
c = await canvasInfo();
check(c && c.w === 400 && c.h === 400 && c.inked > 0, `«Растянуть» → 400×400 ${JSON.stringify(c)}`);
await shot('08-stretched');
// Esc on the question keeps the size as it was.
await pixels(300, 400);
check(await resizeAsked(), 'a new width asks too');
await page.keyboard.press('Escape');
await sleep(400);
c = await canvasInfo();
check(!(await resizeAsked()) && (await dialogOpen()) && c.w === 400, `Esc keeps the size and the window ${JSON.stringify(c)}`);
await pixels(400, 2000);
await clickText('Изменить', '[role="alertdialog"] button');
await sleep(800);
c = await canvasInfo();
check(c && c.h === 1024, `a side stops at 1024 ${JSON.stringify(c)}`);
await shot('09-own-size');
// Leaving with a drawing asks first.
await toForm();
await clickText('Отмена', '.draw-dialog button');
await sleep(400);
check(await page.evaluate(() => !!document.getElementById('draw-discard-title')), '«Отмена» over a drawing asks «Выбросить рисунок?»');
await clickText('Выбросить', '[role="alertdialog"] button');
await sleep(600);
check(!(await dialogOpen()), 'thrown away: the window closed');
const still = await page.evaluate((id) => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.id === id).sprite.assetId, id);
check(still === sprite.asset, 'the object keeps its picture after «Выбросить»');

// ── The other places: just where the pencil stands ──
await page.evaluate(() => window.__antiVoid.game.select(null));
await sleep(800);
await clickText('Комната', '.editor-tabs button');
await sleep(800);
const roomPencils = await page.evaluate(() => document.querySelectorAll('.object-panel .draw-open-btn').length);
log('  pencils on the room tab:', roomPencils);
await shot('10-room-tab');
// «Достижения»: the pencil beside a badge.
await page.evaluate(() => window.__antiVoid.screen.get().session.client.setAchievements([{ id: 'a_one', name: 'Первый рисунок', description: 'Нарисовал', image: null }]));
await sleep(600);
await clickText('Полный', '.editor-mode button');
await page.click('.object-panel button[aria-label="Достижения"]');
await sleep(800);
check(await page.evaluate(() => !!document.querySelector('.ach-row .draw-open-btn')), 'an achievement row has a pencil');
await shot('11-achievements');

if (errors.length) log('page errors:', errors);
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);

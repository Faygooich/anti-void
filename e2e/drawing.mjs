// The drawing editor, the same in every place a player draws: the guestbook in a room, the
// guestbook page and a sticker. Mouse, finger and pen strokes, undo/redo/clear, the PNG it sends.
// Needs a server with a fresh DATA_DIR:
//   npm run build && PORT=8097 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8097/ node e2e/drawing.mjs          HEADED=1 to watch, ONLY=room|page|sticker, MOBILE=1 for a phone
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8097/';
const ONLY = process.env.ONLY ?? null;
/** MOBILE=1: a 360 px phone with the touch interface (`?touch`). */
const MOBILE = process.env.MOBILE === '1';
const VIEW = MOBILE ? { width: 360, height: 740 } : { width: 1280, height: 800 };
const OUT = (process.env.OUT ?? 'e2e/out/drawing') + (MOBILE ? '-mobile' : '');
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = Math.random().toString(36).slice(2, 6);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
});

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};
const waitScreen = (page, name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);

async function clickText(page, text, selector = 'button') {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled).sort((a, b) => a.textContent.length - b.textContent.length)[0].click(),
    text,
    selector,
  );
  await sleep(300);
}

/** Visible pixels on the editor's canvas. */
const inked = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.draw-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    return n;
  });
const box = (page) => page.$eval('.draw-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cw: c.width, ch: c.height }; });
const button = (page, label) => page.evaluate((l) => { const b = document.querySelector(`.draw [aria-label^="${l}"]`) ?? [...document.querySelectorAll('.draw button')].find((e) => e.textContent.trim() === l); return b ? { disabled: b.disabled } : null; }, label);
const press = (page, label) => page.evaluate((l) => (document.querySelector(`.draw [aria-label^="${l}"]`) ?? [...document.querySelectorAll('.draw button')].find((e) => e.textContent.trim() === l)).click(), label);

async function mouseStroke(page, pts) {
  const b = await box(page);
  const at = ([u, v]) => [b.x + b.w * u, b.y + b.h * v];
  await page.mouse.move(...at(pts[0]));
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(...at(p), { steps: 6 });
  await page.mouse.up();
  await sleep(120);
}

async function touchStroke(page, pts) {
  const b = await box(page);
  const at = ([u, v]) => [b.x + b.w * u, b.y + b.h * v];
  await page.touchscreen.touchStart(...at(pts[0]));
  for (const p of pts.slice(1)) await page.touchscreen.touchMove(...at(p));
  await page.touchscreen.touchEnd();
  await sleep(120);
}

/** A pen line across the canvas at one pressure (synthetic pointer events: WebDriver has no pen). Returns its thickness in canvas px. */
async function penLine(page, v, pressure) {
  return page.evaluate(
    async (v, pressure) => {
      const c = document.querySelector('.draw-canvas');
      const r = c.getBoundingClientRect();
      const fire = (type, u) =>
        c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 77, pointerType: 'pen', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, pressure: type === 'pointerup' ? 0 : pressure, clientX: r.x + r.width * u, clientY: r.y + r.height * v }));
      fire('pointerdown', 0.2);
      for (let i = 1; i <= 20; i++) fire('pointermove', 0.2 + i * 0.03);
      fire('pointerup', 0.8);
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const x = Math.round(c.width * 0.5);
      let n = 0;
      for (let y = 0; y < c.height; y++) if (d[(y * c.width + x) * 4 + 3] > 128) n++;
      return n;
    },
    v,
    pressure,
  );
}

/** Everything the editor must do the same way wherever it is. `where` names the place in the log. */
async function exercise(page, where) {
  log(`-- the editor in ${where}`);
  const b = await box(page);
  check(true, `canvas ${b.cw}×${b.ch} shown at ${Math.round(b.w)}×${Math.round(b.h)}`);
  check((await inked(page)) === 0, 'starts empty');
  check((await button(page, 'Отменить'))?.disabled && (await button(page, 'Вернуть'))?.disabled, '↶ ↷ are off on an empty sheet');

  await mouseStroke(page, [[0.15, 0.3], [0.4, 0.7], [0.6, 0.3], [0.85, 0.7]]);
  const one = await inked(page);
  check(one > 50, `a mouse stroke draws (${one} px)`);
  const scroll = await page.evaluate(() => [...document.querySelectorAll('.scroll')].map((e) => e.scrollTop).join(','));
  await touchStroke(page, [[0.2, 0.85], [0.5, 0.8], [0.8, 0.85]]);
  const two = await inked(page);
  check(two > one, `a finger stroke draws too (${two - one} px more)`);
  check((await page.evaluate(() => [...document.querySelectorAll('.scroll')].map((e) => e.scrollTop).join(','))) === scroll, 'drawing with a finger does not scroll the page');
  await page.$eval('.draw', (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${where}-drawn.png` });

  await press(page, 'Отменить');
  check((await inked(page)) === one, '↶ takes the finger stroke back');
  await press(page, 'Отменить');
  check((await inked(page)) === 0, '↶ again: empty');
  await press(page, 'Вернуть');
  await press(page, 'Вернуть');
  check((await inked(page)) === two, '↷ ↷ brings both back');
  await press(page, 'Очистить');
  check((await inked(page)) === 0, '«Очистить» wipes it');
  await press(page, 'Отменить');
  check((await inked(page)) === two, '…and ↶ brings it back');
  await press(page, 'Очистить');

  const light = await penLine(page, 0.3, 0.15);
  const hard = await penLine(page, 0.7, 1);
  check(hard > light && light > 0, `pen pressure: a light touch draws thinner (${light} px vs ${hard} px)`);
  await press(page, 'Очистить');
}

async function newPlayer(ctx) {
  const page = await ctx.newPage();
  await page.setViewport(VIEW);
  page.on('pageerror', (e) => log('PAGEERROR', e.message));
  await page.goto(`${BASE}?e2e=1${MOBILE ? '&touch' : ''}`);
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `draw_${tag}_${Math.random().toString(36).slice(2, 5)}`);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  });
  return page;
}

/** The PNG sent for the newest entry: its size and whether a corner is see-through. */
const lastDrawing = (page) =>
  page.evaluate(async () => {
    const img = document.querySelector('.gb-drawing');
    if (!img) return null;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    return { w: img.naturalWidth, h: img.naturalHeight, cornerAlpha: g.getImageData(0, 0, 1, 1).data[3] };
  });

async function signWithDrawing(page, where) {
  // Nothing drawn and no text: refused, as before.
  await clickText(page, 'Оставить запись');
  check(await page.evaluate(() => document.body.innerText.includes('Напишите что-нибудь или нарисуйте')), 'an empty drawing and no text is refused');
  await mouseStroke(page, [[0.3, 0.4], [0.5, 0.6], [0.7, 0.4]]);
  await clickText(page, 'Оставить запись');
  await page.waitForFunction(() => document.body.innerText.includes('Спасибо! Запись в книге.'), { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.gb-drawing'), { timeout: 15000 });
  const png = await lastDrawing(page);
  check(png?.w === 240 && png?.h === 144 && png.cornerAlpha === 0, `${where}: the entry's PNG is 240×144 and clear where nothing is drawn (${JSON.stringify(png)})`);
}

async function room() {
  log('== the guestbook in a room');
  const ctx = await browser.createBrowserContext();
  const page = await newPlayer(ctx);
  await page.evaluate(() => window.__antiVoid.createSubspace('Рисунки', `draw_${Math.random().toString(36).slice(2, 6)}`, null));
  await waitScreen(page, 'game');
  await sleep(1500);
  await page.evaluate(() => {
    window.__antiVoid.screen.get().session.client.updateSettings({ guestbookEnabled: true });
    window.__antiVoid.game.placeGuestbook('Книга');
  });
  await sleep(1000);
  await page.evaluate(() => {
    const app = window.__antiVoid;
    const book = app.screen.get().session.client.state.subspace.objects.find((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
    app.game.teleport(book.position.x + 0.7, book.position.z + 0.7);
  });
  await sleep(500);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.body.innerText.includes('Оставить запись'), { timeout: 20000 });
  await clickText(page, 'Нарисовать', 'label');
  await page.waitForFunction(() => document.querySelector('.draw-canvas'), { timeout: 5000 });
  await sleep(500);
  await exercise(page, 'room');
  await signWithDrawing(page, 'room');
  await ctx.close();
}

async function guestbookPage() {
  log('== the guestbook page');
  const ctx = await browser.createBrowserContext();
  const page = await newPlayer(ctx);
  await page.evaluate(() => window.__antiVoid.openGuestbook());
  await waitScreen(page, 'guestbook');
  await clickText(page, 'Нарисовать', 'label');
  await page.waitForFunction(() => document.querySelector('.draw-canvas'), { timeout: 5000 });
  await sleep(500);
  await exercise(page, 'page');
  await signWithDrawing(page, 'page');
  await ctx.close();
}

async function sticker() {
  log('== a sticker');
  const ctx = await browser.createBrowserContext();
  const page = await newPlayer(ctx);
  const me = await page.evaluate(() => window.__antiVoid.backend.get().account.username);
  await page.evaluate((u) => window.__antiVoid.openProfile(u), me);
  await clickText(page, 'Оставить стикер');
  await page.waitForFunction(() => document.querySelector('.pf-sticker-composer .draw-canvas'), { timeout: 5000 });
  await sleep(700);
  await exercise(page, 'sticker');
  await clickText(page, 'Выбрать место');
  check(await page.evaluate(() => document.body.innerText.includes('Сначала нарисуйте что-нибудь')), 'an empty sticker is refused');
  await mouseStroke(page, [[0.2, 0.2], [0.8, 0.8]]);
  // The PNG handed on: as big as the canvas, clear in a corner.
  const png = await page.evaluate(async () => {
    const c = document.querySelector('.draw-canvas');
    return { w: c.width, h: c.height };
  });
  check(png.w === 200 && png.h === 200, `sticker canvas stays 200×200 (${png.w}×${png.h})`);
  await clickText(page, 'Выбрать место');
  const placed = await page.waitForFunction(() => document.querySelector('.pf-sticker-placing .pf-sticker-pic img'), { timeout: 5000 }).then(() => true, () => false);
  check(placed, 'a drawn sticker goes on to be placed');
  const out = placed
    ? await page.evaluate(async () => {
        const img = document.querySelector('.pf-sticker-placing .pf-sticker-pic img');
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        return { w: img.naturalWidth, h: img.naturalHeight, cornerAlpha: c.getContext('2d').getImageData(199, 0, 1, 1).data[3] };
      })
    : null;
  check(out?.w === 200 && out?.h === 200 && out.cornerAlpha === 0, `the sticker's PNG is 200×200 and clear where nothing is drawn (${JSON.stringify(out)})`);
  await ctx.close();
}

try {
  if (!ONLY || ONLY === 'room') await room();
  if (!ONLY || ONLY === 'page') await guestbookPage();
  if (!ONLY || ONLY === 'sticker') await sticker();
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);

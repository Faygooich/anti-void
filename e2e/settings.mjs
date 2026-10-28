// «Настройки» (the home screen's link and the game's «Меню»): the sheet itself, the interface's
// colours, «Клавиши...» over it, and «Включить предзагрузку»: off, a room's Blinkie target is not
// fetched ahead; turned back on in the game, it is.
// Needs the local server and the dev server pointed at it:
//   PORT=8094 DATA_DIR=<empty dir> npm run server
//   DEV_API=http://127.0.0.1:8094 npx vite --port 5200 --host 127.0.0.1
//   BASE=http://127.0.0.1:5200/ node e2e/settings.mjs          HEADED=1 to watch
// GIF=1 also films; then: python e2e/frames2gif.py e2e/out/settings
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5200/';
const OUT = process.env.OUT ?? 'e2e/out/settings';
mkdirSync(OUT, { recursive: true });
const url = () => `${BASE}?e2e=1`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, what) => {
  if (!ok) failures++;
  log(ok ? '  ✓' : '  ✗', what);
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});

async function newPage(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => log(`[${name}] PAGEERROR`, e.message));
  page.on('console', (m) => m.type() === 'error' && log(`[${name}] console`, m.text()));
  return page;
}

const waitScreen = (page, name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const hasAsset = (page, id) => page.evaluate((i) => window.__antiVoid.persistence.assets.has(i), id);
const clickText = async (page, text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && e.getClientRects().length), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && e.getClientRects().length);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
};
/** The pointer glides to the element (so the film shows where it goes) and clicks it. */
const glideClick = async (page, sel, text) => {
  const box = await page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].filter((e) => (!t || e.textContent.trim().includes(t)) && e.getClientRects().length).sort((a, b) => a.textContent.length - b.textContent.length)[0];
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    sel,
    text ?? null,
  );
  await page.mouse.move(box.x, box.y, { steps: 12 });
  await sleep(120);
  await page.mouse.click(box.x, box.y);
};

async function signUp(page, username, matia) {
  await page.goto(url()).catch(() => page.goto(url()));
  await waitScreen(page, 'auth', 120000);
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
}

const picture = (page, color) =>
  page.evaluate(async (c) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const g = canvas.getContext('2d');
    g.fillStyle = c;
    g.fillRect(0, 0, 48, 48);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return (await window.__antiVoid.persistence.assets.importFile(blob, 'p.png', 'image')).id;
  }, color);

/**
 * GIF=1: films the clip (the whole screen by default) while `fn` runs, frame by frame with their
 * times, into OUT/frames/<name>/; otherwise a still before and after.
 */
async function film(page, name, fn, clip = { x: 0, y: 0, width: 1280, height: 800 }) {
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const gif = process.env.GIF === '1';
  const loop = (async () => {
    while (on) {
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png`, clip });
      times.push(Date.now());
      if (!gif) break;
    }
  })();
  await fn();
  on = false;
  await loop;
  if (!gif) {
    await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png`, clip });
    times.push(Date.now());
  }
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
}

const sfx = Math.random().toString(36).slice(2, 6);
const A = `sa_${sfx}`;
const B = `sb_${sfx}`;

log('== the owner builds B (a picture) and A (a Blinkie to B)');
const owner = await newPage('owner');
await signUp(owner, `own_${sfx}`, 'Хозяйка');
await owner.evaluate((h) => window.__antiVoid.createSubspace('Бета', h, null), B);
await waitScreen(owner, 'game');
await sleep(1200);
const picB = await picture(owner, '#2f8f5b');
await owner.evaluate(async (pic) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const o = m.createSpatialObject('Картина', 1, 1);
  o.sprite = { ...o.sprite, assetId: pic, frameWidth: 48, frameHeight: 48 };
  client.createObject(o);
  await new Promise((r) => setTimeout(r, 1500));
}, picB);
await owner.evaluate(() => window.__antiVoid.leaveGame());
await waitScreen(owner, 'worlds');
await owner.evaluate((h) => window.__antiVoid.createSubspace('Альфа', h, null), A);
await waitScreen(owner, 'game');
await sleep(1200);
await owner.evaluate(async (b) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const o = m.createBlinkieObject('Блинк', 2, 0);
  o.rules[0].actions = [{ type: 'goToSubspace', handle: b, customArrival: false, x: 0, z: 0 }];
  client.createObject(o);
  await new Promise((r) => setTimeout(r, 1500));
}, B);

log('== the visitor: «Настройки» on the home screen');
const page = await newPage('visitor');
await signUp(page, `vis_${sfx}`, 'Гостья');
check(await page.evaluate(() => localStorage.getItem('anti-void.preload') === null), 'preloading has no saved choice yet');
await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
// A new account is asked «Показать туториал?» first.
await clickText(page, 'Нет');
await sleep(3000);
const homeRow = await page.evaluate(() => [...document.querySelectorAll('.home .link-btn')].map((b) => b.textContent.trim()));
check(homeRow.includes('Настройки') && !homeRow.includes('Клавиши') && !homeRow.includes('Язык'), `home row: ${homeRow.join(' | ')}`);

await film(page, '1-home-settings', async () => {
  await page.mouse.move(640, 300);
  await sleep(400);
  await glideClick(page, '.home .link-btn', 'Настройки');
  await sleep(900);
  const on = await page.evaluate(() => [...document.querySelectorAll('.dialog .toggle')].map((l) => [l.textContent.trim(), l.querySelector('input').checked]));
  check(on.some(([t, c]) => t.includes('Включить предзагрузку') && c), `preloading is on by default (${JSON.stringify(on)})`);
  // The colours: an accent, an ink, and back.
  await glideClick(page, '.dialog .editor-color-row:nth-of-type(1) .swatch:nth-child(2)');
  await sleep(700);
  await glideClick(page, '.dialog .editor-color-row:nth-of-type(2) .swatch:nth-child(2)');
  await sleep(900);
  const vars = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()]);
  check(vars[0] === '#7482ee' && vars[1] === '#1f2b45', `the colours reach the page: ${vars}`);
  await glideClick(page, '.dialog button', 'Как было');
  await sleep(700);
  // Preloading off.
  await glideClick(page, '.dialog .toggle', 'Включить предзагрузку');
  await sleep(900);
});
check(await page.evaluate(() => localStorage.getItem('anti-void.preload') === 'off'), 'turning it off is remembered');

await film(page, '2-home-keys', async () => {
  await glideClick(page, '.dialog button', 'Клавиши');
  await sleep(1000);
  check((await page.evaluate(() => document.querySelectorAll('.keys-row').length)) > 0, '«Клавиши...» opens the keys window');
  await page.keyboard.press('Escape');
  await sleep(700);
  check((await page.evaluate(() => document.querySelectorAll('.dialog').length)) === 1, 'Esc closes only the keys window');
  await glideClick(page, '.dialog button', 'Готово');
  await sleep(700);
});

log('== preloading off: in A, B is not fetched ahead');
check(!(await hasAsset(page, picB)), "the visitor's cache doesn't have B's picture");
await page.evaluate((h) => window.__antiVoid.requestEnter(`@${h}`, null), A);
await waitScreen(page, 'game');
await sleep(6000);
check(!(await hasAsset(page, picB)), 'preloading off: B\'s picture is still not fetched after 6 s');

log('== Меню → Настройки in the game, preloading back on');
await film(page, '3-game-menu-settings', async () => {
  await glideClick(page, 'button', 'Меню');
  await sleep(800);
  const items = await page.evaluate(() => [...document.querySelectorAll('.menu-pop button')].map((b) => b.textContent.trim()));
  check(items.includes('Настройки') && !items.includes('Клавиши') && !items.includes('Язык'), `menu: ${items.join(' | ')}`);
  check(!(await page.evaluate(() => [...document.querySelectorAll('.menu-pop')].some((m) => m.textContent.includes('Частота кадров')))), 'the frame rate left the menu');
  await glideClick(page, '.menu-pop button', 'Настройки');
  await sleep(900);
  await glideClick(page, '.dialog .toggle', 'Включить предзагрузку');
  await sleep(900);
  await glideClick(page, '.dialog button', 'Готово');
  await sleep(600);
});
let got = false;
for (let i = 0; i < 20 && !got; i++) {
  await sleep(500);
  got = await hasAsset(page, picB);
}
check(got, 'preloading back on: B\'s picture lands in the cache');

log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

// The template drawing editors of a profile: the avatar's frame (its hole kept clear, the result
// live) and the panels' 9-slice frame (24/48/96, the cut lines, «Углы картинки» set from it).
// Runs on the profile sandbox (no server):
//   node node_modules/vite/bin/vite.js --config tools/profile-sandbox/vite.config.ts --host 127.0.0.1 --port 5241
//   BASE=http://127.0.0.1:5241/ node e2e/draw-templates.mjs        shots in e2e/out/draw-templates/; PHONE=1 for 390 px
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5241/';
const PHONE = process.env.PHONE === '1';
const OUT = 'e2e/out/draw-templates';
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
await page.setViewport(PHONE ? { width: 390, height: 800, hasTouch: false } : { width: 1366, height: 860 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const pre = PHONE ? 'phone-' : '';
const shot = async (name) => {
  await sleep(400);
  // Firefox now and then can't take one right after a layout change: once more a moment later.
  await page.screenshot({ path: `${OUT}/${pre}${name}.png` }).catch(() => sleep(1000).then(() => page.screenshot({ path: `${OUT}/${pre}${name}.png` })));
  log('shot', name);
};
const clickText = async (sel, text) => {
  const ok = await page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim() === t && e.offsetParent);
      el?.click();
      return !!el;
    },
    sel,
    text,
  );
  if (!ok) log('  ✗ no', sel, text);
  await sleep(450);
  return ok;
};
/** A stroke from one point of the canvas to another, as shares of its size. */
const stroke = async (from, to) => {
  const c = await page.$eval('.draw-canvas', (el) => {
    const b = el.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  });
  await page.mouse.move(c.x + c.w * from[0], c.y + c.h * from[1]);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(c.x + c.w * (from[0] + ((to[0] - from[0]) * i) / 20), c.y + c.h * (from[1] + ((to[1] - from[1]) * i) / 20));
  await page.mouse.up();
  await sleep(300);
};
/** Alpha of a picture's pixels at shares of its size. */
const alphaAt = (src, pts) =>
  page.evaluate(
    async (s, p) => {
      const img = new Image();
      img.src = s;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return { w: c.width, h: c.height, a: p.map(([x, y]) => g.getImageData(Math.min(c.width - 1, Math.floor(x * c.width)), Math.min(c.height - 1, Math.floor(y * c.height)), 1, 1).data[3]) };
    },
    src,
    pts,
  );

await page.goto(`${BASE}?e2e=1`);
await page.waitForSelector('.pf-card', { timeout: 90000 });
await sleep(1500);
// The sandbox's own bar would cover the whole-screen editor's top on a phone; the game has none.
if (PHONE) await page.addStyleTag({ content: '.sandbox-bar { display: none !important; }' });
await clickText('button', 'Редактировать');

// ---- the avatar's frame ----
const av = await page.$eval('.pf-avatar', (e) => {
  const b = e.getBoundingClientRect();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
});
await page.mouse.click(av.x, av.y);
await page.waitForFunction(() => document.querySelectorAll('.pf-pop-avatar .draw-open-btn').length >= 2, { timeout: 8000 });
await page.evaluate(() => document.querySelectorAll('.pf-pop-avatar .draw-open-btn')[1].click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await sleep(600);
check(await page.$('.draw-tpl'), 'the frame editor shows the template lines');
const size = await page.$eval('.draw-canvas', (c) => [c.width, c.height]);
check(size[0] === 256 && size[1] === 256, `the frame canvas is 256×256 (${size})`);
if (PHONE) {
  // A phone opens it over the whole screen.
  check(await page.waitForSelector('.draw-tpl-preview', { timeout: 5000 }).then(() => true, () => false), 'a phone shows the preview');
}
await shot('01-frame-empty');
// Corner to corner, right through the avatar's place.
// (From the bottom up: the sandbox's bar may cover the canvas's top on a phone.)
await stroke([0.97, 0.97], [0.03, 0.03]);
await stroke([0.03, 0.97], [0.97, 0.03]);
await stroke([0.5, 0.98], [0.5, 0.02]);
await sleep(400);
check(await page.$('.draw-tpl-frame'), 'the preview shows the frame over the avatar');
await shot('02-frame-drawn');
if (!PHONE) {
  // Over the whole screen the preview sits in the side dock.
  await page.click('.draw-expand');
  check(await page.waitForSelector('.draw-dock .draw-tpl-preview', { timeout: 5000 }).then(() => true, () => false), 'the whole screen shows the preview in the dock');
  await shot('02b-frame-full');
  await page.click('.draw-collapse');
  await sleep(400);
}
if (PHONE) await page.evaluate(() => document.querySelector('.draw-collapse, [aria-label="Свернуть"]')?.click());
await sleep(300);
await clickText('.draw-dialog button', 'Готово');
await page.waitForFunction(() => document.querySelector('.pf-frame'), { timeout: 10000 }).catch(async (e) => {
  await shot('fail-frame');
  log('  page errors:', errors);
  throw e;
});
const frameSrc = await page.$eval('.pf-frame', (e) => e.src);
const fa = await alphaAt(frameSrc, [
  [0.5, 0.5],
  [0.3, 0.3],
  [0.04, 0.96],
  [0.5, 0.96],
]);
check(fa.a[0] === 0 && fa.a[1] === 0, `the avatar's place stays clear (alpha ${fa.a[0]}, ${fa.a[1]})`);
check(fa.a[2] > 0 && fa.a[3] > 0, `the frame's edge is painted (alpha ${fa.a[2]}, ${fa.a[3]})`);
await shot('03-frame-on-profile');
await page.keyboard.press('Escape');
await sleep(400);

// ---- the panels' frame ----
await clickText('.pf-bar-tab', 'Плашки');
await page.waitForFunction(() => [...document.querySelectorAll('.draw-open-btn')].some((b) => b.offsetParent), { timeout: 8000 });
await page.evaluate(() => [...document.querySelectorAll('.draw-open-btn')].filter((b) => b.offsetParent).pop().click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await sleep(600);
const p0 = await page.$eval('.draw-canvas', (c) => [c.width, c.height]);
check(p0[0] === 48 && p0[1] === 48, `the panel frame starts at 48×48 (${p0})`);
check(await page.$('.draw-tpl-sizes'), 'the sizes 24 / 48 / 96 are offered');
await shot('04-panel-empty');
await clickText('.draw-tpl-sizes button', '96');
await sleep(400);
const p1 = await page.$eval('.draw-canvas', (c) => [c.width, c.height]);
check(p1[0] === 96 && p1[1] === 96, `«96» makes the canvas 96×96 (${p1})`);
// A rim round the edge, and a stroke over the middle (the look fills the panel with it).
await stroke([0.05, 0.05], [0.95, 0.05]);
await stroke([0.95, 0.05], [0.95, 0.95]);
await stroke([0.95, 0.95], [0.05, 0.95]);
await stroke([0.05, 0.95], [0.05, 0.05]);
await stroke([0.1, 0.1], [0.9, 0.9]);
await sleep(400);
check(await page.$('.draw-tpl-panel'), 'the preview shows panels');
await shot('05-panel-drawn');
if (PHONE) await page.evaluate(() => document.querySelector('.draw-collapse, [aria-label="Свернуть"]')?.click());
await sleep(300);
await clickText('.draw-dialog button', 'Готово');
await sleep(2500);
const slice = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.slider')].find((e) => e.textContent.includes('Углы картинки'));
  return row?.querySelector('input')?.value ?? null;
});
check(/^32\b/.test(slice ?? ''), `«Углы картинки» set to a third of 96 (${slice})`);
await shot('06-panel-on-profile');

if (errors.length) log('page errors:', errors);
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);

// The selection (26w49a step 5b): a rectangle, a lasso and the magic wand under one tool (W goes
// round them); brushes, the bucket and Del work only inside it; Ctrl+D, Ctrl+Z, «Обратить»; T over
// it moves only the selected piece; Ctrl+C / Ctrl+V paste it as a new layer in place; the phone row.
// Uses the Pages edition:  npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/drawing-select.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/drawing-select';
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
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const box = () => page.$eval('.draw-full .draw-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
/** The canvas's colour at (u, v) of its size, as shown. */
const pixel = (u, v) =>
  page.evaluate(
    (u, v) => {
      const c = document.querySelector('.draw-full .draw-canvas');
      return [...c.getContext('2d').getImageData(Math.floor(c.width * u), Math.floor(c.height * v), 1, 1).data];
    },
    u,
    v,
  );
/** Picks the ready colour nearest to `rgb`. */
async function color(rgb) {
  await page.evaluate((want) => {
    const d = (s) => {
      const m = s.style.backgroundColor.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
      return Math.hypot(m[0] - want[0], m[1] - want[1], m[2] - want[2]);
    };
    [...document.querySelectorAll('.draw-dock .draw-colors > .swatch:not(.swatch-own)')].sort((a, b) => d(a) - d(b))[0].click();
  }, rgb);
  await sleep(100);
}
const red = (p) => p[3] > 100 && p[0] > 180 && p[1] < 140 && p[2] < 140;
const blue = (p) => p[3] > 100 && p[2] > 180 && p[0] < 140;
const clear = (p) => p[3] < 10;

const layerNames = () => page.$$eval('.draw-layer', (els) => els.map((e) => e.querySelector('.draw-layer-name')?.textContent ?? e.querySelector('input')?.value));
const green = (p) => p[3] > 100 && p[1] > 150 && p[0] < 150 && p[2] < 150;
const ants = () => page.$$eval('.draw-ants path', (els) => els.length);
const antsPath = () => page.$eval('.draw-ants path', (e) => e.getAttribute('d')).catch(() => '');
/** A drag over the canvas from (u0, v0) to (u1, v1), with keys held. */
async function drag(u0, v0, u1, v1, opts = {}) {
  const r = await box();
  if (opts.shift) await page.keyboard.down('Shift');
  await page.mouse.move(r.x + r.w * u0, r.y + r.h * v0);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w * u1, r.y + r.h * v1, { steps: 10 });
  await page.mouse.up();
  if (opts.shift) await page.keyboard.up('Shift');
  await sleep(250);
}
async function lasso(pts) {
  const r = await box();
  await page.mouse.move(r.x + r.w * pts[0][0], r.y + r.h * pts[0][1]);
  await page.mouse.down();
  for (const [u, v] of pts.slice(1)) await page.mouse.move(r.x + r.w * u, r.y + r.h * v, { steps: 6 });
  await page.mouse.up();
  await sleep(250);
}
async function clickAt(u, v) {
  const r = await box();
  await page.mouse.click(r.x + r.w * u, r.y + r.h * v);
  await sleep(250);
}
const kind = (k) => page.$eval(`.draw-select-bar [data-kind="${k}"]`, (b) => b.click()).then(() => sleep(100));
const kindOn = () => page.$eval('.draw-select-bar [aria-pressed="true"]', (b) => b.dataset.kind);
const action = (text) => page.evaluate((text) => [...document.querySelectorAll('.draw-sel-actions button')].find((b) => b.textContent.includes(text)).click(), text).then(() => sleep(250));
const tool = (id) => page.$eval(`.draw-full-tools .draw-tool[data-tool="${id}"]`, (b) => b.click()).then(() => sleep(100));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
await page.evaluate(() => document.querySelector('.draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await page.$eval('.draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full .draw-frames');
await sleep(400);

log('a rectangle: paint only inside it');
await page.keyboard.press('KeyW');
await sleep(150);
await kind('rect');
check(!!(await page.$('.draw-full-tools .draw-tool[data-tool="select"][aria-pressed="true"]')), 'W picks the selection tool');
await drag(0.2, 0.2, 0.5, 0.5);
check((await ants()) === 2, 'marching ants round it');
check((await page.$$('.draw-sel-actions button')).length === 3, 'Снять, Обратить, Стереть in the top bar');
await color([232, 88, 73]);
await tool('fill');
await clickAt(0.8, 0.8);
check(red(await pixel(0.35, 0.35)) && clear(await pixel(0.8, 0.8)) && clear(await pixel(0.15, 0.35)), 'the bucket fills only the selection');
await color([90, 169, 230]);
await tool('brush');
await drag(0.05, 0.3, 0.95, 0.3);
check(blue(await pixel(0.35, 0.3)) && clear(await pixel(0.1, 0.3)) && clear(await pixel(0.7, 0.3)), 'a stroke across paints only inside');
await page.screenshot({ path: `${OUT}/01-rect.png` });

log('Ctrl+D, Ctrl+Z, «Обратить»');
await page.keyboard.down('Control');
await page.keyboard.press('KeyD');
await page.keyboard.up('Control');
await sleep(200);
check((await ants()) === 0, 'Ctrl+D: nothing selected');
await page.keyboard.down('Control');
await page.keyboard.press('KeyZ');
await page.keyboard.up('Control');
await sleep(200);
check((await ants()) === 2, 'Ctrl+Z brings the selection back');
await action('Обратить');
await color([111, 191, 90]);
await tool('fill');
await clickAt(0.8, 0.8);
check(green(await pixel(0.8, 0.8)) && red(await pixel(0.35, 0.4)), 'inverted: the bucket fills round it, not in it');

log('the wand');
await tool('select');
await page.keyboard.down('Control');
await page.keyboard.press('KeyD');
await page.keyboard.up('Control');
await page.keyboard.press('KeyW');
await sleep(100);
const k1 = await kindOn();
await page.keyboard.press('KeyW');
await sleep(100);
const k2 = await kindOn();
check(k1 === 'lasso' && k2 === 'wand', `W again goes round: rect → ${k1} → ${k2}`);
check(!!(await page.$('.draw-select-bar .draw-wand-tol')), 'the wand has its tolerance slider');
await clickAt(0.8, 0.8);
check((await ants()) === 2, 'a click picks the green around');
await page.screenshot({ path: `${OUT}/02-wand.png` });
await page.keyboard.press('Delete');
await sleep(200);
check(clear(await pixel(0.8, 0.8)) && red(await pixel(0.35, 0.4)) && blue(await pixel(0.35, 0.3)), 'Del erases only the green');

log('T over a selection, Shift adds, «Вычесть»');
await kind('rect');
await drag(0.2, 0.2, 0.3, 0.5);
const one = await antsPath();
await drag(0.4, 0.2, 0.5, 0.5, { shift: true });
const two = await antsPath();
check(two.length > one.length, 'Shift adds a second rectangle');
await page.evaluate(() => [...document.querySelectorAll('.draw-sel-mode button, .draw-sel-mode [role="radio"]')].find((b) => b.textContent.includes('Вычесть')).click());
await drag(0.15, 0.15, 0.35, 0.55);
const three = await antsPath();
check(three !== two && three.length > 0, '«Вычесть» takes the first one away');
await page.evaluate(() => [...document.querySelectorAll('.draw-sel-mode button, .draw-sel-mode [role="radio"]')].find((b) => b.textContent.includes('Новое')).click());
await drag(0.2, 0.2, 0.5, 0.5);
await page.keyboard.press('KeyT');
await page.waitForSelector('.draw-tf', { timeout: 3000 });
check((await ants()) === 0, 'the ants rest while it is transformed');
const r = await box();
const tf = await page.$eval('.draw-tf', (e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
await page.mouse.move(tf.x, tf.y);
await page.mouse.down();
await page.mouse.move(tf.x + r.w * 0.4, tf.y + r.h * 0.4, { steps: 10 });
await page.mouse.up();
await sleep(200);
await page.keyboard.press('Enter');
await sleep(300);
check(clear(await pixel(0.35, 0.4)) && red(await pixel(0.75, 0.8)), 'only the selected piece moved');
check((await ants()) === 0, 'and the selection went with it');
await page.screenshot({ path: `${OUT}/03-moved.png` });
await page.keyboard.press('KeyW');
await sleep(300);
await page.keyboard.down('Control');
await page.keyboard.press('KeyZ');
await page.keyboard.up('Control');
await sleep(300);
check(red(await pixel(0.35, 0.4)) && (await ants()) === 2, 'Ctrl+Z: back in place, selected again');

log('copy and paste in place');
const before = (await layerNames()).length;
await page.keyboard.down('Control');
await page.keyboard.press('KeyC');
await page.keyboard.press('KeyV');
await page.keyboard.up('Control');
await page.waitForSelector('.draw-tf', { timeout: 5000 }).catch(() => null);
await sleep(300);
const pasted = await page.$('.draw-tf');
check(!!pasted && (await layerNames()).length === before + 1, `Ctrl+C, Ctrl+V: a new layer (${before} → ${(await layerNames()).length})`);
if (pasted) {
  const at = await page.$eval('.draw-tf', (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y }; });
  check(Math.abs(at.x - (r.x + r.w * 0.2)) < 12 && Math.abs(at.y - (r.y + r.h * 0.2)) < 40, `…where it was copied from (${Math.round(at.x - r.x)}, ${Math.round(at.y - r.y)})`);
  await page.keyboard.press('Enter');
  await sleep(200);
}

log('a lasso');
await page.keyboard.down('Control');
await page.keyboard.press('KeyD');
await page.keyboard.up('Control');
await kind('lasso');
await lasso([[0.6, 0.1], [0.9, 0.1], [0.9, 0.4], [0.6, 0.4]]);
check((await ants()) === 2, 'the lasso closes into a selection');
await color([90, 169, 230]);
await tool('brush');
await drag(0.55, 0.25, 0.95, 0.25);
check(blue(await pixel(0.75, 0.25)) && clear(await pixel(0.57, 0.25)), 'a stroke stays inside the lasso');
await page.screenshot({ path: `${OUT}/04-lasso.png` });

log('a phone');
await tool('select');
await page.setViewport({ width: 360, height: 740 });
await sleep(800);
check(!!(await page.$('.draw-phone-selrow .draw-select-bar')) && !!(await page.$('.draw-phone-selrow .draw-sel-actions')), 'the phone has the selection rows');
const onScreen = await page.$$eval('.draw-sel-actions button', (bs) => bs.every((b) => b.getBoundingClientRect().right <= innerWidth));
check(onScreen, 'Снять, Обратить, Стереть all on screen');
await page.screenshot({ path: `${OUT}/05-phone.png` });

check(!errors.length, `no page errors (${errors.join(' | ')})`);
log(failures ? `FAILED: ${failures}` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);

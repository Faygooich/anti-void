// A picture brought in (26w49a step 5a): a GIF comes in as frames on a layer of its own, in the
// transform frame; «Применить» is one step that undoes with its frames; a drawing made here
// opens again with its layers (a picture from elsewhere: «Картинка»). Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/drawing-import.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/drawing-import';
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

const tabs = () => page.$$eval('.draw-frame-tab', (els) => els.map((e) => ({ n: e.textContent.trim(), on: e.getAttribute('aria-selected') === 'true' })));
const activeTab = async () => (await tabs()).findIndex((t) => t.on) + 1;
const press = (label) => page.$eval(`.draw-frames [aria-label="${label}"]`, (b) => b.click()).then(() => sleep(200));
const undo = () => page.$eval('.draw [aria-label^="Отменить"]', (b) => b.click()).then(() => sleep(200));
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
/** A thick horizontal stroke across the canvas at height v. */
async function band(v) {
  const r = await box();
  await page.mouse.move(r.x + r.w * 0.1, r.y + r.h * v);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w * 0.9, r.y + r.h * v, { steps: 12 });
  await page.mouse.up();
  await sleep(250);
}
const red = (p) => p[3] > 100 && p[0] > 180 && p[1] < 140 && p[2] < 140;
const blue = (p) => p[3] > 100 && p[2] > 180 && p[0] < 140;
const clear = (p) => p[3] < 10;
/** Grey: the channels close together, some alpha (the onion skin). */
const grey = (p) => p[3] > 10 && p[3] < 100 && Math.max(p[0], p[1], p[2]) - Math.min(p[0], p[1], p[2]) < 24;

const tabCount = () => page.$$eval('.draw-frame-tab', (els) => els.length);
const layerNames = () => page.$$eval('.draw-layer', (els) => els.map((e) => e.querySelector('.draw-layer-name')?.textContent ?? e.querySelector('input')?.value));
/** A 3-frame GIF (red, green, blue squares) made in the page with the editor's own encoder, dropped on the canvas. */
async function dropGif() {
  await page.evaluate(async () => {
    const { encodeGif } = await import('/src/ui/drawing/exportFrames.ts');
    const frames = ['#e8594a', '#6fbf5a', '#5aa9e6'].map((c) => {
      const cv = document.createElement('canvas');
      cv.width = 80;
      cv.height = 80;
      const g = cv.getContext('2d');
      g.fillStyle = c;
      g.fillRect(0, 0, 80, 80);
      return cv;
    });
    const file = new File([encodeGif(frames, 8)], 'anim.gif', { type: 'image/gif' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const el = document.querySelector('.draw-full .draw-canvas');
    for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
}

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
await page.evaluate(() => document.querySelector('.draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await page.$eval('.draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full .draw-frames');
await sleep(400);

log('a GIF comes in as frames');
await dropGif();
await page.waitForSelector('.draw-tf', { timeout: 15000 });
await sleep(300);
check((await tabCount()) === 3, `three frames for its three (${await tabCount()})`);
check((await layerNames()).length === 2, `on a layer of its own (${await layerNames()})`);
check(red(await pixel(0.5, 0.5)), 'frame 1 shows its first picture');
const frozen = await page.$eval('.draw-frames-wrap', (e) => e.hasAttribute('inert'));
check(frozen, 'the frames and panels wait while it is placed');
await page.screenshot({ path: `${OUT}/01-gif.png` });
await page.evaluate(() => [...document.querySelectorAll('.draw-tf-bar button')].find((b) => b.textContent.includes('Применить')).click());
await sleep(300);
const seen = [];
for (let i = 0; i < 3; i++) {
  await page.$$eval('.draw-frame-tab', (els, i) => els[i].click(), i);
  await sleep(200);
  seen.push(await pixel(0.5, 0.5));
}
check(red(seen[0]) && seen[1][1] > 150 && seen[1][0] < 150 && blue(seen[2]), `each frame got its picture (${seen.map((p) => p.slice(0, 3)).join(' | ')})`);
await undo();
check((await tabCount()) === 1 && (await layerNames()).length === 1 && clear(await pixel(0.5, 0.5)), '↶ takes it away with its layer and frames');

log('a picture, called off');
await dropGif();
await page.waitForSelector('.draw-tf', { timeout: 15000 });
await page.keyboard.press('Escape');
await sleep(300);
check(!(await page.$('.draw-tf')) && (await tabCount()) === 1 && (await layerNames()).length === 1, 'Esc: nothing of it stays');
check(!!(await page.$('.draw-full')), '…and the whole screen stays open');

log('T on a layer, turned');
await page.$eval('.draw-tool[data-tool="brush"]', (b) => b.click());
await page.$eval('.draw-preview-btn', (b) => b.click());
await page.evaluate(() => [...document.querySelectorAll('.draw-preset-pick')].find((b) => b.textContent.includes('Карандаш')).click());
// An even line, as the marker drew: no tapers, no pressure made up from the speed.
await page.evaluate(() => [...document.querySelectorAll('.draw-brush-popover button')].find((b) => b.textContent.includes('Настройки')).click());
await page.evaluate(() => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  for (const l of document.querySelectorAll('.draw-brush-popover .draw-brush-slider')) {
    if (!/Сужение|Нажим - размер/.test(l.textContent)) continue;
    const i = l.querySelector('input');
    set.call(i, '0');
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const fake = [...document.querySelectorAll('.draw-brush-popover label')].find((l) => l.textContent.includes('Нажим для мыши'))?.querySelector('input');
  if (fake?.checked) fake.click();
});
await page.mouse.click(5, 5);
await color([232, 88, 73]);
await band(0.3);
await page.keyboard.press('KeyT');
await page.waitForSelector('.draw-tf', { timeout: 3000 });
await page.evaluate(() => [...document.querySelectorAll('.draw-tf-bar button')].find((b) => b.getAttribute('aria-label') === 'Повернуть на 90°').click());
await sleep(200);
check(red(await pixel(0.5, 0.5)) && clear(await pixel(0.15, 0.3)), 'turned by 90°: the band stands upright through the middle');
await page.keyboard.press('Enter');
await sleep(400);
check(red(await pixel(0.5, 0.5)) && clear(await pixel(0.15, 0.3)), 'Enter lands it');
check(!!(await page.$('.draw-tf')), 'the transform tool stays: the frame is round the layer again');
await page.keyboard.press('KeyB');
await sleep(300);
check(!(await page.$('.draw-tf')) && red(await pixel(0.5, 0.5)), 'B: back to the brush, the frame goes, the picture stays');
await page.screenshot({ path: `${OUT}/02-turned.png` });

// A drawing made here opens again with its own layers (kept on this device, see drawing-reopen.mjs);
// a picture from elsewhere opens as «Картинка» (checked there).
log('the drawing opens again with its layers');
const drawnNames = await layerNames();
await page.$eval('.draw-collapse', (b) => b.click());
await sleep(300);
await page.evaluate(() => [...document.querySelectorAll('.draw-dialog button')].find((b) => b.textContent.trim() === 'Готово').click());
await page.waitForFunction(() => !document.querySelector('.draw-dialog'), { timeout: 15000 });
await page.waitForFunction(() => document.body.innerText.includes('1 кадр') || !!document.querySelector('.part-panel img, img'), { timeout: 20000 }).catch(() => null);
await sleep(1500);
await page.evaluate(() => document.querySelector('.draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await page.$eval('.draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full .draw-layer');
await sleep(800);
const names = await layerNames();
check(JSON.stringify(names) === JSON.stringify(drawnNames) && !names.includes('Картинка'), `its own layers, no «Картинка» (top first: ${names} = ${drawnNames})`);
check(red(await pixel(0.5, 0.5)), 'the picture shows');
await page.screenshot({ path: `${OUT}/03-base.png` });

check(!errors.length, `no page errors (${errors.join(' | ')})`);
log(failures ? `FAILED: ${failures}` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);

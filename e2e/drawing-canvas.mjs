// «Фон и Холст» (26w49a): the picture's pixels from the place's limit down to 2×2. Stretched or
// cut around a point of nine, one step of the history; a Матия's part takes the small frame as
// it is and turns pixel art on. Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/drawing-canvas.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/drawing-canvas';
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

const dims = () => page.$eval('.draw-full .draw-canvas', (c) => `${c.width}×${c.height}`);
async function setField(label, v) {
  const sel = `.draw-full .draw-canvas-size input[aria-label="${label}"]`;
  await page.$eval(sel, (i) => i.select());
  await page.type(sel, String(v));
  await page.$eval(sel, (i) => i.blur());
  await sleep(150);
}
const applyBtn = () => page.evaluate(() => [...document.querySelectorAll('.draw-full .draw-canvas-size button')].find((b) => b.textContent.trim() === 'Изменить').click());
async function answer(how, anchorLabel) {
  await page.waitForSelector('#draw-resize-title', { timeout: 5000 });
  await page.evaluate((how) => [...document.querySelectorAll('.dialog .seg button, .dialog [role="radio"], .dialog button')].find((b) => b.textContent.trim() === how)?.click(), how);
  await sleep(150);
  if (anchorLabel) await page.$eval(`.pivot-grid [aria-label="${anchorLabel}"]`, (b) => b.click());
  await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Изменить').click());
  await sleep(400);
}

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
await page.evaluate(() => document.querySelector('.draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await sleep(500);

log('the window');
check(!(await page.$('.draw-dialog-size')), 'no «Квадрат / Широкий / Свой» over the canvas any more');
check(!(await page.$('.draw-dialog .draw-canvas-size')), 'the form keeps only drawing: «Размер» is over the whole screen');
await page.$eval('.draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full .draw-canvas-size');
await sleep(400);
const head = await page.$$eval('.draw-dock-head', (h) => h.map((x) => x.textContent));
check(head.includes('Фон и Холст'), `the panel is «Фон и Холст» (${head})`);
const start = await dims();
check(start === '256×240', `the part's frame to start (${start})`);

log('a clean canvas changes at once');
await setField('Ширина', 128);
await setField('Высота', 120);
await applyBtn();
await sleep(300);
check(!(await page.$('#draw-resize-title')) && (await dims()) === '128×120', `no question over a clean canvas (${await dims()})`);

log('stretch');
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
await band(0.25);
check(red(await pixel(0.5, 0.25)), 'a red band at the top');
await setField('Ширина', 16);
await setField('Высота', 15);
await applyBtn();
await answer('Растянуть');
check((await dims()) === '16×15', `stretched to 16×15 (${await dims()})`);
check(red(await pixel(0.5, 0.25)), 'the band is still there, smaller');
await page.screenshot({ path: `${OUT}/01-small.png` });
const crisp = await page.$eval('.draw-full .draw-canvas', (c) => getComputedStyle(c).imageRendering);
check(/pixelated|crisp/.test(crisp), `a small canvas shows by whole pixels (${crisp})`);
await undo();
check((await dims()) === '128×120' && red(await pixel(0.5, 0.25)), '↶ gives the old size and drawing back');

log('crop around a point');
await setField('Ширина', 64);
await setField('Высота', 120);
await applyBtn();
await page.waitForSelector('#draw-resize-title');
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Обрезать или расширить').click());
await sleep(300);
await page.screenshot({ path: `${OUT}/00-question.png` });
await page.keyboard.press('Escape');
await sleep(200);
await applyBtn();
await answer('Обрезать или расширить', 'Верх, слева');
check((await dims()) === '64×120', `cut to 64×120 (${await dims()})`);
check(red(await pixel(0.5, 0.25)), 'the left half of the band stays, top left kept');
await undo();
await setField('Ширина', 32);
await setField('Высота', 30);
await applyBtn();
await answer('Растянуть');

log('the part takes it');
await page.$eval('.draw-collapse', (b) => b.click());
await sleep(300);
await page.screenshot({ path: `${OUT}/01b-form.png` });
await page.evaluate(() => [...document.querySelectorAll('.draw-dialog button')].find((b) => b.textContent.trim() === 'Готово').click());
await page.waitForFunction(() => !document.querySelector('.draw-dialog'), { timeout: 15000 });
await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === '32'), { timeout: 30000 }).catch(() => null);
await sleep(500);
const fields = await page.evaluate(() => [...document.querySelectorAll('.part-panel input, input')].filter((i) => !i.closest('.draw-dialog')).map((i) => i.value));
check(fields.includes('32') && fields.includes('30'), `the part's frame is 32×30 now`);
const pixelOn = await page.evaluate(() => {
  const row = [...document.querySelectorAll('label, .toggle, .row')].find((x) => x.textContent.trim().startsWith('Пиксель-арт'));
  return row?.querySelector('input')?.checked ?? null;
});
check(pixelOn === true, `pixel art turned on for it (${pixelOn})`);
await page.screenshot({ path: `${OUT}/02-part.png` });

check(!errors.length, `no page errors (${errors.join(' | ')})`);
log(failures ? `FAILED: ${failures}` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);

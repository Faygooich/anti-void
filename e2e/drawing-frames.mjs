// The drawing editor's frames (26w49a): tabs over the canvas on the whole screen; add, copy,
// move, delete, every step undoes; the onion skin (the previous frame grey and faint) only on
// screen; «,» «.» step through frames; the form shows «кадр N из M»; a Матия's part gets a strip
// of the frames and counts them. Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/drawing-frames.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/drawing-frames';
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

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
await page.evaluate(() => document.querySelector('.draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await sleep(500);

log('the form');
check(!(await page.$('.draw-frames')), 'in the form: no frame tabs');
await page.$eval('.draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full .draw-frames');
await sleep(400);

log('frames');
check(JSON.stringify(await tabs()) === '[{"n":"1","on":true}]', 'one frame to start');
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
await page.evaluate(() => {
  const r = document.querySelector('.draw-optbar .draw-slider input[type="range"]');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(r, r.max);
  r.dispatchEvent(new Event('input', { bubbles: true }));
  r.dispatchEvent(new Event('change', { bubbles: true }));
});
await color([232, 88, 73]);
await band(0.3);
check(red(await pixel(0.5, 0.3)), `a red band on frame 1 (${await pixel(0.5, 0.3)})`);
await press('Новый кадр');
check((await tabs()).length === 2 && (await activeTab()) === 2, 'a new frame comes after and is shown');
check(clear(await pixel(0.5, 0.3)), 'the new frame is clear');
await color([89, 169, 230]);
await band(0.6);
check(blue(await pixel(0.5, 0.6)) && clear(await pixel(0.5, 0.3)), `a blue band on frame 2 only (${await pixel(0.5, 0.6)} / ${await pixel(0.5, 0.3)})`);

log('the onion');
await page.$eval('.draw-onion', (b) => b.click());
await sleep(200);
const onion = await pixel(0.5, 0.3);
check(grey(onion), `the onion: frame 1's red shows grey and faint (${onion})`);
check(blue(await pixel(0.5, 0.6)), '…and frame 2 shows over it as it is');
await page.screenshot({ path: `${OUT}/00-full-onion.png` });
// The onion is the screen's only: the frames handed on have none of it.
const out = await page.evaluate(async () => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Готово');
  return !!btn;
});
check(out, 'Готово is there');
await page.keyboard.press('KeyO');
await sleep(200);
check(clear(await pixel(0.5, 0.3)), 'O puts the onion away');

log('keys and steps');
await page.keyboard.press('Comma');
await sleep(200);
check((await activeTab()) === 1 && red(await pixel(0.5, 0.3)), '«,» goes to the frame before');
await page.keyboard.press('Period');
await sleep(200);
check((await activeTab()) === 2, '«.» to the frame after');
await press('Копия кадра');
check((await tabs()).length === 3 && (await activeTab()) === 3 && blue(await pixel(0.5, 0.6)), 'a copy of frame 2 comes after it');
await press('Кадр левее');
check((await activeTab()) === 2, 'the copy moved left');
await undo();
check((await activeTab()) === 3, '↶ moves it back');
await press('Удалить кадр');
check((await tabs()).length === 2, 'the frame deleted');
await undo();
check((await tabs()).length === 3, '↶ brings it back');
await press('Удалить кадр');

log('drag and drop');
check(!(await page.$('.draw-full-tools .draw-color-chip')), 'no colour chip under the tools');
// Frame 1 (red) dragged past frame 2 (blue): now blue is first.
const tabBox = (i) => page.$$eval('.draw-frame-tab', (els, i) => { const r = els[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; }, i);
const t1 = await tabBox(0);
const t2 = await tabBox(1);
await page.mouse.move(t1.x, t1.y);
await page.mouse.down();
await page.mouse.move(t1.x + 8, t1.y, { steps: 2 });
await page.mouse.move(t2.x + t2.w, t2.y, { steps: 6 });
await sleep(100);
const lifted = await page.$$eval('.draw-frame-tab', (els) => els.map((e) => e.getAttribute('data-dragged')).join(','));
log('    tabs while dragging:', lifted, await page.$$eval('.draw-frame-tab', (els) => els.map((e) => e.getAttribute('data-drop')).join(',')));
await page.mouse.up();
await sleep(250);
check(/true/.test(lifted), 'the tab lifts while dragged');
await page.$$eval('.draw-frame-tab', (els) => els[0].click());
await sleep(200);
check(blue(await pixel(0.5, 0.6)) && clear(await pixel(0.5, 0.3)), 'after the drop the blue frame is first');
await page.$$eval('.draw-frame-tab', (els) => els[1].click());
await sleep(200);
check(red(await pixel(0.5, 0.3)), '…and the red one second');
await undo();
await page.$$eval('.draw-frame-tab', (els) => els[0].click());
await sleep(200);
check(red(await pixel(0.5, 0.3)), '↶ puts the order back');

log('background');
check(!(await page.$('.draw-full .draw-picture .btn') && (await page.$$eval('.draw-full .draw-picture .btn', (b) => b.some((x) => x.textContent.includes('Картинка'))))), 'no «Картинка...» button');
async function pickBg(label) {
  await page.$eval('.draw-full .draw-bg-pick', (b) => b.click());
  await page.waitForSelector('.dd-pop [role="option"]');
  await page.evaluate((label) => [...document.querySelectorAll('.dd-pop [role="option"]')].find((o) => o.textContent.trim() === label).click(), label);
  await sleep(300);
}
await pickBg('Чёрный');
const empty = () => pixel(0.5, 0.05);
check(JSON.stringify(await empty()) === '[0,0,0,255]', `«Чёрный»: black under the drawing (${await empty()})`);
await page.screenshot({ path: `${OUT}/04-bg-black.png` });
await pickBg('Тёмный клетчатый');
check((await empty())[3] === 0, 'a checker one leaves the picture clear');
await page.screenshot({ path: `${OUT}/05-bg-checker.png` });
const remembered = await page.evaluate(() => JSON.parse(localStorage.getItem('anti-void.drawing')).background);
check(remembered === 'checkDark', `the background is remembered on the device (${remembered})`);
await pickBg('Прозрачный белый');

log('play');
await page.$eval('.draw-play', (b) => b.click());
const seen = new Set();
for (let i = 0; i < 12; i++) {
  seen.add(await activeTab());
  await sleep(60);
}
await page.$eval('.draw-play', (b) => b.click());
check(seen.size === 2, `▶ goes round the frames (${[...seen]})`);

log('the form again');
await page.$eval('.draw-collapse', (b) => b.click());
await sleep(400);
const chip = await page.$eval('.draw-layer-chip', (e) => e.textContent).catch(() => '');
check(/кадр \d из 2/.test(chip), `the form says which frame (${chip})`);
await page.screenshot({ path: `${OUT}/01-form.png` });

log('a strip for the part');
await page.evaluate(() => [...document.querySelectorAll('.draw-dialog button')].find((b) => b.textContent.trim() === 'Готово').click());
await page.waitForFunction(() => !document.querySelector('.draw-dialog'), { timeout: 15000 });
await page.waitForFunction(() => document.body.innerText.includes('2 кадра в листе'), { timeout: 15000 }).then(
  () => check(true, 'the part takes the two frames as a sheet («2 кадра в листе»)'),
  async () => check(false, `the part takes the two frames as a sheet («2 в листе»): ${(await page.evaluate(() => document.body.innerText)).match(/.{0,40}в листе.{0,20}|Кадр.{0,60}/g)}`),
);
await page.screenshot({ path: `${OUT}/02-part.png` });

check(!errors.length, `no page errors (${errors.join(' | ')})`);
log(failures ? `FAILED: ${failures}` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);

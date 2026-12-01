// «Поддержать игру»: a sticker takes room on the wall by what is drawn, not by its square. A small
// dot drawn in the middle may sit in the see-through corner of a demo star, and is still kept off
// the star itself.
//   npx vite --mode pages --port 5213 --host 127.0.0.1
//   BASE=http://127.0.0.1:5213/ node e2e/support-shape.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5213/';
const OUT = 'e2e/out/support-shape';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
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
const errors = [];
try {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 1366, height: 860 });
  await page.goto(`${BASE}?support`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForSelector('.sup-receipt', { timeout: 120000 });
  await sleep(2500);
  await page.click('.sup-next');
  await sleep(1000);
  await page.click('.sup-doodle');
  await page.waitForSelector('.sup-draw canvas.drawing-pad', { timeout: 10000 });
  await sleep(800);
  // A small dot in the middle of the pad: a few short strokes round it.
  const c = await page.$eval('.sup-draw canvas.drawing-pad', (el) => el.getBoundingClientRect().toJSON());
  const cx = c.x + c.width / 2;
  const cy = c.y + c.height / 2;
  for (let k = 0; k < 3; k++) {
    await page.mouse.move(cx - 6 + k * 6, cy - 8);
    await page.mouse.down();
    await page.mouse.move(cx - 6 + k * 6, cy + 8, { steps: 4 });
    await page.mouse.up();
  }
  await page.$$eval('.sup-draw .btn-primary', (b) => b[0].click());
  await sleep(800);
  await page.click('.sup-next'); // на стену
  await sleep(1500);

  // The first demo star (top left of the receipt): its square's top-left corner is see-through.
  const star = await page.$eval('[data-wall-sticker="demo-0"] .sup-sticker-pic', (e) => e.getBoundingClientRect().toJSON());
  const drag = async (toX, toY) => {
    const r = await page.$eval('.sup-placing-drag', (e) => e.getBoundingClientRect().toJSON());
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(toX, toY, { steps: 14 });
    await page.mouse.up();
    await sleep(400);
  };
  const blocked = () => page.$eval('.sup-placing', (e) => e.dataset.blocked === 'true');
  // Into the corner: inside the star's square, off its drawing.
  await drag(star.x + star.width * 0.13, star.y + star.height * 0.15);
  await page.screenshot({ path: `${OUT}/corner.png` });
  check(!(await blocked()), 'a small drawing may sit in the see-through corner of another sticker');
  // Onto the star's middle: never.
  await drag(star.x + star.width / 2, star.y + star.height / 2);
  check(await blocked(), 'onto what is drawn it may not');
  await page.screenshot({ path: `${OUT}/on-star.png` });
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
if (errors.length) {
  failures++;
  log('page errors:', errors.join(' | '));
}
await browser.close();
log(failures ? `FAILED (${failures})` : 'OK');
process.exit(failures ? 1 : 0);

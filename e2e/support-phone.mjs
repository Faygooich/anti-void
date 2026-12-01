// «Поддержать игру» on a phone (the Pages edition's demo wall): the receipt across the screen, a row of
// stickers above it and the rest below; a sticker drawn and placed there, never on the receipt; paid, it
// stays; the same wall on a computer has every sticker beside the receipt.
//   npx vite --mode pages --port 5213 --host 127.0.0.1
//   BASE=http://127.0.0.1:5213/ node e2e/support-phone.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5213/';
const OUT = 'e2e/out/support-phone';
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
/** Every sticker against the receipt, in page px (scroll included). */
const layout = (page) =>
  page.evaluate(() => {
    const sc = document.querySelector('.sup').scrollTop;
    const box = (e) => {
      const r = e.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top + sc, b: r.bottom + sc };
    };
    const rc = box(document.querySelector('.sup-receipt'));
    const st = [...document.querySelectorAll('.sup-sticker .sup-sticker-pic')].map((e) => ({ ...box(e), placing: !!e.closest('.sup-placing') }));
    return { rc, st, vw: innerWidth };
  });
// A sticker's picture is a turned square: its middle half never lies on the receipt.
const onReceipt = (s, rc) => {
  const cx = (s.l + s.r) / 2, cy = (s.t + s.b) / 2, q = (s.r - s.l) / 4;
  return cx + q > rc.l && cx - q < rc.r && cy + q > rc.t && cy - q < rc.b;
};

try {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  // No isMobile: switching it later reloads the page, and the demo wall lives only until a reload.
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(`${BASE}?support`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForSelector('.sup-receipt', { timeout: 120000 });
  await sleep(2500);
  let L = await layout(page);
  check(L.rc.l >= 0 && L.rc.r <= L.vw, `the receipt fits the phone (${Math.round(L.rc.l)}..${Math.round(L.rc.r)} of ${L.vw})`);
  const above = L.st.filter((s) => s.b <= L.rc.t + 4);
  const below = L.st.filter((s) => s.t >= L.rc.b - 30);
  // By what is drawn more fit in the row than whole squares did: still one row.
  check(above.length >= 3 && above.length <= 6 && Math.max(...above.map((s) => s.t)) - Math.min(...above.map((s) => s.t)) < 60, `one row of stickers above the receipt (${above.length})`);
  check(above.length + below.length === L.st.length, `the rest below it, none beside (${below.length} below of ${L.st.length})`);
  check(L.st.every((s) => s.l >= -4 && s.r <= L.vw + 4), 'every sticker inside the screen');
  check(L.st.every((s) => s.r - s.l < 130), `stickers about 90 px (${Math.round(L.st[0].r - L.st[0].l)} px)`);
  await page.screenshot({ path: `${OUT}/phone-top.png` });

  // Draw a sticker.
  await page.click('.sup-next');
  await sleep(1000);
  await page.click('.sup-doodle');
  await page.waitForSelector('.sup-draw canvas.drawing-pad', { timeout: 10000 });
  await sleep(800);
  const c = await page.$eval('.sup-draw canvas.drawing-pad', (el) => el.getBoundingClientRect().toJSON());
  check(c.x >= 0 && c.x + c.width <= 390, `the drawing pad fits the phone (${Math.round(c.width)} px)`);
  await page.mouse.move(c.x + c.width * 0.2, c.y + c.height * 0.5);
  await page.mouse.down();
  for (let k = 1; k <= 14; k++) await page.mouse.move(c.x + c.width * (0.2 + k * 0.045), c.y + c.height * (0.5 + Math.sin(k / 2) * 0.25));
  await page.mouse.up();
  await page.$$eval('.sup-draw .btn-primary', (b) => b[0].click());
  await sleep(800);
  await page.click('.sup-next'); // на стену
  await sleep(1200);
  L = await layout(page);
  const mine = L.st.find((s) => s.placing);
  check(!!mine && !onReceipt(mine, L.rc), 'step 3: the sticker turns up on a free spot, off the receipt');
  check(await page.$eval('.sup-placing', (e) => !e.dataset.blocked), 'and may stay there');
  await page.screenshot({ path: `${OUT}/phone-placing.png` });

  // Dragged onto the receipt it may not stay; then down under the receipt.
  const grab = async (toX, toY) => {
    await page.$eval('.sup-placing', (e) => e.scrollIntoView({ block: 'center' }));
    await sleep(300);
    if (typeof toY === 'function') toY = await toY();
    toY = innerHeightGuard(toY);
    const r = await page.$eval('.sup-placing-drag', (e) => e.getBoundingClientRect().toJSON());
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    const steps = 12;
    for (let k = 1; k <= steps; k++) await page.mouse.move(r.x + r.width / 2 + ((toX - r.x - r.width / 2) * k) / steps, r.y + r.height / 2 + ((toY - r.y - r.height / 2) * k) / steps);
    await page.mouse.up();
    await sleep(300);
  };
  // Onto the receipt: up from the sticker, onto its last lines.
  await grab(195, () => page.$eval('.sup-receipt', (e) => Math.max(60, e.getBoundingClientRect().bottom - 120)));
  check(await page.$eval('.sup-placing', (e) => e.dataset.blocked === 'true'), 'on the receipt it goes pale');
  await page.screenshot({ path: `${OUT}/phone-blocked.png` });
  // To the free wall under the receipt.
  await page.$eval('.sup', (e) => e.scrollTo(0, e.scrollHeight));
  await sleep(400);
  const bottomFree = await page.evaluate(() => {
    const rc = document.querySelector('.sup-receipt').getBoundingClientRect();
    return { x: 300, y: Math.min(innerHeight - 70, rc.bottom + 190) };
  });
  // The sticker is off screen now: scroll back to it, start the drag there and let the page scroll down.
  await page.$eval('.sup-placing', (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await grab(bottomFree.x, innerHeightGuard(bottomFree.y));
  await page.$eval('.sup', (e) => e.scrollTo(0, e.scrollHeight));
  await sleep(300);
  L = await layout(page);
  const moved = L.st.find((s) => s.placing);
  log('placed', JSON.stringify(moved), 'receipt bottom', Math.round(L.rc.b));
  const okHere = await page.$eval('.sup-placing', (e) => !e.dataset.blocked);
  if (!okHere) {
    // Not quite free: drag it a little further down where the wall is surely empty.
    const r = await page.$eval('.sup-placing-drag', (e) => e.getBoundingClientRect().toJSON());
    await grab(r.x + r.width / 2, Math.min(840, r.y + r.height / 2 + 120));
  }
  L = await layout(page);
  const fin = L.st.find((s) => s.placing);
  check(!!fin && fin.t > L.rc.b && (await page.$eval('.sup-placing', (e) => !e.dataset.blocked)), 'under the receipt it may stay');
  await page.screenshot({ path: `${OUT}/phone-below.png` });

  // Pay (the demo).
  const before = L.st.filter((s) => !s.placing).length;
  await page.click('.sup-next'); // оплата
  await sleep(600);
  await page.click('.sup-next'); // оплатить
  await page.waitForSelector('.sup-thanks', { timeout: 20000 });
  await sleep(1500);
  L = await layout(page);
  check(L.st.length === before + 1 && !L.st.some((s) => s.placing), `paid: it is on the wall (${before} -> ${L.st.length})`);
  const after = L.st.filter((s) => s.t > L.rc.b - 30 || s.b < L.rc.t + 4).length;
  check(after === L.st.length, 'still none beside the receipt');
  await page.$eval('.sup', (e) => e.scrollTo(0, e.scrollHeight));
  await sleep(400);
  await page.screenshot({ path: `${OUT}/phone-paid.png` });

  // The same wall on a computer: everything beside the receipt (the new one found its spot there by itself).
  await page.setViewport({ width: 1366, height: 860 });
  await sleep(1500);
  L = await layout(page);
  check(L.st.length === before + 1 && L.st.every((s) => !onReceipt(s, L.rc)), `on a computer the same ${L.st.length} stickers, none on the receipt`);
  check(L.st.every((s) => s.r < L.rc.l || s.l > L.rc.r || s.t > L.rc.b), 'beside it or below it');
  await page.$eval('.sup', (e) => e.scrollTo(0, 0));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/desktop-after.png` });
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

function innerHeightGuard(y) {
  return Math.max(60, Math.min(800, y));
}

// «Поддержка» (the receipt menu), step 1: opens from «Поддержать игру», prints the receipt, sticks the wall's
// stickers, the amount slider and the three ticks work, the caption follows them, Esc closes it.
// Films the opening (slowed 4x, times scaled back) for a GIF: python e2e/frames2gif.py e2e/out/support-menu 0.6
// Uses the Pages edition: npx vite --mode pages --port 5213 --host 127.0.0.1
//   BASE=http://127.0.0.1:5213/ node e2e/support-menu.mjs          HEADED=1 to watch
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5213/';
const OUT = 'e2e/out/support-menu';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const fail = (msg) => {
  console.error('FAIL', msg);
  failed = true;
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
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));

/** From now on every animation and transition the page starts plays `slow` times slower. */
const slowDown = (slow) =>
  page.evaluate((s) => {
    const tick = () => {
      for (const a of document.getAnimations()) if (a.playbackRate !== 1 / s) a.playbackRate = 1 / s;
      window.__slow = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(window.__slow);
    if (s !== 1) tick();
  }, slow);

async function film(name, ms, slow = 12) {
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < ms * slow) {
    times.push(Math.round((Date.now() - t0) / slow));
    await page.screenshot({ path: `${dir}/${String(i++).padStart(4, '0')}.png` });
  }
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log(name, i, 'frames');
}

await page.setViewport({ width: 1366, height: 820 });
await page.goto(BASE, { waitUntil: 'load', timeout: 240000 });
await page.waitForSelector('.support-pop > button', { timeout: 60000 });
await sleep(2500);
await slowDown(12);
await page.click('.support-pop > button');
await page.waitForSelector('.support-site', { timeout: 5000 });
await page.click('.support-site');
await film('open', 1700);
await slowDown(1);
await sleep(800);
await page.screenshot({ path: `${OUT}/receipt.png` });

const state = () =>
  page.evaluate(() => ({
    price: document.querySelector('.sup-price')?.textContent,
    caption: document.querySelector('.sup-caption')?.textContent,
    stickers: document.querySelectorAll('.sup-sticker').length,
    next: document.querySelector('.sup-next')?.textContent,
    links: [...document.querySelectorAll('.sup-links .link-btn')].map((b) => b.textContent),
    receipt: document.querySelector('.sup-receipt')?.getBoundingClientRect().toJSON(),
  }));
let s = await state();
log(JSON.stringify(s));
// The price reads «300 Р»: the ₽ is Buccaneer's «Р» with a drawn bar.
if (!s.price?.startsWith('300 ')) fail(`price ${s.price}`);
if (s.stickers < 6) fail(`${s.stickers} stickers on the wall`);
if (s.links.length !== 4) fail(`links ${s.links}`);

// The amount: the slider to the far right is 2000.
await page.focus('.sup-price-row input[type=range]');
for (let k = 0; k < 40; k++) await page.keyboard.press('ArrowRight');
await sleep(300);
s = await state();
if (!s.price?.startsWith('2000 ')) fail(`after the slider: ${s.price}`);

// The ticks change the caption under the sticker.
const labels = await page.$$('.sup-check');
await labels[0].click();
await sleep(150);
s = await state();
if (s.caption?.includes('@')) fail(`anonymous still shows a nick: ${s.caption}`);
await slowDown(12);
await labels[1].click();
await film('ticks', 450);
await slowDown(1);
await sleep(300);
s = await state();
log('anon + no price:', s.caption);
await page.screenshot({ path: `${OUT}/ticked.png` });
await labels[2].click();
await sleep(300);
s = await state();
log('no sticker:', s.caption, s.next);
await page.screenshot({ path: `${OUT}/no-sticker.png` });

// A wall sticker pressed: its card says who paid and how much, and stays until a press elsewhere.
await labels[2].click();
await sleep(200);
await page.click('[data-wall-sticker="demo-0"] .sup-sticker-btn');
await sleep(300);
const card = await page.evaluate(() => document.querySelector('[data-wall-sticker="demo-0"] .sup-sticker-card')?.textContent);
log('card:', card);
if (!card?.includes('vika') || !card.includes('500')) fail(`sticker card: ${card}`);
await page.screenshot({ path: `${OUT}/card.png` });
await page.mouse.click(5, 400);
await page.mouse.move(5, 400);
await sleep(300);
if (await page.$('[data-wall-sticker="demo-0"] .sup-sticker-card')) fail('card stays after a press elsewhere');

// Step 2: «Дальше: стикер» → the empty sticker draws itself → its window → a stroke → «Готово» → the sticker in the receipt.
await page.evaluate(() => document.querySelector('.sup').scrollTo(0, 300));
await slowDown(6);
await page.click('.sup-next');
await film('doodle', 1100, 6);
await slowDown(1);
if (!(await page.$('.sup-doodle'))) fail('no empty sticker button');
if (!(await page.$eval('.sup-next', (b) => b.disabled))) fail('«на стену» open before drawing');
await page.screenshot({ path: `${OUT}/step2.png` });
await page.click('.sup-doodle');
await page.waitForSelector('.sup-draw canvas', { timeout: 10000 });
await sleep(800);
const c = await page.$eval('.sup-draw canvas.drawing-pad', (el) => ({ ...el.getBoundingClientRect().toJSON(), w: el.width }));
log('canvas', c.width, 'css px ->', c.w, 'px');
if (c.w < 1000) fail(`sticker canvas only ${c.w} px wide`);
await page.mouse.move(c.x + c.width * 0.25, c.y + c.height * 0.3);
await page.mouse.down();
for (let k = 1; k <= 12; k++) await page.mouse.move(c.x + c.width * (0.25 + k * 0.04), c.y + c.height * (0.3 + Math.sin(k / 2) * 0.2));
await page.mouse.up();
await sleep(300);
await page.screenshot({ path: `${OUT}/draw.png` });
await page.$$eval('.sup-draw .btn-primary', (b) => b[0].click());
await sleep(800);
if (!(await page.$('.sup-mine img'))) fail('the drawn sticker is not in the receipt');
if (await page.$eval('.sup-next', (b) => b.disabled)) fail('«на стену» still closed after drawing');
await page.screenshot({ path: `${OUT}/step2-drawn.png` });

// Step 3: «Дальше: на стену» puts the sticker on a free spot; on the receipt it is blocked, back on the wall it is fine;
// its corner turns and resizes it; dragged down, the wall grows.
await page.click('.sup-next');
await page.waitForSelector('.sup-placing', { timeout: 5000 });
await sleep(900);
const placing = () =>
  page.evaluate(() => {
    const el = document.querySelector('.sup-placing');
    const pic = el.querySelector('.sup-sticker-pic').getBoundingClientRect();
    const turn = el.querySelector('.sup-turn')?.getBoundingClientRect();
    return {
      blocked: el.hasAttribute('data-blocked'),
      cx: pic.x + pic.width / 2,
      cy: pic.y + pic.height / 2,
      w: pic.width,
      turn: turn && { x: turn.x + turn.width / 2, y: turn.y + turn.height / 2 },
      next: document.querySelector('.sup-next')?.disabled,
      hint: document.querySelector('.sup-place-hint')?.textContent,
      wallH: document.querySelector('.sup-wall').offsetHeight,
      rot: el.style.getPropertyValue('--rot'),
    };
  });
let p = await placing();
const first = { x: p.cx, y: p.cy };
log('placed at', JSON.stringify(p));
if (p.blocked || p.next) fail('the first spot is not free');
await page.screenshot({ path: `${OUT}/step3.png` });
const dragTo = async (from, to, steps = 14) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let k = 1; k <= steps; k++) await page.mouse.move(from.x + ((to.x - from.x) * k) / steps, from.y + ((to.y - from.y) * k) / steps);
};
const receiptBox = await page.evaluate(() => document.querySelector('.sup-receipt').getBoundingClientRect().toJSON());
await dragTo({ x: p.cx, y: p.cy }, { x: receiptBox.x + receiptBox.width / 2, y: p.cy });
p = await placing();
log('over the receipt:', p.blocked, p.hint);
if (!p.blocked || !p.next) fail('a sticker on the receipt is not blocked');
await page.screenshot({ path: `${OUT}/step3-blocked.png` });
await page.mouse.up();
await sleep(200);
// Back to the wall, filmed.
await slowDown(1);
const start = { x: p.cx, y: p.cy };
await page.mouse.move(start.x, start.y);
await page.mouse.down();
const dir = `${OUT}/frames/place`;
mkdirSync(dir, { recursive: true });
const times = [];
const t0 = Date.now();
for (let k = 0; k <= 16; k++) {
  await page.mouse.move(start.x + (first.x - start.x) * (k / 16), start.y + (first.y - start.y) * (k / 16) + 60 * Math.sin((k / 16) * Math.PI));
  times.push(Date.now() - t0);
  await page.screenshot({ path: `${dir}/${String(k).padStart(4, '0')}.png` });
}
writeFileSync(`${dir}/times.json`, JSON.stringify(times.map((t, i) => i * 90)));
await page.mouse.up();
p = await placing();
log('back on the wall:', p.blocked, p.hint);
if (p.blocked || p.next) fail('a sticker back on the wall is still blocked');
// The corner: turn and grow.
if (!p.turn) fail('no corner handle');
else {
  const w0 = p.w;
  await dragTo(p.turn, { x: p.turn.x + 40, y: p.turn.y + 10 }, 8);
  await page.mouse.up();
  p = await placing();
  log('turned', p.rot, 'size', w0, '->', p.w);
  if (p.w <= w0) fail('the corner did not grow it');
}
// Down the wall: it grows.
const h0 = p.wallH;
await page.evaluate(() => document.querySelector('.sup-placing').scrollIntoView({ block: 'center' }));
await sleep(400);
p = await placing();
// Down to the bottom edge of the screen and held there a moment: the page scrolls on, the wall grows.
await dragTo({ x: p.cx, y: p.cy }, { x: p.cx, y: 800 }, 10);
for (let k = 0; k < 40; k++) await page.mouse.move(p.cx + (k % 2), 800);
await page.mouse.up();
await sleep(200);
p = await placing();
log('wall', h0, '->', p.wallH);
await page.screenshot({ path: `${OUT}/step3-placed.png` });
if (p.blocked) {
  // Dragged onto another sticker on the way down: back to the first free spot.
  await page.evaluate(() => document.querySelector('.sup').scrollTo(0, 0));
  await sleep(300);
  p = await placing();
  await dragTo({ x: p.cx, y: p.cy }, first, 12);
  await page.mouse.up();
  await sleep(200);
}
await page.click('.sup-next');
await sleep(300);
if (await page.$('.sup-turn')) fail('the sticker still moves after «Дальше: оплата»');

// Step 4 (demo): «Оплатить» → «Оплата...» → the sticker stuck on the wall, «Спасибо!».
const before = await page.$$eval('.sup-sticker:not(.sup-placing)', (l) => l.length);
const payText = await page.$eval('.sup-next', (b) => b.textContent);
log('pay button:', payText);
if (!payText.startsWith('Оплатить')) fail(`pay button says ${payText}`);
await page.evaluate(() => document.querySelector('.sup-total').scrollIntoView({ block: 'center' }));
await sleep(300);
await page.click('.sup-next');
await sleep(150);
log('while paying:', await page.$eval('.sup-next', (b) => b.textContent));
await slowDown(6);
await sleep(700 * 6 > 3000 ? 600 : 600);
await film('paid', 900, 6);
await slowDown(1);
await sleep(600);
const after = await page.$$eval('.sup-sticker:not(.sup-placing)', (l) => l.length);
log('stickers', before, '->', after);
if (after !== before + 1) fail('the paid sticker did not go on the wall');
if (!(await page.$('.sup-thanks'))) fail('no «Спасибо!»');
if (await page.$('.sup-placing')) fail('the placing sticker is still there');
await page.screenshot({ path: `${OUT}/paid.png` });
await page.click('.sup-thanks .sup-next');
await sleep(600);
if (await page.$('.sup')) fail('«Готово» did not close it');
await page.click('.support-pop > button');
await page.waitForSelector('.support-site', { timeout: 5000 });
await page.click('.support-site');
await sleep(1800);
const again = await page.evaluate(() => ({ thanks: !!document.querySelector('.sup-thanks'), next: document.querySelector('.sup-next')?.textContent, n: document.querySelectorAll('.sup-sticker').length }));
log('opened again:', JSON.stringify(again));
if (again.thanks || again.n !== after) fail('opened again: not a clean receipt with the sticker kept');
await page.keyboard.press('Escape');
await sleep(600);
await page.click('.support-pop > button');
await page.waitForSelector('.support-site', { timeout: 5000 });
await page.click('.support-site');
await sleep(1500);

// The bottom of the receipt: the torn edge and the links.
await page.evaluate(() => document.querySelector('.sup').scrollTo(0, 400));
await sleep(300);
await page.screenshot({ path: `${OUT}/receipt-bottom.png` });

await page.keyboard.press('Escape');
await sleep(600);
if (await page.$('.sup')) fail('Esc did not close it');
await page.click('.support-pop > button');
await page.waitForSelector('.support-site', { timeout: 5000 });
await page.click('.support-site');
await sleep(1500);
await page.click('.sup-back button');
await sleep(600);
if (await page.$('.sup')) fail('«Назад» did not close it');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
log(failed ? 'FAILED' : 'OK');
process.exit(failed ? 1 : 0);

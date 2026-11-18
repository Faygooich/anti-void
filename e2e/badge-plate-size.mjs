// Badges of different sizes on the profile plate: two usual pins come close by their own size even
// when a big one (plateSize 2) hangs too; the plate is stretched by its bottom edge while editing,
// its pins keep their place in pixels, and the height stays after saving. Needs a server with a
// fresh DATA_DIR (@faygooich is admin there), serving the built client:
//   npm run build ; PORT=8139 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8139/ node e2e/badge-plate-size.mjs        HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8139/';
const OUT = 'e2e/out/badge-plate-size';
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
});
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const waitScreen = (n, timeout = 60000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);
const clickText = (txt) => page.evaluate((x) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === x)?.click(), txt);
const centre = async (id) => {
  const b = await (await page.$(`.bplate-slot[data-badge-pin="${id}"]`)).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const plateBox = async () => (await page.$('.bplate')).boundingBox();
const dismissAwards = async () => {
  for (let i = 0; i < 10 && (await page.$('.baward')); i++) {
    await page.click('.baward').catch(() => {});
    await sleep(2500);
  }
};

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitScreen('auth', 120000);
  let r = await page.evaluate(() => window.__antiVoid.authenticate('register', 'faygooich', 'secret-pass'));
  if (r?.error === 'auth_usernameTaken') r = await page.evaluate(() => window.__antiVoid.authenticate('login', 'faygooich', 'secret-pass'));
  if (r) throw new Error(`sign in: ${JSON.stringify(r)}`);
  await waitScreen('home');

  // Three badges: one big (2x), two usual; all given to @faygooich.
  const { token } = await (await fetch(`${BASE}api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'faygooich', password: 'secret-pass' }) })).json();
  const api = (path, method, body) => fetch(`${BASE}api/${path}`, { method, headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  for (const [id, plateSize] of [['bigone', 2], ['smalla', 1], ['smallb', 1]]) {
    const put = await api(`admin/badges/${id}`, 'PUT', { data: { name: { ru: id, en: id }, plateSize } });
    if (!put.ok) throw new Error(`badge ${id}: ${put.status} ${await put.text()}`);
    await api(`admin/badges/${id}/grant`, 'POST', { username: 'faygooich', on: true });
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitScreen('home', 120000);
  await sleep(3000);
  await dismissAwards();
  await page.evaluate(() => window.__antiVoid.closeProfile?.());
  await sleep(500);
  await page.evaluate(() => window.__antiVoid.openProfile('faygooich'));
  await page.waitForSelector('.bplate-slot[data-badge-pin="smallb"]', { timeout: 15000 });
  await sleep(800);
  await clickText('Редактировать');
  await sleep(1000);
  await page.evaluate(() => document.querySelector('.bplate').scrollIntoView({ block: 'center' }));
  await sleep(400);
  await page.screenshot({ path: `${OUT}/1-before.png` });

  // 1. smalla dragged right onto smallb stops beside it, about one usual pin (52) + gap away, not a big pin's distance.
  const a = await centre('smalla');
  const b = await centre('smallb');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x + 2, b.y + 1, { steps: 14 });
  await page.mouse.up();
  await sleep(500);
  const a2 = await centre('smalla');
  const b2 = await centre('smallb');
  const d = Math.hypot(a2.x - b2.x, a2.y - b2.y);
  log('    small-small distance', d.toFixed(1));
  check(d >= 56 && d < 66, `two usual pins sit close (${d.toFixed(0)} px apart, was ~110 with a big pin hanging)`);
  const big = await centre('bigone');
  const db = Math.min(Math.hypot(big.x - a2.x, big.y - a2.y), Math.hypot(big.x - b2.x, big.y - b2.y));
  check(db >= 52 + 26 + 5, `the big pin still keeps its own room (${db.toFixed(0)} px)`);
  await page.screenshot({ path: `${OUT}/2-close.png` });

  // 2. The plate stretched down by its bottom edge: taller, the pins keep their pixels.
  const p0 = await plateBox();
  const keep = await centre('smallb');
  const grip = await (await page.$('.bplate-stretch')).boundingBox();
  check(!!grip, 'the stretch handle shows while editing');
  const zoom = { x: grip.x + grip.width / 2 - 150, y: grip.y - 70, width: 300, height: 110 };
  await page.screenshot({ path: `${OUT}/grip.png`, clip: zoom });
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await sleep(300);
  await page.screenshot({ path: `${OUT}/grip-hover.png`, clip: zoom });
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 140, { steps: 12 });
  await page.screenshot({ path: `${OUT}/3-stretching.png` });
  await page.mouse.up();
  await sleep(500);
  const p1 = await plateBox();
  const kept = await centre('smallb');
  check(Math.abs(p1.height - p0.height - 140) < 4, `the plate is 140 px taller (${p0.height.toFixed(0)} → ${p1.height.toFixed(0)})`);
  check(Math.abs(kept.y - p1.y - (keep.y - p0.y)) < 3, 'a pin stays where it was in pixels');
  await page.screenshot({ path: `${OUT}/4-taller.png` });

  // 3. Lower than the big pin allows: held at its minimum.
  const g2 = await (await page.$('.bplate-stretch')).boundingBox();
  await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2);
  await page.mouse.down();
  await page.mouse.move(g2.x + g2.width / 2, g2.y - 600, { steps: 10 });
  await page.mouse.up();
  await sleep(500);
  const p2 = await plateBox();
  check(p2.height >= 104 + 16 - 1 && p2.height < 130, `no lower than the big pin needs (${p2.height.toFixed(0)} px)`);
  const all = await page.$$eval('.bplate-slot', (els) => els.map((e) => e.getBoundingClientRect()).map((q) => q.y + q.height / 2));
  check(all.every((y) => y > p2.y && y < p2.y + p2.height), 'every pin is still inside the plate');
  await page.screenshot({ path: `${OUT}/5-lowest.png` });

  // 4. Taller again, saved, opened again: the height and the close pair are kept.
  const g3 = await (await page.$('.bplate-stretch')).boundingBox();
  await page.mouse.move(g3.x + g3.width / 2, g3.y + g3.height / 2);
  await page.mouse.down();
  await page.mouse.move(g3.x + g3.width / 2, g3.y + g3.height / 2 + 160, { steps: 10 });
  await page.mouse.up();
  await sleep(400);
  const want = (await plateBox()).height;
  await clickText('Сохранить');
  await sleep(1500);
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(600);
  await page.evaluate(() => window.__antiVoid.openProfile('faygooich'));
  await page.waitForSelector('.bplate-slot[data-badge-pin="smallb"]', { timeout: 10000 });
  await sleep(800);
  const p3 = await plateBox();
  check(Math.abs(p3.height - want) < 2, `the height stays after saving (${p3.height.toFixed(0)} px)`);
  check(!(await page.$('.bplate-stretch')), 'no stretch handle outside editing');
  // Squeezed to the lowest and back, the pins were pushed apart where they met: none lies on another (by their own sizes).
  const discs = await page.$$eval('.bplate-slot .bpin', (els) => els.map((e) => [e.getBoundingClientRect(), e.offsetWidth / 2]).map(([q, r]) => [q.x + q.width / 2, q.y + q.height / 2, r]));
  check(discs.every((p, i) => discs.every((q, j) => i === j || Math.hypot(p[0] - q[0], p[1] - q[1]) >= p[2] + q[2] + 4)), 'no pin lies on another');
  await page.evaluate(() => document.querySelector('.bplate').scrollIntoView({ block: 'center' }));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/6-saved.png` });
} catch (e) {
  failures++;
  log('FAILED', e.message);
  await page.screenshot({ path: `${OUT}/failed.png` }).catch(() => {});
} finally {
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  log(failures ? `${failures} FAILED` : 'ALL OK');
  process.exit(failures ? 1 : 0);
}

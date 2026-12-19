// The new Матия editor (characters update, step 4): the list of layers, the stage with zoom and the
// four motions, the card of a part and of the whole Матия. Shots of each state.
// Needs the local server and the dev server pointed at it:
//   PORT=8093 DATA_DIR=<dir> npm run server
//   DEV_API=http://127.0.0.1:8093 npx vite --port 5233 --host 127.0.0.1
//   BASE=http://127.0.0.1:5233/ node e2e/med-editor.mjs          HEADED=1 to watch
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5233/';
const OUT = process.env.OUT ?? 'e2e/out/med-editor';
const USER = 'mededitor';
const PASS = 'secret-pass';
const W = Number(process.env.W ?? 1440);
const H = Number(process.env.H ?? 900);
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1' ? false : false,
  protocol: 'webDriverBiDi',
  protocolTimeout: 400000,
  timeout: 400000,
  args: ['-remote-allow-system-access'],
});
log('browser up, pid', browser.process()?.pid);
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.setViewport({ width: W, height: H });
const app = (fn, ...a) => page.evaluate(fn, ...a);
const waitScreen = (n, timeout = 60000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);
const shot = async (n, wait = 1200) => {
  await sleep(wait);
  await page.screenshot({ path: `${OUT}/${n}.png` });
  log('shot', n);
};
// The one whose whole text is this («Части», not «Частицы»).
const clickExact = (sel, text) => page.evaluate((s, x) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim() === x)?.click(), sel, text);
const clickText = (sel, text) =>
  page.evaluate((s, x) => {
    const el = [...document.querySelectorAll(s)].find((e) => e.textContent.includes(x));
    if (!el) return false;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientY: 0 }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientY: 0 }));
    el.click();
    return true;
  }, sel, text);

await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: USER, password: PASS }) });
await page.goto(`${BASE}?e2e=1`, { timeout: 300000 });
await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 200000 });
if ((await app(() => window.__antiVoid.screen.get().name)) !== 'auth') await app(() => window.__antiVoid.logout());
await sleep(500);
await sleep(1500);
await shot('0-auth', 300);
const err = await app((u, p) => window.__antiVoid.authenticate('login', u, p), USER, PASS);
if (err) throw new Error(JSON.stringify(err));
await waitScreen('home');
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.tut-invite button')].at(-1)?.click());
await app(() => window.__antiVoid.createMatia({ kind: 'home' }));
await waitScreen('editor');
await shot('1-opened', 2500);
await page.evaluate(() => document.querySelector('.med-charbar .info-tip').click());
await shot('1c-limits-help', 900);
await page.keyboard.press('Escape');
await page.mouse.click(700, 500);
await sleep(400);

await clickText('.med-layer', 'Правая рука');
await shot('2-right-arm');

await page.evaluate(() => [...document.querySelectorAll('.med-zoom .btn')].at(-1).click());
await page.evaluate(() => [...document.querySelectorAll('.med-zoom .btn')].at(-1).click());
await shot('3-zoomed-arm', 2500);

await clickText('.med-layer', 'Голова');
await shot('4-zoomed-head', 2500);
await page.evaluate(() => [...document.querySelectorAll('.med-zoom .btn')].at(-2).click());
await page.evaluate(() => [...document.querySelectorAll('.med-zoom .btn')].at(-2).click());

// Drag «Хвост» to the top of the list: over everything.
const rect = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.med-rows .med-layer')];
  const tail = rows.find((r) => r.textContent.includes('Хвост')).getBoundingClientRect();
  const first = rows[0].getBoundingClientRect();
  return { x: tail.left + 60, y: tail.top + tail.height / 2, top: first.top + 4 };
});
await page.mouse.move(rect.x, rect.y);
await page.mouse.down();
for (let i = 1; i <= 12; i++) await page.mouse.move(rect.x, rect.y + ((rect.top - rect.y) * i) / 12);
await shot('5-dragging', 300);
await page.mouse.up();
await shot('6-tail-on-top');

// A part's motion lives in «Анимации» → «Части» now.
await clickText('.med-layer', 'Анимации');
await clickExact('.med-right [role=tab]', 'Части');
await clickText('.med-motion-parts .part-pill', 'Правая рука');
await clickText('.med-drive button', 'Идёт');
await shot('6b-arm-motion', 1500);
// A state's group opens and the stage does it; its own numbers typed in.
const openState = (name) => page.evaluate((n) => [...document.querySelectorAll('.med-tune .section > button')].find((b) => b.textContent.trim().startsWith(n))?.click(), name);
const typeSlider = async (label, value) => {
  await page.evaluate((l) => [...document.querySelectorAll('.med-tune .section[data-open=true] .slider')].find((x) => x.textContent.includes(l))?.querySelector('.slider-value')?.focus(), label);
  await sleep(150);
  await page.keyboard.type(String(value));
  await page.keyboard.press('Enter');
  await sleep(250);
};
await clickText('.med-drive button', 'Стоит');
await openState('Бежит');
await sleep(400);
log('stage after «Бежит» opened:', await page.evaluate(() => document.querySelector('.med-drive [aria-pressed=true]')?.textContent));
await typeSlider('Размах', 200);
await typeSlider('Скорость', 2);
await shot('6e-arm-run-tuned', 1400);
for (let i = 0; i < 6; i++) await page.screenshot({ path: `${OUT}/6e-run-${i}.png`, clip: { x: 520, y: 420, width: 340, height: 360 } }).then(() => sleep(90));
await clickText('.med-motion-parts .part-pill', 'Голова');
await openState('Прыжок');
await sleep(300);
await typeSlider('Наклон', 30);
await typeSlider('Задержка', 0.3);
log('stage after «Прыжок» opened:', await page.evaluate(() => document.querySelector('.med-drive [aria-pressed=true]')?.textContent));
await shot('6f-head-jump', 900);
await clickText('.med-motion-parts .part-pill', 'Правая рука');
await page.evaluate(() => [...document.querySelectorAll('.med-right .toggle')].find((t) => t.textContent.includes('Анимация части'))?.querySelector('input,button,[role=switch]')?.click());
await shot('6c-arm-still', 1500);
await shot('6d-arm-still-2', 700);
await clickText('.med-drive button', 'Стоит');
await clickText('.med-layer', 'Настройки Матии');
await shot('7-whole-proportions');
await clickText('.med-layer', 'Анимации');
await clickText('.med-right .part-pill', 'Темперамент');
await shot('8-whole-character');
await clickText('.med-drive button', 'Прыжок');
await sleep(800);
for (let i = 0; i < 4; i++) await shot(`9-jump-${i}`, 260);
await clickText('.med-drive button', 'Бежит');
await shot('10-run');

// ── own parts («Своя часть») ──
await clickText('.med-drive button', 'Стоит');
await clickText('.med-list-foot .btn', 'Своя часть');
await shot('11-own-added', 900);
await page.evaluate(() => {
  const f = [...document.querySelectorAll('.med-right input')].find((i) => i.placeholder === 'Своя часть' || i.value === 'Своя часть');
  f.focus();
  f.select();
});
await page.keyboard.type('Шарф');
await sleep(400);
await clickText('.med-layer', 'Анимации');
await clickExact('.med-right [role=tab]', 'Части');
await clickText('.med-motion-parts .part-pill', 'Шарф');
await shot('11b-own-motion', 600);
await clickText('.med-follows .part-pill', 'Левая нога');
await clickText('.med-drive button', 'Бежит');
await sleep(1200);
for (let i = 0; i < 6; i++) await shot(`12-own-leg-${i}`, 110);
await clickText('.med-drive button', 'Стоит');
await clickText('.med-layer', 'Шарф');
await shot('12p-own-picture', 900);
await clickText('.med-right .btn', 'Удалить часть');
await shot('13-own-delete-ask', 600);
await clickText('.med-right .btn', 'Да, удалить');
await shot('14-own-deleted', 700);
log('rows after delete:', await page.evaluate(() => document.querySelectorAll('.med-rows .med-layer').length));

// GIF=1: a film of the editor at work (frames for e2e/frames2gif.py).
if (process.env.GIF === '1') {
  const dir = `${OUT}/frames/tour`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const loop = (async () => {
    while (on) {
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
      times.push(Date.now());
    }
  })();
  const btn = (i) => page.evaluate((k) => [...document.querySelectorAll('.med-zoom .btn')].at(k).click(), i);
  await clickText('.med-drive button', 'Стоит');
  await clickText('.med-layer', 'Голова');
  await sleep(900);
  await btn(-1);
  await sleep(500);
  await btn(-1);
  await sleep(1600);
  await clickText('.med-layer', 'Правая рука');
  await sleep(1400);
  await btn(-2);
  await btn(-2);
  await sleep(1200);
  await clickText('.med-layer', 'Анимации');
  await clickExact('.med-right [role=tab]', 'Части');
  await clickText('.med-motion-parts .part-pill', 'Правая рука');
  await clickText('.med-drive button', 'Идёт');
  await sleep(2600);
  const r = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.med-rows .med-layer')];
    const tail = rows.find((x) => x.textContent.includes('Головной убор')).getBoundingClientRect();
    const last = rows.at(-1).getBoundingClientRect();
    return { x: tail.left + 60, y: tail.top + tail.height / 2, to: last.top + last.height / 2 };
  });
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++) {
    await page.mouse.move(r.x, r.y + ((r.to - r.y) * i) / 16);
    await sleep(40);
  }
  await page.mouse.up();
  await sleep(900);
  await clickText('.med-layer', 'Анимации');
  await sleep(700);
  await clickText('.med-right .part-pill', 'Темперамент');
  await sleep(600);
  await clickText('.med-right .profile-card', 'Трагик');
  await clickText('.med-drive button', 'Прыжок');
  await sleep(2600);
  await clickText('.med-drive button', 'Бежит');
  await sleep(2200);
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed tour', times.length, 'frames');
}

log(errors.length ? `page errors: ${errors.join(' | ')}` : 'no page errors');
await browser.close();

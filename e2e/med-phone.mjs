// The Матия editor and «Темпераменты» on a phone (characters update, step 4e, boards F1/F3): standing up
// the stage, the chip strip, the card as a sheet, «Все части»; on its side the PC's columns.
// Needs the local server and the dev server pointed at it:
//   PORT=8093 DATA_DIR=<dir> npm run server
//   DEV_API=http://127.0.0.1:8093 npx vite --port 5233 --host 127.0.0.1
//   BASE=http://127.0.0.1:5233/ node e2e/med-editor.mjs          HEADED=1 to watch
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5233/';
const OUT = process.env.OUT ?? 'e2e/out/med-phone';
const USER = 'medphone';
const PASS = 'secret-pass';
const W = Number(process.env.W ?? 390);
const H = Number(process.env.H ?? 844);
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
await shot('1-editor', 2500);
log('rects:', await app(() => ['.med-top', '.med-center', '.med-charbar', '.med-stage', '.med-stage .stage-canvas', '.med-chips-bar', '.med-right'].map((q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return q + ' ' + (r ? `${Math.round(r.y)}+${Math.round(r.height)}` : '-'); }).join(' | ')));
log('phone layout:', await app(() => !!document.querySelector('.med.med-phone')), 'chips:', await app(() => document.querySelectorAll('.med-chip').length));
await clickText('.med-chip', 'Правая рука');
await shot('2-right-arm', 1500);
await page.evaluate(() => document.querySelector('.med-chips-all').click());
await shot('3-all-parts', 900);
await clickText('.med-all .med-layer', 'Голова');
await shot('4-head-picked', 900);
await page.evaluate(() => document.querySelector('.med-right .med-handle').click());
await shot('5-sheet-up', 900);
await page.evaluate(() => document.querySelector('.med-right .med-handle').click());
await clickText('.med-chip', 'Анимации');
await shot('6-anim', 1200);
await clickExact('.med-right [role=tab]', 'Части');
await page.evaluate(() => [...document.querySelectorAll('.med-tune .section > button')].find((b) => b.textContent.trim().startsWith('Идёт'))?.click());
await shot('7-anim-parts', 1200);
await clickExact('.med-right [role=tab]', 'Темперамент');
await page.evaluate(() => document.querySelector('.med-right .sub-new, .med-right .world-row.sub-new')?.click());
await sleep(2500);
await shot('8-temper-one', 1500);
await page.evaluate(() => document.querySelector('.tp-phone-head .btn')?.click());
await shot('8b-temper-list', 900);
await clickText('.tp .part-pill', 'Дворецкий');
await shot('8c-preset-one', 1200);
await page.evaluate(() => document.querySelector('.tp-right .sk-scroll')?.scrollTo(0, 9999));
await shot('8d-preset-bottom', 700);
await page.evaluate(() => document.querySelector('.tp-phone-head .btn')?.click());
await sleep(500);
log('screen errors so far:', errors.filter((e) => !/font|downloadable/i.test(e)).slice(0, 3));
await page.evaluate(() => document.querySelector('.tp-back')?.click());
await sleep(800);
// On its side: the PC's columns.
await page.setViewport({ width: 844, height: 390 });
await shot('9-landscape', 1500);
log('landscape phone layout:', await app(() => !!document.querySelector('.med.med-phone')));
log('errors:', errors.filter((e) => !/font|downloadable/i.test(e)).slice(0, 5));
await browser.close();

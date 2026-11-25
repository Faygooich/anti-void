// The season's test clock (SeasonDevPanel): it opens with ?season, scrubs, steps, runs fast and
// keeps its time over a reload. Screenshots in e2e/out/ny-clock. Pages edition on a local Vite:
//   npx vite --mode pages --port 5197 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ HEADED=1 node e2e/ny-clock.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-clock';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fail = (m) => {
  console.error('FAIL', m);
  process.exitCode = 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  // Firefox here can take a minute or two to start.
  timeout: 240000,
});
const errors = [];
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const date = () => page.evaluate(() => document.querySelector('.season-dev-date')?.textContent ?? null);
const stage = () => page.evaluate(() => document.querySelector('.season-dev-stage strong')?.textContent ?? null);
const click = (text) => page.evaluate((t) => [...document.querySelectorAll('.season-dev button')].find((b) => b.textContent.trim().startsWith(t))?.click(), text);

await page.goto(`${BASE}?season&seasonAt=2026-12-14T12:00`, { waitUntil: 'domcontentloaded', timeout: 120000 });
for (let i = 0; i < 40 && !(await date()); i++) await sleep(500);
log('opened', await date(), '·', await stage());
if (!(await date())?.startsWith('14 декабря')) fail('not 14.12');
await page.screenshot({ path: `${OUT}/1-open.png` });

await click('+1 день');
await sleep(400);
log('+1 day', await date(), '·', await stage());
if ((await stage()) !== 'Снег везде') fail('15.12 should be «Снег везде»');

// a stage button (17.12)
await page.evaluate(() => [...document.querySelectorAll('.season-dev-stagebtn')].find((b) => b.textContent.includes('17.12'))?.click());
await sleep(400);
log('stage 9', await date(), '·', await stage());

// the event edge, then a day a second over it
await click('30.12 23:59:50');
await sleep(300);
log('edge', await date(), '·', await stage());
await click('час/с');
await sleep(2500);
log('hour/s', await date(), '·', await stage());
if ((await stage()) !== 'Ивент 2027') fail('the event should have begun');
await page.screenshot({ path: `${OUT}/2-event.png` });

// reload: the time carries on, still fast
await page.goto(`${BASE}?season&seasonAt=2026-12-14T12:00`, { waitUntil: 'domcontentloaded', timeout: 120000 });
for (let i = 0; i < 40 && !(await date()); i++) await sleep(500);
log('reloaded', await date(), '·', await stage());
if ((await date())?.startsWith('14 декабря')) fail('the reload went back to the address date');
await click('Стоп');
await click('Свернуть');
await sleep(300);
await page.screenshot({ path: `${OUT}/3-folded.png` });
await page.evaluate(() => document.querySelector('.season-dev-pill')?.click());
await sleep(300);
await click('Сейчас');
await sleep(300);
log('now', await date(), '·', await stage());

console.log(errors.length ? 'ERRORS\n' + errors.slice(0, 10).join('\n') : 'no page errors');
await browser.close();

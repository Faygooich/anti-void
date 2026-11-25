// New Year 2026-27, the season behind the pages: the first snowflake (4.12), snowfall and frost
// (7.12, 13.12, the event) and snow on the title's letters (29.12). Screenshots in e2e/out/ny-home-snow.
// Pages edition on a local Vite:
//   npx vite --mode pages --port 5197 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ HEADED=1 node e2e/ny-home-snow.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-home-snow';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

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

const state = () =>
  page.evaluate(() => ({
    flakesCanvas: !!document.querySelector('.season-snow'),
    frost: document.querySelectorAll('.season-frost').length,
    first: !!document.querySelector('.season-first-flake'),
    titleSnow: !!document.querySelector('.title-snow'),
  }));

for (const [iso, name, wait] of [
  ['2026-12-04T12:00', '04-first-flake', 6500],
  ['2026-12-07T12:00', '07-first-snow', 2500],
  ['2026-12-13T12:00', '13-chain-snow', 2500],
  ['2026-12-24T12:00', '24-dusk', 2500],
  ['2026-12-29T12:00', '29-title-snow', 3000],
  ['2026-12-31T12:00', '31-event', 3000],
].filter(([, name]) => !process.env.ONLY || name.includes(process.env.ONLY))) {
  // a fresh tab state each time: the address date is taken once per tab
  await page.goto(`${BASE}?season&seasonAt=${iso}&n=${name}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(`${BASE}?season&seasonAt=${iso}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  for (let i = 0; i < 80 && !(await page.$('h1.title')); i++) await sleep(500);
  await page.evaluate(() => [...document.querySelectorAll('.season-dev button')].find((b) => b.textContent.trim() === 'Свернуть')?.click());
  // the update card off the screen, so the page shows
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
  await sleep(wait);
  log(name, JSON.stringify(await state()));
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
if (!process.env.ONLY) {
// The menus opened from the home screen keep its dusk (still on 31.12 from the last pass).
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Сабспейс/.test(b.textContent))?.click());
await sleep(2500);
log('worlds bg', await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
await page.screenshot({ path: `${OUT}/31-worlds.png` });
await page.goto(`${BASE}?season`, { waitUntil: 'domcontentloaded', timeout: 120000 });
for (let i = 0; i < 80 && !(await page.$('h1.title')); i++) await sleep(500);
await page.evaluate(() => document.querySelector('.matia-chip')?.click());
await sleep(2500);
log('matias bg', await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
await page.screenshot({ path: `${OUT}/31-matias.png` });
}
console.log(errors.length ? 'ERRORS\n' + errors.slice(0, 10).join('\n') : 'no page errors');
await browser.close();

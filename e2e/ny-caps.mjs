// New Year 2026-27: snow on the plates (season/snowCaps.ts). The home screen and the «Сабспейсы»
// window before 1.12 (none), on 1.12 (only the big plates) and on 10.12 (every plate), on a PC and
// a phone. Screenshots in e2e/out/ny-caps. Pages edition on a local Vite:
//   npx vite --mode pages --port 5197 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ HEADED=1 node e2e/ny-caps.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-caps';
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
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const capped = () => page.evaluate(() => document.querySelectorAll('[data-sk="1"][data-cap]').length);
const jump = async (iso) => {
  await page.evaluate((iso) => {
    const b = [...document.querySelectorAll('.season-dev-stagebtn')].find((x) => x.textContent.includes(iso));
    b?.click();
  }, iso);
  await sleep(900);
};

for (const [w, h, dev] of [
  [1280, 800, 'pc'],
  [390, 844, 'phone'],
]) {
  await page.setViewport({ width: w, height: h });
  // A new address date each pass: the panel takes a date from the address once per tab.
  await page.goto(`${BASE}?season&seasonAt=2026-11-30T12:0${dev === 'pc' ? 0 : 1}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  for (let i = 0; i < 80 && !(await page.$('.season-dev') && (await page.$('h1.title'))); i++) await sleep(500);
  await sleep(800);
  // the panel folded, so it covers nothing
  await page.evaluate(() => [...document.querySelectorAll('.season-dev button')].find((b) => b.textContent.trim() === 'Свернуть')?.click());
  await sleep(600);
  const before = await capped();
  log(dev, '30.11 capped', before);
  if (before) fail('snow before 1.12');
  await page.screenshot({ path: `${OUT}/${dev}-home-3011.png` });
  for (const [iso, name] of [
    ['01.12', '0112'],
    ['10.12', '1012'],
  ]) {
    await page.evaluate(() => document.querySelector('.season-dev-pill')?.click());
    await sleep(300);
    await jump(iso);
    await page.evaluate(() => [...document.querySelectorAll('.season-dev button')].find((b) => b.textContent.trim() === 'Свернуть')?.click());
    await sleep(700);
    log(dev, iso, 'capped', await capped());
    await page.screenshot({ path: `${OUT}/${dev}-home-${name}.png` });
  }
  // the «Сабспейсы» window on 10.12
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Сабспейс/.test(b.textContent))?.click());
  await sleep(2000);
  log(dev, 'worlds capped', await capped());
  await page.screenshot({ path: `${OUT}/${dev}-worlds-1012.png` });
}

console.log(errors.length ? 'ERRORS\n' + errors.slice(0, 10).join('\n') : 'no page errors');
await browser.close();

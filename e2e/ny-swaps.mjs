// New Year 2026-27, the swaps of familiar things: the home screen before the season, on 19.11 (the
// site icon), 1.12 (icons), 4.12 (the title lettering) and on 31.12 (Церетэл in the колпак, via the
// ?guide demo). Screenshots in e2e/out/ny-swaps. Pages edition on a local Vite:
//   npx vite --mode pages --port 5197 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ node e2e/ny-swaps.mjs      (HEADED=1: Firefox's headless is broken here)
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-swaps';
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

const at = async (iso, extra = '') => {
  await page.goto(`${BASE}?season&seasonAt=${iso}${extra}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await sleep(4000);
};
for (const [iso, name] of process.env.ONLY_CERETEEL ? [] : [
  ['2026-11-18T12:00', '0-before'],
  ['2026-11-19T12:00', '1-cap-snow'],
  ['2026-12-01T12:00', '3-icons'],
  ['2026-12-04T12:00', '4-title'],
]) {
  await at(iso);
  const icon = await page.evaluate(() => document.querySelector('link[rel="icon"]')?.getAttribute('href'));
  const title = await page.evaluate(() => {
    const h = document.querySelector('h1.title');
    const r = h?.getBoundingClientRect();
    return h ? { art: h.classList.contains('title-art'), y: Math.round(r.top), h: Math.round(r.height) } : null;
  });
  log(name, 'favicon', icon, 'title', JSON.stringify(title));
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
// Церетэл: the cap on 30.12, the колпак on 31.12 (the guide demo shows him over the screen).
for (const [iso, name] of [
  ['2026-12-30T12:00', 'cereteel-cap'],
  ['2026-12-31T12:00', 'cereteel-kolpak'],
]) {
  await at(iso, '&guide&e2e');
  for (let i = 0; i < 40 && !(await page.evaluate(() => !!window.__guide)); i++) await sleep(500);
  const ok = await page.evaluate(async () => {
    const g = window.__guide;
    if (!g) return 'no guide';
    await g.ctrl.appearOn(document.querySelector('.title'), 0.5);
    return 'appeared';
  });
  log(name, ok);
  await sleep(1500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
}
console.log(errors.length ? 'ERRORS\n' + errors.slice(0, 10).join('\n') : 'no page errors');
await browser.close();

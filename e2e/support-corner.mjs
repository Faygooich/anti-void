// The game's Telegram and the donation page: a signed line right under the home screen's links row, on a PC
// and on a phone alike. Screenshots in e2e/out/support-corner; fails on a page error, a missing link or a
// wrong href.
// Uses the Pages edition: npx vite --mode pages --port 5197 --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ node e2e/support-corner.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/support-corner';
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

const corner = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.support-line .support-link')].map((a) => {
      const r = a.getBoundingClientRect();
      return { href: a.href ?? '', button: a.tagName === 'BUTTON', label: a.getAttribute('aria-label'), text: a.innerText.trim(), x: r.right, y: r.bottom, w: r.width, h: r.height };
    }),
  );

for (const [name, url, viewport] of [
  ['pc', BASE, { width: 1280, height: 800 }],
  ['laptop', BASE, { width: 1366, height: 768 }],
  ['phone', `${BASE}?touch`, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
]) {
  await page.setViewport(viewport);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('.support-line .support-link', { timeout: 30000 });
  await sleep(2500);
  const links = await corner();
  log(name, JSON.stringify(links));
  if (links.length !== 2) fail(`${name}: ${links.length} links`);
  if (!links.some((l) => l.href.startsWith('https://t.me/'))) fail(`${name}: no Telegram link`);
  // «Поддержать игру» opens the support menu now (e2e/support-menu.mjs), not Boosty.
  if (!links.some((l) => l.button)) fail(`${name}: no support button`);
  for (const l of links) if (l.x > viewport.width - 8) fail(`${name}: ${l.label} off the screen`);
  const row = await page.evaluate(() => document.querySelector('.home .row-wrap')?.getBoundingClientRect().bottom ?? 0);
  if (links.some((l) => l.y - l.h < row - 1 || l.y - l.h > row + 12)) fail(`${name}: not right under the links row`);
  if (links.some((l) => !l.text)) fail(`${name}: label missing`);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  // «Поддержать игру» drops a small menu: Boosty, or right here on the site.
  await page.click('.support-pop > button');
  await sleep(500);
  const items = await page.$$eval('.support-pop [role="menuitem"]', (l) => l.map((b) => ({ text: b.textContent.trim(), r: b.getBoundingClientRect().toJSON() })));
  log(name, 'menu', JSON.stringify(items.map((i) => i.text)));
  if (items.map((i) => i.text).join('|') !== 'Boosty|Прямо на сайте') fail(`${name}: menu ${JSON.stringify(items.map((i) => i.text))}`);
  if (items.some((i) => i.r.x < 0 || i.r.x + i.r.width > viewport.width || i.r.y < 0)) fail(`${name}: menu off the screen`);
  await page.screenshot({ path: `${OUT}/${name}-menu.png`, clip: { x: Math.max(0, viewport.width / 2 - 200), y: Math.max(0, links[0].y - 160), width: Math.min(400, viewport.width), height: 190 } });
  await page.keyboard.press('Escape');
  await sleep(400);
  if (name === 'pc') {
    await page.hover('.support-line .support-link:last-child');
    await sleep(500);
    await page.screenshot({ path: `${OUT}/pc-hover.png`, clip: { x: viewport.width / 2 - 200, y: links[0].y - 70, width: 400, height: 100 } });
    await page.mouse.move(10, 10);
    await sleep(400);
    await page.screenshot({ path: `${OUT}/pc-corner.png`, clip: { x: viewport.width / 2 - 200, y: links[0].y - 70, width: 400, height: 100 } });
  }
}

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
log(failed ? 'FAILED' : 'OK');
process.exit(failed ? 1 : 0);

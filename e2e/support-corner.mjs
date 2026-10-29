// The game's Telegram and the donation page in the home screen's bottom-right corner: signed links on a PC,
// icons only on a phone. Screenshots in e2e/out/support-corner; fails on a page error, a missing link or a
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
    [...document.querySelectorAll('.support-corner a')].map((a) => {
      const r = a.getBoundingClientRect();
      return { href: a.href, label: a.getAttribute('aria-label'), text: a.innerText.trim(), x: r.right, y: r.bottom, w: r.width, h: r.height };
    }),
  );

for (const [name, url, viewport] of [
  ['pc', BASE, { width: 1280, height: 800 }],
  ['laptop', BASE, { width: 1366, height: 768 }],
  ['phone', `${BASE}?touch`, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
]) {
  await page.setViewport(viewport);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('.support-corner a', { timeout: 30000 });
  await sleep(2500);
  const links = await corner();
  log(name, JSON.stringify(links));
  if (links.length !== 2) fail(`${name}: ${links.length} links`);
  if (!links.some((l) => l.href.startsWith('https://t.me/'))) fail(`${name}: no Telegram link`);
  if (!links.some((l) => l.href.startsWith('https://boosty.to/'))) fail(`${name}: no donation link`);
  for (const l of links) if (l.x > viewport.width - 8 || l.y > viewport.height - 8) fail(`${name}: ${l.label} off the corner`);
  if (name === 'phone') {
    if (links.some((l) => l.text)) fail('phone: labels shown');
    if (links.some((l) => l.w < 40 || l.h < 40)) fail('phone: tap target under 40 px');
  } else if (links.some((l) => !l.text)) fail(`${name}: label missing`);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  if (name === 'pc') {
    await page.hover('.support-corner a:last-child');
    await sleep(500);
    await page.screenshot({ path: `${OUT}/pc-hover.png`, clip: { x: viewport.width - 260, y: viewport.height - 110, width: 260, height: 110 } });
    await page.mouse.move(10, 10);
    await sleep(400);
    await page.screenshot({ path: `${OUT}/pc-corner.png`, clip: { x: viewport.width - 260, y: viewport.height - 110, width: 260, height: 110 } });
  }
}

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
log(failed ? 'FAILED' : 'OK');
process.exit(failed ? 1 : 0);

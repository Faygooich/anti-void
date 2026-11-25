// The snow on a plate while its outline is held as two images (surfaces.ts setMasks, HOLD_MS after a
// reshape, e.g. the pen ending on a window): the snow must stay as it is, no dark shape of it.
//   BASE=http://127.0.0.1:5197/ node e2e/ny-cap-hold.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-cap-hold';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`${BASE}?e2e=1&seasonAt=2026-12-31T12:00`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
await sleep(2500);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Настройки')?.click());
await sleep(2000);
const box = await page.evaluate(() => {
  const w = [...document.querySelectorAll('[data-cap]')].filter((e) => e.getBoundingClientRect().width > 300).pop();
  w.id = 'capped-probe';
  const r = w.getBoundingClientRect();
  return { x: r.x - 10, y: r.y - 30, width: r.width + 20, height: 70 };
});
await page.screenshot({ path: `${OUT}/1-single.png`, clip: box });
await page.evaluate(() => {
  const w = document.getElementById('capped-probe');
  const ring = w.style.getPropertyValue('--sk-ring-mask');
  w.style.setProperty('--sk-ring-mask', `${ring}, ${ring}`);
});
await sleep(400);
await page.screenshot({ path: `${OUT}/2-held.png`, clip: box });
await browser.close();
console.log('shots in', OUT);

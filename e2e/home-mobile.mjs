// The home screen on a phone (pixel ratio 2): the live Матия's see-through layer must not paint
// the page black. Screenshot in e2e/out/home-mobile.png (OUT=name to rename).
//   BASE=http://localhost:5191/ node e2e/home-mobile.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5191/';
mkdirSync('e2e/out', { recursive: true });
const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForSelector('.home-matia-layer canvas', { timeout: 20000 });
await new Promise((r) => setTimeout(r, 2500));
const info = await page.evaluate(() => ({ dpr: devicePixelRatio, title: !!document.querySelector('.home .title') }));
await page.screenshot({ path: `e2e/out/${process.env.OUT ?? 'home-mobile'}.png` });
await browser.close();
console.log(JSON.stringify(info));

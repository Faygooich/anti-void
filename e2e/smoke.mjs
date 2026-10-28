import puppeteer from 'puppeteer-core';
const BASE = process.env.BASE ?? 'http://localhost:8090/';
const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.goto(BASE, { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 9000));
await page.screenshot({ path: 'e2e/out/home.png' });
console.log('errors:', errors);
await browser.close();

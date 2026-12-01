// Close-ups of the receipt's price, total and small print, to tune the Buccaneer ₽ by eye.
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = process.argv[2];
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: true, protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 1000, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5213/', { waitUntil: 'load', timeout: 240000 });
await page.waitForSelector('.support-pop > button', { timeout: 60000 });
await sleep(2000);
await page.click('.support-pop > button');
await page.waitForSelector('.support-site', { timeout: 5000 });
await page.click('.support-site');
await sleep(2500);
for (const [name, sel] of [['price', '.sup-price'], ['total', '.sup-total'], ['legal', '.sup-legal'], ['head', '.sup-receipt-body']]) {
  const r = await page.evaluate((s) => document.querySelector(s).getBoundingClientRect().toJSON(), sel);
  await page.screenshot({ path: `${OUT}/${name}.png`, clip: { x: r.x - 10, y: r.y - 10, width: r.width + 20, height: Math.min(r.height + 20, name === 'head' ? 140 : 400) } });
}
// The «i» beside «поддержка», opened.
await page.click('.sup-sub .info-tip');
await sleep(600);
const r = await page.evaluate(() => document.querySelector('.sup-receipt').getBoundingClientRect().toJSON());
await page.screenshot({ path: `${OUT}/info.png`, clip: { x: r.x - 60, y: r.y, width: r.width + 120, height: 320 } });
await browser.close();

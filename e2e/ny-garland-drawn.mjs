// The author's drawn garland (decor/garland-pc|phone.png): PC and phone, lit (31.12) and off (20.12).
//   BASE=http://127.0.0.1:8097/ node e2e/ny-garland-drawn.mjs   → screenshots in e2e/out/ny-garland-drawn
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8097/';
const OUT = 'e2e/out/ny-garland-drawn';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: true,
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
for (const [name, vp] of [['pc', { width: 1600, height: 900 }], ['wide', { width: 2400, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  await page.setViewport(vp);
  // the phone's interface follows the touch screen; headless Firefox has none, so it's set by hand
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate((t) => (t ? localStorage.setItem('anti-void.inputMode', 'touch') : localStorage.removeItem('anti-void.inputMode')), name === 'phone');
  for (const [tag, iso] of [['lit', '2026-12-31T20:00'], ['off', '2026-12-20T15:00']]) {
    await page.goto(`${BASE}?seasonAt=${iso}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await sleep(5000);
    await page.evaluate(() => {
      for (const b of document.querySelectorAll('button')) if (/Свернуть/.test(b.textContent)) b.click();
      document.querySelector('.whats-new-x')?.click();
    });
    await sleep(1500);
    const info = await page.evaluate(() => {
      const g = document.querySelector('.ny-garland-home');
      const img = g?.querySelector('.ny-garland-art');
      return g ? { src: img?.getAttribute('src')?.slice(0, 60), w: g.style.width, h: g.style.height, shades: g.querySelectorAll('.ny-off').length } : null;
    });
    console.log(name, tag, JSON.stringify(info));
    await page.screenshot({ path: `${OUT}/${name}-${tag}.png`, clip: { x: 0, y: 0, width: vp.width, height: Math.min(vp.height, 300) } });
  }
}
console.log(errors.length ? `errors: ${errors.join(' | ')}` : 'no page errors');
await browser.close();

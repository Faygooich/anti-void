// Snow caps on a window opening: no dark silhouette of the snow before its white picture shows.
//   BASE=http://127.0.0.1:5197/ node e2e/ny-cap-flash.mjs
// In a subspace on 31.12 opens the game's «Меню» several times, shooting the strip above its top edge
// (only white snow and its pencil line lie there) as fast as it can; counts its dark pixels.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-cap-flash';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`${BASE}?e2e=1&seasonAt=2026-12-31T12:00`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
await sleep(2000);
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Снег', `capflash${Date.now() % 100000}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
await sleep(4000);
const darkOf = (b64) =>
  page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] < 600) n++;
    return n / (d.length / 4);
  }, b64);
let worst = 0;
let shot = 0;
for (let round = 0; round < 5; round++) {
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Меню')?.click());
  const t0 = Date.now();
  let box = null;
  while (Date.now() - t0 < 1500) {
    if (!box)
      box = await page.evaluate(() => {
        const h = [...document.querySelectorAll('button, [role=menuitem]')].find((x) => x.textContent.trim() === 'Настройки сабспейса');
        let w = h?.parentElement;
        while (w && !(w.dataset && w.dataset.sk === '1')) w = w.parentElement;
        if (!w) return null;
        const r = w.getBoundingClientRect();
        return { x: r.x + 30, y: r.y - 9, width: r.width - 60, height: 8 };
      });
    if (!box) continue;
    const b64 = await page.screenshot({ clip: box, encoding: 'base64' });
    const dark = await darkOf(b64);
    worst = Math.max(worst, dark);
    console.log(`round ${round} +${Date.now() - t0} ms dark ${(dark * 100).toFixed(1)}%`);
    if (dark > 0.2 || shot < 3) await page.screenshot({ path: `${OUT}/dark-${shot++}.png`, clip: { x: box.x - 30, y: box.y - 10, width: box.width + 60, height: 80 } });
  }
  await page.screenshot({ path: `${OUT}/settled-${round}.png`, clip: box ? { x: box.x - 30, y: box.y - 10, width: box.width + 60, height: 80 } : undefined });
  await page.keyboard.press('Escape');
  await sleep(1500);
}
console.log(`worst dark share ${(worst * 100).toFixed(1)}%`);
console.log(worst > 0.2 ? 'FLASH SEEN' : 'NO FLASH');
await browser.close();

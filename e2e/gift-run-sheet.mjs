// A running home gift drawn frame by frame into a sheet (its legs at a run), on a local Vite:
//   BASE=http://127.0.0.1:5197/ SPEED=250 node e2e/gift-run-sheet.mjs  → e2e/out/gift-run/sheet-<speed>.png
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const SPEEDS = (process.env.SPEED ?? '250').split(',').map(Number);
const OUT = 'e2e/out/gift-run';
mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: true, protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1300, height: 900 });
await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name, { timeout: 120000 });
for (const speed of SPEEDS) {
  await page.evaluate(async (speed) => {
    const { GiftRig } = await import('/src/game/gift/giftRig.ts');
    const { GiftActor } = await import('/src/game/gift/giftActor.ts');
    const { drawGift, giftArt, giftArtReady } = await import('/src/game/gift/giftDraw.ts');
    const { rng } = await import('/src/ui/season/pencil.ts');
    const art = giftArt('gift1');
    await giftArtReady(art);
    const rig = new GiftRig(rng(1));
    const actor = new GiftActor(rig, rng(2));
    actor.reduced = true;
    const cols = 8, rows = 5, cw = 160, ch = 150;
    document.body.innerHTML = '';
    const c = document.createElement('canvas');
    c.width = cols * cw;
    c.height = rows * ch;
    c.id = 'sheet';
    c.style.cssText = 'position:fixed;left:0;top:0;background:#fff;z-index:99999';
    document.body.appendChild(c);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    let vx = 0;
    // run up to speed, then draw every 2nd frame at 60 fps
    for (let i = 0; i < 120; i++) {
      vx += (speed - vx) * 0.15;
      actor.update(1 / 60, { vx, vy: 0 });
    }
    for (let k = 0; k < cols * rows; k++) {
      for (let j = 0; j < 2; j++) actor.update(1 / 60, { vx: speed, vy: 0 });
      const ox = (k % cols) * cw + cw / 2, oy = Math.floor(k / cols) * ch + ch - 15;
      const p = rig.pose;
      const x0 = p.x, y0 = p.y;
      // draw it at the cell: shift the rig's world so the box stands in the middle
      g.save();
      g.translate(ox - x0, oy - y0);
      drawGift(g, rig, art, x0, y0, 1);
      g.restore();
      g.fillStyle = '#c33';
      g.font = '10px sans-serif';
      g.fillText(String(k), (k % cols) * cw + 4, Math.floor(k / cols) * ch + 12);
    }
  }, speed);
  const el = await page.$('#sheet');
  await el.screenshot({ path: `${OUT}/sheet-${speed}.png` });
}
await browser.close();
console.log('done');

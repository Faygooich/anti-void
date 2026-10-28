// Own particles: a Diva gets a picture in place of its heart in the Matia editor's temperament
// step, and its air kiss then lets that picture out in the room instead of the drawn "♥".
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/own-particles.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = process.env.OUT ?? 'e2e/out/own-particles';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

async function clickText(text, selector = 'button') {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 20000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(300);
}

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1000);

log('== the temperament step');
await clickText('Дальше');
const calm = await page.evaluate(() => document.querySelector('.particle-slot') === null);
check(calm, 'a temperament without particles shows no slots');
await clickText('Дива', '.profile-card');
await sleep(500);
const slots = await page.evaluate(() => [...document.querySelectorAll('.particle-slot')].map((s) => s.innerText.split('\n')[1] ?? s.innerText));
log('   slots:', JSON.stringify(slots));
check(slots.length === 2, 'the Diva offers two slots (heart and sparkle)');

// Drop a picture on the heart slot.
await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#19b35a';
  g.fillRect(0, 0, 96, 64);
  g.fillStyle = '#fff';
  g.font = 'bold 40px sans-serif';
  g.fillText('OK', 18, 46);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], 'heart.png', { type: 'image/png' });
  const slot = document.querySelector('.particle-slot');
  const dt = new DataTransfer();
  dt.items.add(file);
  for (const type of ['dragenter', 'dragover', 'drop']) slot.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
});
await sleep(1500);
const own = await page.evaluate(() => window.__antiVoid.screen.get().character?.particles ?? null);
const shownImg = await page.evaluate(() => !!document.querySelector('.particle-slot .particle-face img'));
log('   particles:', JSON.stringify(own));
await page.evaluate(() => document.querySelector('.particle-slot')?.scrollIntoView({ block: 'center' }));
await sleep(300);
await page.screenshot({ path: `${OUT}/01-slots.png` });
check(!!own?.['♥'] || shownImg, 'the heart slot takes the picture');

log('== in the room');
await clickText('Сохранить');
await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'character', { timeout: 20000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.createSubspace('Частицы', `prt${Math.random().toString(36).slice(2, 7)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(2000);
const saved = await page.evaluate(() => window.__antiVoid.game.character?.particles ?? window.__antiVoid.screen.get().character?.particles ?? null);
check(!!saved?.['♥'], `the saved Matia keeps it (${JSON.stringify(saved)})`);
await page.evaluate(() => window.__antiVoid.game.emote('airKiss'));
let seen = null;
for (let i = 0; i < 40 && !seen; i++) {
  await sleep(100);
  seen = await page.evaluate(() => {
    const fx = window.__antiVoid.game.avatar.fx;
    const it = fx.items.find((x) => x.kind === 'glyph');
    if (!it) return null;
    const img = it.sprite.material.map.image;
    return { canvas: img instanceof HTMLCanvasElement, w: img.width, h: img.height, aspect: it.aspect };
  });
}
await page.screenshot({ path: `${OUT}/02-air-kiss.png` });
log('   particle:', JSON.stringify(seen));
check(seen && !seen.canvas && seen.w === 96 && seen.h === 64, 'the air kiss lets out the own picture, not the drawn heart');
check(seen && Math.abs(seen.aspect.h - 64 / 96) < 1e-3, 'it keeps its proportions');

if (errors.length) log('page errors:', errors.slice(0, 5));
check(errors.length === 0, 'no page errors');
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);

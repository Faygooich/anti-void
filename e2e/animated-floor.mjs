// An animated floor: a sheet of four frames tiled over the floor plays in a loop, and the room
// editor offers the frame controls under the picture.
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/animated-floor.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = process.env.OUT ?? 'e2e/out/animated-floor';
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

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Пол', `floor${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

// Four frames side by side: red 1, green 2, blue 3, yellow 4.
const sheet = await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 4 * 128;
  c.height = 128;
  const g = c.getContext('2d');
  ['#d9534f', '#5cb85c', '#337ab7', '#f0c419'].forEach((col, i) => {
    g.fillStyle = col;
    g.fillRect(i * 128, 0, 128, 128);
    g.fillStyle = '#fff';
    g.font = 'bold 90px sans-serif';
    g.fillText(String(i + 1), i * 128 + 38, 100);
  });
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'sheet.png', { type: 'image/png' }), 'sheet.png', 'image')).id;
});

await page.evaluate((id) => {
  const client = window.__antiVoid.screen.get().session.client;
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, floor: { ...s.floor, texture: id, repeat: 3, frames: 4, fps: 2 } });
}, sheet);
await sleep(2000);

// The floor must cycle through its frames over three seconds (2 fps, four frames).
const seen = [];
for (let i = 0; i < 7; i++) {
  seen.push(await page.evaluate(() => window.__antiVoid.game.roomView.surfaces.get('floor').shownFrame));
  if (i < 3) await page.screenshot({ path: `${OUT}/0${i + 1}-floor.png` });
  await sleep(450);
}
const distinct = new Set(seen);
log('floor frames over time', seen.join(' '), `-> ${distinct.size} distinct`);

// The room editor shows the frame controls under the floor picture.
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(700);
};
await clickText('Меню');
await clickText('Редактор');
await clickText('Комната');
await sleep(800);
const form = await page.evaluate(() => [...document.querySelectorAll('.field > span, .toggle > span, .slider > span')].map((e) => e.textContent.trim()).filter((t) => /кадр/i.test(t)));
log('frame controls', JSON.stringify(form));
await page.screenshot({ path: `${OUT}/04-editor.png` });

log('errors', errors.length ? errors : 'none');
await browser.close();
if (distinct.size < 3 || form.length < 2) process.exit(1);

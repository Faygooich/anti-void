// How the drawing editor looks (26w49a): the option bar is as tall with every tool; screenshots of
// the bar per tool, «Кисти», the colour card, the phone's bar and colour sheet, for the eye.
// OUT=… to keep a set of shots apart (before / after).
// Uses the Pages edition:  npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/drawing-look.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/drawing-look';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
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
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
// The pencil, 12 px, no smoothing (so the stroke goes where the mouse goes), as the editor would remember it.
await page.evaluate(() => localStorage.setItem('anti-void.drawing', JSON.stringify({ tool: 'brush', preset: 'pencil', smoothing: 'off', tools: { brush: { size: 12, opacity: 1 } } })));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.createMatia({ kind: 'home' });
});
await sleep(1200);
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Кисти', `brush${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
const id = await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const o = m.createSpatialObject('Кисти', 0, 0);
  window.__antiVoid.screen.get().session.client.createObject(o);
  await new Promise((r) => setTimeout(r, 600));
  return o.id;
});
for (const text of ['Меню', 'Редактор']) {
  await page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().includes(t)).click(), text);
  await sleep(800);
}
await page.evaluate((id) => window.__antiVoid.game.select(id), id);
await sleep(1000);
await page.evaluate(() => document.querySelector('.object-panel .draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 15000 });
await page.$eval('.draw-dialog .draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full .draw-canvas');
await sleep(600);


const OUT2 = process.env.OUT ?? 'e2e/out/drawing-look';
mkdirSync(OUT2, { recursive: true });
const toolBtn = (id) => page.$eval(`.draw-full .draw-tool[data-tool="${id}"]`, (b) => b.click());
const barH = () => page.$eval('.draw-full .draw-optbar', (b) => Math.round(b.getBoundingClientRect().height));
const shotBar = (name) => page.screenshot({ path: `${OUT2}/${name}.png`, clip: { x: 0, y: 0, width: 1280, height: 110 } });
const heights = {};
for (const id of ['brush', 'pixel', 'eraser', 'line', 'shape', 'fill', 'picker', 'select', 'transform']) {
  await toolBtn(id);
  await sleep(250);
  heights[id] = await barH();
  if (['brush', 'fill', 'picker', 'select', 'transform'].includes(id)) await shotBar(`bar-${id}`);
}
log('option bar heights', heights);
check(new Set(Object.values(heights)).size === 1, 'the option bar is as tall with every tool');
await toolBtn('brush');
await sleep(200);
await page.$eval('.draw-full .draw-preview-btn', (b) => b.click());
await sleep(500);
await page.screenshot({ path: `${OUT2}/presets.png`, clip: { x: 0, y: 0, width: 640, height: 400 } });
await page.mouse.click(640, 790);
await sleep(300);
const any = await page.$('.draw-full .draw-any');
if (any) {
  await any.evaluate((b) => b.click());
  await sleep(500);
  await page.screenshot({ path: `${OUT2}/color.png` });
  await page.mouse.click(640, 790);
  await sleep(300);
}
await page.screenshot({ path: `${OUT2}/pc.png` });
await page.setViewport({ width: 360, height: 740 });
await sleep(900);
await page.screenshot({ path: `${OUT2}/phone.png` });
const colorBtn = await page.$('.draw-bar-color');
if (colorBtn) {
  await colorBtn.evaluate((b) => b.click());
  await sleep(500);
  await page.screenshot({ path: `${OUT2}/phone-color.png` });
}
check(!errors.length, `no page errors (${errors.join(' | ')})`);
await browser.close();
log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);

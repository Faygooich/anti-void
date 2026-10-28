// Close look at single particle kinds. BASE=http://127.0.0.1:5190/ node e2e/particles-probe.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const OUT = 'e2e/out/particles';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Частицы', `prt${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1200);
const kinds = (process.env.KINDS ?? 'bubbles,fireflies').split(',');
for (const kind of kinds) {
  for (const [mood, light] of [['day', { brightness: 1, tint: '#ffffff', vignette: 0, sky: true }], ['night', { brightness: 0.28, tint: '#8ea2ff', vignette: 0.35, sky: true }]]) {
    await page.evaluate(async (kind, light) => {
      const { createAmbience } = await import('/src/model/ambience.ts');
      const client = window.__antiVoid.screen.get().session.client;
      client.setAmbience({ ...createAmbience(), light, particles: { kind, density: 0.7, color: null, speed: 1, wind: 0, texture: null, size: 1 } });
      await new Promise((r) => setTimeout(r, 2200));
    }, kind, light);
    await page.screenshot({ path: `${OUT}/${kind}-${mood}.png` });
    await page.screenshot({ path: `${OUT}/${kind}-${mood}-zoom.png`, clip: { x: 440, y: 250, width: 400, height: 300 } });
  }
}
// An uploaded picture: a little orange leaf, drifting down like ash.
await page.evaluate(async () => {
  const store = window.__antiVoid.persistence.assets;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#e0762b';
  g.beginPath();
  g.ellipse(32, 32, 26, 13, Math.PI / 5, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#8a3d12';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(12, 46);
  g.lineTo(52, 18);
  g.stroke();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const id = (await store.importFile(new File([blob], 'leaf.png', { type: 'image/png' }), 'leaf.png', 'image')).id;
  const { createAmbience } = await import('/src/model/ambience.ts');
  const client = window.__antiVoid.screen.get().session.client;
  client.setAmbience({ ...createAmbience(), particles: { kind: 'ash', density: 0.6, color: null, speed: 1, wind: 0.3, texture: id, size: 3 } });
  await new Promise((r) => setTimeout(r, 2500));
});
await page.screenshot({ path: `${OUT}/texture-leaves.png` });
await page.screenshot({ path: `${OUT}/texture-leaves-zoom.png`, clip: { x: 440, y: 250, width: 400, height: 300 } });
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Редактор')?.click());
await sleep(1200);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Комната')?.click());
await sleep(600);
await page.evaluate(() => [...document.querySelectorAll('.section > button')].find((b) => b.textContent.includes('Частицы'))?.click());
await sleep(600);
await page.evaluate(() => document.querySelector('.object-panel .scroll')?.scrollTo(0, 99999));
await sleep(500);
await page.screenshot({ path: `${OUT}/editor-particles.png` });
console.log('errors', errors.length ? errors : 'none');
await browser.close();

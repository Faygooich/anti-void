// A GIF as the sky: a panorama and a cube face play, each frame reaches the screen.
//   node node_modules/vite/bin/vite.js --mode pages --host 127.0.0.1 --port 5190
//   BASE=http://127.0.0.1:5190/ node e2e/sky-gif.mjs
import { mkdirSync } from 'node:fs';
import gifenc from 'gifenc';
const { GIFEncoder } = gifenc;
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const OUT = 'e2e/out/sky-gif';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 3 frames of a flat colour, 700 ms each: red, green, blue.
const COLORS = [[230, 40, 40], [40, 200, 60], [50, 80, 240]];
function makeGif(w, h) {
  const enc = GIFEncoder();
  COLORS.forEach((c, i) => {
    const index = new Uint8Array(w * h).fill(i);
    enc.writeFrame(index, w, h, { palette: [...COLORS, [0, 0, 0]], delay: 700, repeat: 0 });
  });
  enc.finish();
  return Buffer.from(enc.bytes()).toString('base64');
}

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
  await a.createSubspace('Небо', `sky${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

const id = await page.evaluate(async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const store = window.__antiVoid.persistence.assets;
  return (await store.importFile(new File([bytes], 'sky.gif', { type: 'image/gif' }), 'sky.gif', 'image')).id;
}, makeGif(256, 128));
const idSquare = await page.evaluate(async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const store = window.__antiVoid.persistence.assets;
  return (await store.importFile(new File([bytes], 'face.gif', { type: 'image/gif' }), 'face.gif', 'image')).id;
}, makeGif(128, 128));

const empty = { east: null, west: null, top: null, bottom: null, south: null, north: null };
const setSky = (sky) =>
  page.evaluate(async (sky) => {
    const client = window.__antiVoid.screen.get().session.client;
    client.setSurfaces({ ...client.state.subspace.surfaces, removed: ['ceiling', 'north', 'east', 'south', 'west'], sky });
    await new Promise((r) => setTimeout(r, 1500));
  }, sky);
// The colour at the left edge, a quarter down: sky in every view of this room.
const sample = () =>
  page.evaluate(async () => {
    const c = document.querySelector('canvas');
    if (!c) return [0, 0, 0];
    const shot = document.createElement('canvas');
    shot.width = c.width;
    shot.height = c.height;
    const ctx = shot.getContext('2d');
    await new Promise((r) => requestAnimationFrame(r));
    ctx.drawImage(c, 0, 0);
    const d = ctx.getImageData(4, Math.floor(c.height / 4), 1, 1).data;
    return [d[0], d[1], d[2]];
  });
const dominant = ([r, g, b]) => (r > 150 && g < 100 ? 'red' : g > 150 && r < 100 ? 'green' : b > 150 && r < 100 ? 'blue' : 'none');

const check = async (name) => {
  const seen = new Set();
  for (let i = 0; i < 24; i++) {
    const px = await sample(); seen.add(dominant(px)); if (process.env.V) log(px.join(','));
    await sleep(250);
  }
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log(name, [...seen].join(','));
  return seen;
};

await setSky({ kind: 'panorama', color: '#222222', panorama: id, cube: empty });
const pano = await check('panorama');
await setSky({ kind: 'cube', color: '#222222', panorama: null, cube: { ...empty, top: idSquare, north: idSquare, east: idSquare, west: idSquare, south: idSquare } });
const cube = await check('cube');
log('errors', errors.length ? errors : 'none');
await browser.close();
const played = (seen) => !['red', 'green', 'blue'].some((c) => !seen.has(c));
const ok = played(pano) && played(cube) && !errors.length;
log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);

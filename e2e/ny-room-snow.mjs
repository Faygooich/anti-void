// New Year 2027, the event's snow in the subspaces (step 10): on 31.12 snow falls instead of the room's
// own particles (rain here, its wind kept) and lies on the floor, along the walls' feet and on the tops
// of pictures; Матии stay clean; on 3.01 the rain comes back and the snow melts away; the photo room
// @novyy_god_podgotovka never gets any. Pages edition on a local Vite:
//   npx vite --mode pages --port 5190 --host 127.0.0.1
//   BASE=http://127.0.0.1:5190/ node e2e/ny-room-snow.mjs
// Screenshots in e2e/out/ny-room-snow (30.12 = before, 31.12 = snow, 3.01 = after).
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const OUT = 'e2e/out/ny-room-snow';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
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
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const enter = async (handle) => {
  await page.goto(`${BASE}?e2e=1&seasonAt=2026-12-30T12:00`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
  await page.evaluate(async (handle) => {
    const a = window.__antiVoid;
    if (!a.persistence.characters?.length) {
      a.createMatia({ kind: 'home' });
      await new Promise((res) => setTimeout(res, 400));
      await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
    }
    await a.createSubspace('Снег', handle, null);
  }, handle);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(1500);
};

const furnish = () =>
  page.evaluate(async () => {
    const store = window.__antiVoid.persistence.assets;
    const make = async (w, h, draw, name) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      draw(c.getContext('2d'), w, h);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      return (await store.importFile(new File([blob], name, { type: 'image/png' }), name, 'image')).id;
    };
    // A paper fir in three tiers (shelves to catch snow) and a blue poster.
    const fir = await make(
      120,
      180,
      (g) => {
        g.fillStyle = '#4f7a5e';
        for (const [y, half] of [[20, 30], [70, 45], [120, 58]]) {
          g.beginPath();
          g.moveTo(60, y);
          g.lineTo(60 + half, y + 50);
          g.lineTo(60 - half, y + 50);
          g.fill();
        }
        g.fillStyle = '#7a5235';
        g.fillRect(52, 170, 16, 10);
      },
      'fir.png',
    );
    const poster = await make(
      100,
      80,
      (g, w, h) => {
        g.fillStyle = '#2d6cdf';
        g.fillRect(0, 0, w, h);
      },
      'poster.png',
    );
    const m = await import('/src/model/subspace.ts');
    const amb = await import('/src/model/ambience.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const g = window.__antiVoid.game;
    g.player.x = -1.2;
    g.player.z = 0.6;
    const tree = m.createSpatialObject('ёлка', 0.8, -0.6);
    tree.sprite = { ...tree.sprite, assetId: fir, frameWidth: 120, frameHeight: 180, frameCount: 1 };
    tree.size = { w: 1.4, h: 2.1 };
    const wall = m.createWallObject('постер', 'north', 0, 1.6);
    wall.sprite = { ...wall.sprite, assetId: poster, frameWidth: 100, frameHeight: 80, frameCount: 1 };
    wall.size = { w: 2, h: 1.6 };
    client.createObject(tree);
    client.createObject(wall);
    const a = amb.createAmbience();
    client.setAmbience({ ...a, particles: { ...a.particles, kind: 'rain', density: 0.8, wind: 0.6 } });
    await new Promise((r) => setTimeout(r, 2500));
  });

// The season's test clock panel (local build): its buttons jump to the event's edges.
const at = (label) =>
  page.evaluate(async (label) => {
    document.querySelector('.season-dev-pill')?.click();
    await new Promise((r) => setTimeout(r, 400));
    const b = [...document.querySelectorAll('.season-dev button')].find((x) => x.textContent.trim() === label);
    if (!b) throw new Error(`no clock button ${label}`);
    b.click();
    await new Promise((r) => setTimeout(r, 3500));
  }, label);

// Read through the game's own objects (a module imported from here would be another copy after HMR).
const state = () =>
  page.evaluate(() => {
    const amb = window.__antiVoid.game.ambience;
    const shown = amb.fields.filter((f) => f.target > 0).map((f) => f.kind);
    return { snow: amb.seasonSnow ? 1 : 0, fields: shown };
  });

try {
  await enter(`snow${Math.random().toString(36).slice(2, 7)}`);
  await furnish();
  let s = await state();
  check(s.snow === 0 && s.fields.join() === 'rain', `30.12: rain, no snow (${s.fields})`);
  await page.screenshot({ path: `${OUT}/1-30dec.png` });

  await at('31.12 00:00');
  s = await state();
  check(s.snow > 0.99 && s.fields.join() === 'snow', `31.12: snow falls instead of rain and lies (${s.fields})`);
  await page.screenshot({ path: `${OUT}/2-31dec.png` });

  await at('3.01 00:00');
  s = await state();
  check(s.snow === 0 && s.fields.join() === 'rain', `3.01: rain back, snow gone (${s.fields})`);
  await page.screenshot({ path: `${OUT}/3-3jan.png` });

  await enter('novyy_god_podgotovka');
  await at('31.12 00:00');
  s = await state();
  check(s.snow === 0 && !s.fields.includes('snow'), 'photo room: no snow in the event');
  await page.screenshot({ path: `${OUT}/4-photo-room.png` });
  check(!errors.length, `no page errors ${errors.join(' | ')}`);
} finally {
  await browser.close();
}
log(failures ? `${failures} FAILED` : 'all green');
process.exit(failures ? 1 : 0);

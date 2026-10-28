// Windows and posters on the floor and the ceiling: a hatch in the floor you can walk over, a
// skylight, a rug; placing by clicking the ceiling; the editor's surface picker.
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/floor-windows.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/floor-windows';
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
  await a.createSubspace('Люки', `hatch${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const ids = await page.evaluate(async () => {
  const store = window.__antiVoid.persistence.assets;
  const make = async (w, h, draw, name) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await store.importFile(new File([blob], name, { type: 'image/png' }), name, 'image')).id;
  };
  // A round hatch with a cross of bars; the "F" shows which way is up and that nothing is mirrored.
  const mask = await make(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(w / 2, h / 2, w / 2 - 20, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      g.fillRect(w / 2 - 8, 0, 16, h);
      g.fillRect(0, h / 2 - 8, w, 16);
      g.font = 'bold 160px sans-serif';
      g.fillText('F', 60, 200);
    },
    'hatch.png',
  );
  const rug = await make(
    600,
    400,
    (g, w, h) => {
      g.fillStyle = '#a33b3b';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#f3d27a';
      g.font = 'bold 150px sans-serif';
      g.fillText('РУГ', 70, 260);
    },
    'rug.png',
  );
  const faces = {};
  const colors = { east: '#d9534f', west: '#5cb85c', top: '#5bc0de', bottom: '#8a6d3b', south: '#f0ad4e', north: '#6f42c1' };
  for (const [face, color] of Object.entries(colors)) {
    faces[face] = await make(
      512,
      512,
      (g, w, h) => {
        g.fillStyle = color;
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#fff';
        g.font = 'bold 80px sans-serif';
        g.fillText(face.toUpperCase(), 60, h / 2);
      },
      `${face}.png`,
    );
  }
  return { mask, rug, faces };
});

await page.evaluate(async (ids) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  client.setSurfaces({ ...client.state.subspace.surfaces, sky: { kind: 'cube', color: '#222222', panorama: null, cube: ids.faces } });
  const hatch = m.createWindowObject('люк', 'floor', 1.5, 0.5);
  hatch.cutout = { mask: ids.mask, invert: false };
  hatch.size = { w: 2, h: 2 };
  client.createObject(hatch);
  const sky = m.createWindowObject('световой люк', 'ceiling', 0, 0);
  sky.cutout = { mask: ids.mask, invert: false };
  sky.size = { w: 2.5, h: 2.5 };
  client.createObject(sky);
  const rug = m.createWallObject('ковёр', 'floor', -2, -1);
  rug.sprite = { ...rug.sprite, assetId: ids.rug, frameWidth: 600, frameHeight: 400, frameCount: 1 };
  rug.size = { w: 2.4, h: 1.6 };
  rug.rotation = 20;
  client.createObject(rug);
  await new Promise((r) => setTimeout(r, 2000));
}, ids);
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
await shot('01-floor-hatch-and-rug');

// Walk onto the hatch: the Матия stands on it like on glass.
const walked = await page.evaluate(async () => {
  const g = window.__antiVoid.game;
  const p = g.player;
  p.x = 1.5;
  p.z = -0.5;
  await new Promise((r) => setTimeout(r, 1500));
  return { x: p.x, y: p.y, z: p.z };
});
log('on the hatch', JSON.stringify(walked));
await shot('02-standing-on-hatch');

// Eyes of the Матия, looking up at the skylight, then down through the hatch.
const eyes = (pitch) =>
  page.evaluate(async (pitch) => {
    const cam = window.__antiVoid.game.cameraCtl;
    cam.setFirstPerson(true, true);
    cam.lookPitch = pitch;
    await new Promise((r) => setTimeout(r, 1800));
  }, pitch);
await page.evaluate(() => {
  const p = window.__antiVoid.game.player;
  p.x = 0;
  p.z = 1.5;
});
await eyes(1.2);
await shot('03-looking-up-skylight');
await page.evaluate(() => {
  const p = window.__antiVoid.game.player;
  p.x = 1.5;
  p.z = 1.5;
});
await eyes(-1.2);
await shot('04-looking-down-hatch');
await page.evaluate(() => window.__antiVoid.game.cameraCtl.setFirstPerson(false, true));
await sleep(1000);

// The editor: place a poster by clicking the ceiling.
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
  await sleep(600);
};
await clickText('Редактор');
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Новый объект'))?.click());
await sleep(250);
await sleep(1500);
const onCeiling = await page.evaluate(() => {
  const g = window.__antiVoid.game;
  // From the editor camera, sweep the top of the screen for a ceiling hit.
  const rect = g.engine.canvas.getBoundingClientRect();
  for (let y = rect.top + 5; y < rect.bottom; y += 20) {
    const p = g.placementAt(rect.left + rect.width / 2, y);
    if (p && p.kind === 'wall') return p;
  }
  return null;
});
log('placement from a ray', JSON.stringify(onCeiling));
await clickText('Окно', '.profile-card');
await sleep(1800);
const id = await page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId);
await page.evaluate(() => {
  const sel = [...document.querySelectorAll('.object-panel select')].find((s) => [...s.options].some((o) => o.value === 'ceiling'));
  sel.value = 'floor';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(1500);
const moved = await page.evaluate((id) => {
  const o = window.__antiVoid.screen.get().session.client.state.getObject(id);
  return { wallId: o.wallId, local: o.local };
}, id);
log('new window moved to', JSON.stringify(moved));
await shot('05-editor-window-on-floor');
log('errors', errors.length ? errors : 'none');
await browser.close();

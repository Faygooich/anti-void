// Windows cut into walls, walls and ceiling taken away, the space around (colour, panorama, cube).
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/room-sky.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/sky';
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

// The dev server may reload the page once while it prepares dependencies.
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
log('in the room');

// Pictures made on the spot: an arched window mask, a 2:1 panorama and six labelled cube faces.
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
  const mask = await make(
    400,
    600,
    (g, w, h) => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
      // The arch is transparent: that is where the wall opens.
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.moveTo(40, h - 40);
      g.lineTo(40, 200);
      g.arc(w / 2, 200, w / 2 - 40, Math.PI, 0);
      g.lineTo(w - 40, h - 40);
      g.closePath();
      g.fill();
      // Glazing bars stay wall.
      g.globalCompositeOperation = 'source-over';
      g.fillRect(w / 2 - 10, 40, 20, h - 80);
      g.fillRect(40, 330, w - 80, 20);
    },
    'arch.png',
  );
  const panorama = await make(
    2048,
    1024,
    (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h / 2);
      sky.addColorStop(0, '#2b5fb8');
      sky.addColorStop(1, '#bfe0ff');
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h / 2);
      g.fillStyle = '#6c8f4a';
      g.fillRect(0, h / 2, w, h / 2);
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      for (let x = 0; x < w; x += w / 16) g.strokeRect(x, 0, 0.5, h);
      g.fillStyle = '#fff';
      g.font = 'bold 44px sans-serif';
      for (let i = 0; i < 16; i++) g.fillText(`P${i}`, (i * w) / 16 + 20, h / 2 - 8);
    },
    'pano.png',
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
        g.fillText('→', w - 120, h - 40);
      },
      `${face}.png`,
    );
  }
  return { mask, panorama, faces };
});
log('pictures', ids.mask.slice(0, 8), ids.panorama.slice(0, 8));

const surfaces = (patch) =>
  page.evaluate(async (patch) => {
    const client = window.__antiVoid.screen.get().session.client;
    client.setSurfaces({ ...client.state.subspace.surfaces, ...patch });
    await new Promise((r) => setTimeout(r, 1500));
  }, patch);
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};

// Two windows on the walls the camera faces: an arch with bars, and a plain rectangle.
await page.evaluate(async (mask) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const arch = m.createWindowObject('арка', 'north', -1.5, 2);
  arch.cutout = { mask, invert: false };
  arch.size = { w: 1.6, h: 2.4 };
  client.createObject(arch);
  const plain = m.createWindowObject('квадрат', 'west', 1, 2.2);
  plain.rotation = 12;
  client.createObject(plain);
  await new Promise((r) => setTimeout(r, 1500));
}, ids.mask);
await shot('01-windows-white');

await surfaces({ sky: { kind: 'panorama', color: '#bfe0ff', panorama: ids.panorama, cube: { east: null, west: null, top: null, bottom: null, south: null, north: null } } });
await shot('02-windows-panorama');

await surfaces({ removed: ['ceiling', 'west'] });
await shot('03-no-ceiling-no-left-wall');

await surfaces({ removed: ['ceiling', 'north', 'east', 'south', 'west'] });
await shot('04-only-floor-panorama');

await surfaces({ sky: { kind: 'cube', color: '#222222', panorama: null, cube: ids.faces } });
await shot('05-only-floor-cube');

// Low camera all round: each face must sit behind its own wall and read the right way round.
const look = (yaw, pitch) =>
  page.evaluate(
    async (yaw, pitch) => {
      const cam = window.__antiVoid.game.cameraCtl;
      cam.yaw.target = yaw;
      cam.pitch.target = pitch;
      await new Promise((r) => setTimeout(r, 1800));
    },
    yaw,
    pitch,
  );
for (const [name, yaw] of [['north', 0], ['east', -Math.PI / 2], ['south', Math.PI], ['west', Math.PI / 2]]) {
  await look(yaw, 0.03);
  await shot(`05-cube-facing-${name}`);
}
await surfaces({ sky: { kind: 'panorama', color: '#bfe0ff', panorama: ids.panorama, cube: ids.faces } });
for (const [name, yaw] of [['north', 0], ['east', -Math.PI / 2]]) {
  await look(yaw, 0.03);
  await shot(`05-panorama-facing-${name}`);
}
await look(Math.PI / 4, 0.72);

await surfaces({ removed: [], sky: { kind: 'color', color: '#1d2340', panorama: null, cube: ids.faces } });
await shot('06-windows-dark-colour');

// The editor: the new "Window" card, its form, and the room tab with removal and the sky.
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
await sleep(1200);
await shot('07-editor-choose');
await clickText('Окно', '.profile-card');
await sleep(1800);
await shot('08-editor-window-form');
await clickText('Комната');
await clickText('Стены', '.section > button');
await clickText('Убрать все стены', 'label.toggle');
await clickText('Потолок', '.section > button');
await clickText('Убрать потолок', 'label.toggle');
await clickText('Пространство вокруг', '.section > button');
await clickText('Куб');
await sleep(1500);
await shot('09-editor-room-tab');
await page.evaluate(() => document.querySelector('.object-panel .scroll')?.scrollTo(0, 99999));
await sleep(400);
await shot('10-editor-room-tab-bottom');

// The same room after a reload of the state (as a late joiner would see it).
const state = await page.evaluate(() => {
  const s = window.__antiVoid.screen.get().session.client.state.subspace;
  return { removed: s.surfaces.removed, sky: s.surfaces.sky.kind, windows: s.objects.filter((o) => o.cutout).length };
});
log('state', JSON.stringify(state));
log('errors', errors.length ? errors : 'none');
await browser.close();

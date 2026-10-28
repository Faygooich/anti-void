// See-through objects never hide what's behind them: a Матия, a rug on the floor and a poster on
// the wall all stand behind a big pane of half-transparent glass.
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/translucent.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = process.env.OUT ?? 'e2e/out/translucent';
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
  await a.createSubspace('Стекло', `glass${Math.random().toString(36).slice(2, 8)}`, null);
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
  // Glass: a half-transparent pane with a solid frame and a solid label.
  const glass = await make(
    400,
    600,
    (g, w, h) => {
      g.fillStyle = 'rgba(255, 255, 255, 0.45)';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#335';
      g.lineWidth = 16;
      g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#335';
      g.font = 'bold 70px sans-serif';
      g.fillText('СТЕКЛО', 50, 120);
    },
    'glass.png',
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
  const poster = await make(
    500,
    400,
    (g, w, h) => {
      g.fillStyle = '#2d6cdf';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff';
      g.font = 'bold 120px sans-serif';
      g.fillText('ПОСТЕР', 20, 250);
    },
    'poster.png',
  );
  return { glass, rug, poster };
});

const place = (billboard) =>
  page.evaluate(
    async (ids, billboard) => {
      const m = await import('/src/model/subspace.ts');
      const client = window.__antiVoid.screen.get().session.client;
      for (const o of [...client.state.subspace.objects]) client.deleteObject?.(o.id);
      const g = window.__antiVoid.game;
      g.player.x = 0;
      g.player.z = 0;
      // The camera looks from +x +z: the glass stands between it and the Матия.
      const glass = m.createSpatialObject('стекло', 1.3, 1.3);
      glass.sprite = { ...glass.sprite, assetId: ids.glass, frameWidth: 400, frameHeight: 600, frameCount: 1 };
      glass.size = { w: 2.2, h: 3.3 };
      glass.billboard = billboard;
      glass.rotation = 45;
      glass.collision = { ...glass.collision, enabled: false };
      const rug = m.createWallObject('ковёр', 'floor', 0.6, -0.6);
      rug.sprite = { ...rug.sprite, assetId: ids.rug, frameWidth: 600, frameHeight: 400, frameCount: 1 };
      rug.size = { w: 2.4, h: 1.6 };
      const poster = m.createWallObject('постер', 'north', 0, 1.6);
      poster.sprite = { ...poster.sprite, assetId: ids.poster, frameWidth: 500, frameHeight: 400, frameCount: 1 };
      poster.size = { w: 2.5, h: 2 };
      // Created last, the glass is also last in the object list.
      client.createObject(rug);
      client.createObject(poster);
      client.createObject(glass);
      await new Promise((r) => setTimeout(r, 2500));
    },
    ids,
    billboard,
  );
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};

for (const billboard of ['yaw', 'none']) {
  await place(billboard);
  await shot(`${billboard}-1-default`);
  for (const [i, yaw] of [0.2, 1.3].entries()) {
    await page.evaluate(async (yaw) => {
      const cam = window.__antiVoid.game.cameraCtl;
      cam.yaw.target = yaw;
      await new Promise((r) => setTimeout(r, 1500));
    }, yaw);
    await shot(`${billboard}-${i + 2}-yaw${yaw}`);
  }
  await page.evaluate(async () => {
    window.__antiVoid.game.cameraCtl.yaw.target = Math.PI / 4;
    await new Promise((r) => setTimeout(r, 1200));
  });
}

// The Матия in front of the glass covers it like anything solid.
await page.evaluate(async () => {
  const p = window.__antiVoid.game.player;
  p.x = 2.4;
  p.z = 2.4;
  await new Promise((r) => setTimeout(r, 1500));
});
await shot('front-of-glass');

log('errors', errors.length ? errors : 'none');
await browser.close();

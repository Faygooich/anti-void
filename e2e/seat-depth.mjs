// A chair with «Сесть или лечь здесь» «Поверх объекта» keeps out of the depth buffer while someone sits
// on it (so the sitter shows whole). A big soft picture lying on the floor whose middle is nearer the
// camera than the chair is drawn after it, and used to paint the floor over the chair where it stood
// (the author's New Year room, 2026-12-06). The chair is red, the floor picture green: red must stay.
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/seat-depth.mjs   HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/seat-depth';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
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
await page.setViewport({ width: 900, height: 820 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Стул', `chair${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
await sleep(1500);
log('in the room');

// Pictures with a soft (half see-through) rim, so both count as see-through and get a soft pass.
const picture = (colour, w, h) =>
  page.evaluate(
    async (colour, w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = colour;
      g.globalAlpha = 0.5;
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
      g.fillRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      return (await window.__antiVoid.persistence.assets.importFile(new File([blob], `${colour}.png`, { type: 'image/png' }), 'p.png', 'image')).id;
    },
    colour,
    w,
    h,
  );
const red = await picture('#ff0000', 200, 256);
const green = await picture('#00ff00', 256, 256);

await page.evaluate(async (red) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const chair = m.createSpatialObject('Стул', 0, 1);
  chair.id = 'o_chair';
  chair.sprite = { ...chair.sprite, assetId: red, frameWidth: 200, frameHeight: 256, frameCount: 1 };
  chair.size = { w: 0.8, h: 1 };
  chair.scale = 1.4;
  chair.position = { x: 0, y: 0, z: 1 };
  chair.collision = { ...chair.collision, enabled: false };
  const sit = { type: 'sitOn', pose: 'sit', facing: 1, atPoint: true, relative: true, x: 0, y: 0.5, z: 0, layer: 'over' };
  chair.rules = [{ id: 'sit', name: 'Сесть', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [sit], cooldown: 1 }];
  client.createObject(chair);
  await new Promise((r) => setTimeout(r, 900));
  const g = window.__antiVoid.game;
  g.player.teleportFree(0, 1.8);
  document.activeElement instanceof HTMLElement && document.activeElement.blur();
}, red);
await sleep(600);
await page.keyboard.down('KeyE');
await sleep(100);
await page.keyboard.up('KeyE');
await sleep(2200);
const seat = await page.evaluate(() => window.__antiVoid.game.player.seat);
if (!seat?.over) fail(`not seated over the chair: ${JSON.stringify(seat)}`);

// The floor picture: lying flat, its middle nearer the camera than the chair.
await page.evaluate(async (green) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const cam = window.__antiVoid.game.engine.camera.position;
  // Under the chair too: from it towards the camera, wide enough to reach past it.
  const fx = cam.x * 0.35, fz = 1 + (cam.z - 1) * 0.35;
  const floor = m.createSpatialObject('Пол', fx, fz);
  floor.id = 'o_floor';
  floor.sprite = { ...floor.sprite, assetId: green, frameWidth: 256, frameHeight: 256, frameCount: 1 };
  floor.size = { w: 1, h: 1 };
  floor.scale = 14;
  floor.billboard = 'none';
  floor.tilt = { x: 90, z: 0 };
  floor.anchor = { x: 0.5, y: 0.5 };
  floor.position = { x: fx, y: 0.01, z: fz };
  floor.collision = { ...floor.collision, enabled: false };
  client.createObject(floor);
  await new Promise((r) => setTimeout(r, 1500));
}, green);

// The chair's screen box: red pixels inside it must outnumber the green ones by far.
const box = await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const cam = g.engine.camera;
  const canvas = g.engine.renderer.domElement.getBoundingClientRect();
  const THREE_V = cam.position.constructor;
  // The solid middle of the chair's picture (its rim is half see-through), from its own mesh.
  const mesh = g.objects.meshOf('o_chair');
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
  const at = (fx, fy) => new THREE_V(bb.min.x + (bb.max.x - bb.min.x) * fx, bb.min.y + (bb.max.y - bb.min.y) * fy, 0).applyMatrix4(mesh.matrixWorld).project(cam);
  const pts = [at(0.15, 0.15), at(0.85, 0.15), at(0.15, 0.85), at(0.85, 0.85)];
  const xs = pts.map((p) => ((p.x + 1) / 2) * canvas.width + canvas.left);
  const ys = pts.map((p) => ((1 - p.y) / 2) * canvas.height + canvas.top);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), cam: cam.position.toArray() };
});
log('chair on screen', JSON.stringify(box));
const orders = await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const out = {};
  for (const id of ['o_chair', 'o_floor']) {
    const mesh = g.objects.meshOf(id);
    out[id] = { main: mesh.renderOrder, depthWrite: mesh.material.depthWrite, kids: mesh.children.map((c) => [c.visible, c.renderOrder]) };
  }
  out.avatar = g.avatar.root.position.toArray();
  return out;
});
log('orders', JSON.stringify(orders));
await page.screenshot({ path: `${OUT}/seated.png` });
const shot = await page.screenshot({ encoding: 'base64' });
const counts = await page.evaluate(
  async (b64, box) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const k = img.width / window.innerWidth;
    const d = g.getImageData(box.x0 * k, box.y0 * k, (box.x1 - box.x0) * k, (box.y1 - box.y0) * k).data;
    let red = 0,
      green = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 120 && d[i + 1] < 90) red++;
      else if (d[i + 1] > 120 && d[i] < 90) green++;
    }
    return { red, green };
  },
  shot,
  box,
);
log('pixels in the chair box', JSON.stringify(counts));
if (counts.green > counts.red * 0.05) fail(`the floor picture shows through the chair: ${JSON.stringify(counts)}`);

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

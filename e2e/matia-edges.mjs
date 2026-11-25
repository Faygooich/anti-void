// A Матия with smooth (not pixel-art) parts against a plain sky-blue room and a soft white picture
// behind her: the dark outline drawn into her pictures must stay whole (no stray contour, nothing of
// the picture behind laid over her edge); and seen from above her layers (arm on 4, torso on 2...)
// must not slide apart. Shots of the figure from the front, from above and close up.
// Servers as in e2e/graphics.mjs.   node e2e/matia-edges.mjs   (HEADED=1, TAG=before|after)
//   MATIA=<path to a .subspace character>   (default: the two from the author's report)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const TAG = process.env.TAG ?? 'now';
const OUT = process.env.OUT ?? `e2e/out/matia-edges/${TAG}`;
const FILES = (process.env.MATIA ?? 'D:/Скачаные/Telegram Desktop/Злая дева.subspace;D:/Скачаные/Фейга(14).subspace').split(';');
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, what) => {
  if (!ok) failures++;
  log(ok ? '  ✓' : '  ✗', what);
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

const errors = [];
const page = (await browser.pages())[0] ?? (await browser.newPage());
for (let i = 0; ; i++) {
  try {
    await page.setViewport({ width: 1280, height: 800 });
    break;
  } catch (e) {
    if (i >= 4) throw e;
    await sleep(2000);
  }
}
page.on('pageerror', (e) => (errors.push(e.message), log('PAGEERROR', e.message)));
page.on('console', (m) => {
  const text = m.text();
  if (m.type() === 'error' || /GL_INVALID|WebGL warning|feedback/i.test(text)) (errors.push(text), log('console', text));
});
const waitScreen = (name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);

const sfx = Math.random().toString(36).slice(2, 6);
await page.goto(`${PC}?e2e=1`).catch(() => page.goto(`${PC}?e2e=1`));
await waitScreen('auth', 120000);
const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), `edges_${sfx}`);
if (r) throw new Error(`register: ${JSON.stringify(r)}`);
await waitScreen('home');
await page.evaluate(() => document.querySelector('.whats-new-x')?.click());

/** Imports the .subspace file as the active Матия (stays on the home screen). */
const useMatia = async (path) => {
  const b64 = readFileSync(path).toString('base64');
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await window.__antiVoid.importMatiaFile(new File([bytes], 'm.subspace'), { kind: 'home' });
  }, b64);
  await sleep(800);
};
await useMatia(FILES[0]);
const made = await page.evaluate((h) => window.__antiVoid.createSubspace('Края', h, null), `ed_${sfx}${Date.now() % 100000}`);
if (made) throw new Error(`createSubspace: ${made}`);
await waitScreen('game');
await sleep(2500);

const cloud = await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  for (const [x, y, rr] of [[70, 100, 50], [130, 70, 62], [190, 100, 50], [128, 115, 45]]) {
    g.beginPath();
    g.arc(x, y, rr, 0, Math.PI * 2);
    g.fill();
  }
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  return (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'cloud.png', { type: 'image/png' }), 'cloud.png', 'image')).id;
});

// Sky-blue room, nothing else lit or shaded; a big soft cloud a little behind her and one in front at the side.
await page.evaluate(async (cloud) => {
  const m = await import('/src/model/subspace.ts');
  const a = window.__antiVoid;
  const client = a.screen.get().session.client;
  const st = client.state.subspace;
  const sky = { color: '#50d8ff', texture: null, repeat: 1, pixelArt: false };
  const s = st.surfaces;
  client.setSurfaces({ ...s, floor: { ...s.floor, ...sky }, ceiling: { ...s.ceiling, ...sky }, north: { ...s.north, ...sky }, south: { ...s.south, ...sky }, east: { ...s.east, ...sky }, west: { ...s.west, ...sky } });
  const amb = st.ambience;
  client.setAmbience({ ...amb, particles: { ...amb.particles, density: 0 } });
  const p = a.game.player;
  const put = (name, x, z, w) => {
    const o = m.createSpatialObject(name, x, z);
    o.sprite = { ...o.sprite, assetId: cloud, frameWidth: 256, frameHeight: 160, pixelArt: false };
    o.scale = w;
    if (o.shadow) o.shadow = { ...o.shadow, on: false };
    client.createObject(o);
  };
  put('Облако сзади', p.x + 0.6, p.z - 0.8, 2.2);
  put('Облако спереди', p.x + 1.5, p.z + 0.9, 1.4);
}, cloud);
await sleep(3000);

const set = (k, v) => page.evaluate((k, v) => window.__graphics.setGraphicsPref(k, v), k, v);
const view = (v) =>
  page.evaluate(async (v) => {
    const a = window.__antiVoid;
    const cam = a.game.cameraCtl;
    const p = a.game.player;
    cam.locked = false;
    cam.lookAt(p.x + (v.dx ?? 0), 0.9, p.z);
    cam.distance.target = v.dist;
    cam.pitch.target = v.pitch;
    cam.yaw.target = v.yaw ?? 0;
    await new Promise((r) => setTimeout(r, 2200));
  }, v);
const shoot = async (name) => {
  await sleep(700);
  const url = await page.evaluate(() => window.__antiVoid.game.engine.capture(1280, 800).toDataURL('image/png'));
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
  log('shot', name);
};
/** Rows of the figure's part depths, as seen by the camera: how far each part's middle slides on screen. */
const spread = () =>
  page.evaluate(() => {
    const a = window.__antiVoid;
    const r = a.game.avatar;
    const cam = a.game.engine.camera;
    const out = {};
    for (const id of ['torso', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']) {
      const mesh = r.root.getObjectByName(`part:${id}`);
      if (!mesh?.visible) continue;
      mesh.updateWorldMatrix(true, false);
      const flat = mesh.position.clone();
      flat.z = 0;
      const w0 = mesh.parent.localToWorld(flat.clone()).project(cam);
      const w1 = mesh.parent.localToWorld(mesh.position.clone()).project(cam);
      out[id] = { z: +mesh.position.z.toFixed(3), slidePx: +(Math.hypot((w1.x - w0.x) * 640, (w1.y - w0.y) * 400)).toFixed(2) };
    }
    return out;
  });

for (const [i, path] of FILES.entries()) {
  if (i > 0) {
    // The next Матия: switched in the room like a player does.
    const b64 = readFileSync(path).toString('base64');
    const now = await page.evaluate(async (b64) => {
      const a = window.__antiVoid;
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const res = await a.readFile(new File([bytes], 'm.subspace'));
      await a.api.saveMatia(res.character);
      await a.refreshMatias();
      await a.switchMatia(res.character.id);
      return res.character.name;
    }, b64);
    log('put on', now);
    // «Перерисовка» plays when she is put on.
    await sleep(6000);
  }
  const tag = `m${i}`;
  await set('ssao', false);
  await set('corners', false);
  await view({ dist: 4, pitch: 0.12, dx: 0.3 });
  await shoot(`${tag}-front`);
  await view({ dist: 2.2, pitch: 0.12 });
  await shoot(`${tag}-close`);
  await set('ssao', true);
  await set('corners', true);
  await shoot(`${tag}-close-ssao`);
  await set('ssao', false);
  await set('corners', false);
  await view({ dist: 4, pitch: 1.2 });
  await shoot(`${tag}-above`);
  const sp = await spread();
  log(tag, 'from above', JSON.stringify(sp));
  const worst = Math.max(...Object.values(sp).map((v) => v.slidePx));
  // What is left is perspective: the line of sight to her head is not quite the one to her middle.
  check(worst < 4, `${tag}: from above no part slides off its place (worst ${worst.toFixed(1)} px)`);
}

// A soft sky picture laid over the floor under her: 3 cm up she stands on it (her outline whole),
// 40 cm up she stands in it like in water (her legs under it).
const sky = await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#50d8ff';
  g.fillRect(0, 0, 512, 512);
  g.globalCompositeOperation = 'destination-out';
  const fade = g.createRadialGradient(256, 256, 200, 256, 256, 362);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 512, 512);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  return (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'sky.png', { type: 'image/png' }), 'sky.png', 'image')).id;
});
let lying = null;
for (const [y, under] of [[0.03, false], [0.4, true]]) {
  lying = await page.evaluate(
    async ({ sky, y, last }) => {
      const m = await import('/src/model/subspace.ts');
      const a = window.__antiVoid;
      const client = a.screen.get().session.client;
      if (last) client.deleteObject(last);
      const p = a.game.player;
      const o = m.createSpatialObject('Небо', p.x, p.z - 2);
      o.sprite = { ...o.sprite, assetId: sky, frameWidth: 512, frameHeight: 512, pixelArt: false };
      o.scale = 4;
      o.billboard = 'none';
      o.tilt = { x: 90, z: 0 };
      o.position = { ...o.position, y };
      o.collision = { ...o.collision, enabled: false };
      client.createObject(o);
      return o.id;
    },
    { sky, y, last: lying },
  );
  await view({ dist: 3, pitch: 0.9 });
  await shoot(`lying-${Math.round(y * 100)}cm`);
  const behind = await page.evaluate(() => window.__antiVoid.game.avatar.behindGlass);
  check(behind === under, `a soft picture ${Math.round(y * 100)} cm over the floor: ${under ? 'in it' : 'on it'} (behindGlass ${behind})`);
}

check(!errors.some((e) => /shader|program|GLSL|WebGL/i.test(e)), `no shader errors (${errors.length} errors)`);
log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

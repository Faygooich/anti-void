// Room camera, step 7: what the new cameras touch elsewhere.
//  - an NPC's name stays over its head seen «сверху» (the figure lies back);
//  - a photo with its own fixed camera in a flat-view room is drawn whole (not cut by the far-off near plane), figures upright;
//  - a phone: the «Камера» tab and its fields fit, «К Матии» in the bottom row.
// (Lowerspace has no room camera by code: applyRoomCamera; a Blinkie makes a new GameSession, so a rule's own camera ends.)
// Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5271
//   BASE=http://127.0.0.1:5271/ node e2e/room-camera-checks.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5271/';
const OUT = 'e2e/out/room-camera-checks';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ok', what);
  else {
    failures++;
    log('  FAIL', what);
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
await page.setViewport({ width: 1366, height: 860 });
page.setDefaultNavigationTimeout(300000);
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
  await a.createSubspace('Камера', `chk${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await sleep(400);
const clickText = (text, sel = 'button') => page.evaluate((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), text, sel);
const setCamera = (camera) =>
  page.evaluate((camera) => {
    const c = window.__antiVoid.screen.get().session.client;
    const { camera: _old, ...rest } = c.state.subspace.ambience;
    c.setAmbience(camera ? { ...rest, camera } : rest);
  }, camera);

// An NPC (a copy of her own Матия) beside her, and a chair.
await page.evaluate(async () => {
  const sub = await import('/src/model/subspace.ts');
  const a = window.__antiVoid;
  const c = a.screen.get().session.client;
  const npc = sub.createNpcObject(a.screen.get().character, 2, 0);
  npc.id = 'o_npc';
  npc.name = 'Бариста';
  c.createObject(npc);
  c.createObject(sub.createSpatialObject('Стул', -2, 1));
  const s = c.state.subspace.surfaces;
  c.setSurfaces({ ...s, walls: { ...s.walls, color: '#d8c7a6' }, floor: { ...s.floor, color: '#e6edf1' } });
  await new Promise((r) => setTimeout(r, 800));
});

// The NPC's name over its head, «сверху».
await setCamera({ mode: 'top' });
await sleep(2500);
const npc = await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const view = g.objects.views.get('o_npc');
  // The figure's own head joint (where it really is drawn) on screen vs where the name hangs.
  const head = view.figure.nodes.head.joint.getWorldPosition(g.cameraCtl.focus.clone());
  const feet = view.group.position.clone();
  const cam = g.engine.camera;
  const rect = g.engine.canvas.getBoundingClientRect();
  const sy = (v) => ((1 - v.clone().project(cam).y) / 2) * rect.height + rect.top;
  const label = document.querySelector('.npc-name');
  const r = label?.getBoundingClientRect();
  return { headY: sy(head), feetY: sy(feet), label: r ? r.top + r.height / 2 : null };
});
log('  npc on screen: feet', npc.feetY.toFixed(0), 'head', npc.headY.toFixed(0), 'name', npc.label?.toFixed(0));
check(npc.label !== null && npc.label < npc.headY, 'сверху: the NPC\'s name hangs over its head, not on its chest');
await page.screenshot({ path: `${OUT}/1-npc-top.png` });

// A photo with a fixed camera of its own, in an isometric room.
await setCamera({ mode: 'iso' });
await sleep(2500);
await page.evaluate(() => window.__antiVoid.game.setPhotoView({ pos: { x: 0, y: 4, z: 8 }, target: { x: 0, y: 1, z: 0 }, fov: 40 }));
await sleep(800);
const photo = await page.evaluate(() => {
  const c = window.__antiVoid.game.engine.camera;
  return { near: c.near, fov: c.fov, z: c.position.z };
});
check(photo.near < 1 && Math.abs(photo.fov - 40) < 0.01 && Math.abs(photo.z - 8) < 0.01, `photo in isometry: its own lens, near plane ${photo.near.toFixed(2)}`);
await page.screenshot({ path: `${OUT}/2-photo-iso.png` });
await setCamera({ mode: 'top' });
await sleep(2000);
const lean = await page.evaluate(async () => (await import('/src/game/camera/billboardLean.ts')).billboardLean.value);
check(lean === 0, 'photo in a «сверху» room: figures stand upright');
await page.screenshot({ path: `${OUT}/3-photo-top.png` });
await page.evaluate(() => window.__antiVoid.game.setPhotoView(null));
await sleep(1500);
check((await page.evaluate(() => window.__antiVoid.game.engine.camera.fov)) < 2, 'photo over: the room\'s own camera again');

// A phone.
// (A phone viewport may reload the page: the room comes back from storage, so the camera is set after.)
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 120000 });
await sleep(2000);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await setCamera({ mode: 'free' });
await sleep(1500);
await page.mouse.move(200, 400);
const onScreen = await page
  .waitForFunction(
    () =>
      [...document.querySelectorAll('button')].some((b) => {
        const r = b.getBoundingClientRect();
        return b.textContent.trim().endsWith('К Матии') && r.width > 0 && r.left >= 0 && r.right <= window.innerWidth;
      }),
    { timeout: 8000 },
  )
  .then(() => true, () => false);
if (!onScreen)
  log('  phone hud:', JSON.stringify(await page.evaluate(() => ({
    store: window.__antiVoid.game?.stores.freeCamera.get(),
    room: window.__antiVoid.screen.get().session.client.state.subspace.ambience.camera,
    same: window.__antiVoid.game?.session === window.__antiVoid.screen.get().session,
    screen: window.__antiVoid.screen.get().name,
    br: [...document.querySelectorAll('.hud-br')].map((e) => e.innerText.replace(/\n/g, ' | ')),
    btn: [...document.querySelectorAll('button')].filter((b) => b.textContent.includes('Матии')).map((b) => JSON.stringify(b.getBoundingClientRect())),
    w: window.innerWidth,
  }))));
check(onScreen, 'phone: «К Матии» is there, inside the screen');
await page.screenshot({ path: `${OUT}/4-phone-game.png` });
await page.evaluate(() => window.__antiVoid.game.enterEditor());
await sleep(1200);
await page.evaluate(() => document.querySelector('button[aria-label="Назад"]')?.click());
await sleep(400);
await clickText('Комната');
await sleep(500);
await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.trim() === 'Камера')?.click());
await sleep(800);
const fit = await page.evaluate(() => {
  const f = document.querySelector('.room-camera-form');
  const tabs = document.querySelector('.editor-tabs-row');
  const over = (e) => (e ? e.scrollWidth - e.clientWidth : -1);
  return { form: !!f, tabsOver: over(tabs), pageOver: document.documentElement.scrollWidth - window.innerWidth };
});
check(fit.form && fit.tabsOver <= 1 && fit.pageOver <= 0, `phone: the «Камера» tab fits (tabs over by ${fit.tabsOver}px, page by ${fit.pageOver}px)`);
await page.screenshot({ path: `${OUT}/5-phone-tab.png` });

const own = errors.filter((e) => !e.includes('/src/game/gift/'));
if (own.length !== errors.length) log('  (left out', errors.length - own.length, 'error(s) from src/game/gift)');
check(own.length === 0, `no errors${own.length ? ': ' + own.slice(0, 3).join(' / ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

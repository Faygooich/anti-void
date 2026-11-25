// Room camera, step 1: «Комната» has its own tab «Камера» (between «Атмосфера» and «Планировка») with «Вид» and six modes.
// Picking a mode keeps it in the room (ambience.camera), «обычная» leaves the field out again.
// Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5261
//   BASE=http://127.0.0.1:5261/ node e2e/room-camera.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5261/';
const OUT = 'e2e/out/room-camera';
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
  await a.createSubspace('Камера', `cam${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
const clickText = (text, sel = 'button') => page.evaluate((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), text, sel);
const camera = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.ambience.camera ?? null);

await page.evaluate(async () => {
  const sub = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  client.createObject(sub.createSpatialObject('Стул', 2, 2));
  await new Promise((r) => setTimeout(r, 600));
});
await page.evaluate(() => window.__antiVoid.game.enterEditor());
await sleep(1000);
await page.evaluate(() => document.querySelector('button[aria-label="Назад"]')?.click());
await sleep(400);
await clickText('Комната');
await sleep(500);
await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.trim() === 'Камера')?.click());
await sleep(500);

const heads = await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].map((b) => b.textContent.trim()));
check(heads.join('|').endsWith('Вид|Атмосфера|Камера|Планировка'), `room tabs: ${heads.join(' | ')}`);
check((await camera()) === null, 'a new room has no camera field');

await page.screenshot({ path: `${OUT}/1-section.png` });
await page.evaluate(() => document.querySelector('.room-camera-form .dd-btn')?.click());
await sleep(500);
const options = await page.evaluate(() => [...document.querySelectorAll('[role="option"]')].map((b) => b.textContent.trim()));
check(options.join('|') === 'Обычная|Изометрия|Фиксированная|Свободная|Сбоку|Сверху', `modes: ${options.join(' | ')}`);
await page.screenshot({ path: `${OUT}/2-list.png` });
await clickText('Сбоку', '[role="option"]');
await sleep(900);
check(JSON.stringify(await camera()) === '{"mode":"side"}', `kept in the room: ${JSON.stringify(await camera())}`);
await page.screenshot({ path: `${OUT}/3-side.png` });
await page.evaluate(() => document.activeElement?.blur());
await sleep(300);
const sec = await page.$('.room-camera-form');
await sec.screenshot({ path: `${OUT}/4-section-close.png` });
check(await page.evaluate(() => document.querySelector('.room-camera-form .dd-btn')?.dataset.sk === '1'), 'the list is drawn by hand (data-sk)');

await page.evaluate(() => document.querySelector('.room-camera-form .dd-btn')?.click());
await sleep(400);
await clickText('Обычная', '[role="option"]');
await sleep(900);
check((await camera()) === null, '«обычная» leaves the field out');

// ── step 2: isometry ──
const film = async (name, fn) => {
  if (process.env.GIF !== '1') return fn();
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const loop = (async () => {
    while (on) {
      const t = Date.now();
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
      times.push(t);
    }
  })();
  await fn();
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
};
const lens = () => page.evaluate(() => {
  const c = window.__antiVoid.game.engine.camera;
  return { fov: c.fov, near: c.near, far: c.far, yaw: window.__antiVoid.game.cameraCtl.viewYaw };
});
// Something to look at: a few chairs about the room.
await page.evaluate(async () => {
  const sub = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  for (const [x, z] of [[-3, -3], [3, -2], [-2, 3]]) client.createObject(sub.createSpatialObject('Стул', x, z));
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, walls: { ...s.walls, color: '#d8c7a6' }, floor: { ...s.floor, color: '#e6edf1' } });
});
await page.evaluate(() => document.querySelector('.room-camera-form .dd-btn')?.click());
await sleep(400);
await clickText('Изометрия', '[role="option"]');
await sleep(900);
const labels = await page.evaluate(() => [...document.querySelectorAll('.room-camera-form :is(label, .field) > span:first-child, .room-camera-form .toggle')].map((e) => e.textContent.trim()));
log('  fields:', labels.join(' | '));
for (const l of ['Сторона', 'Наклон', 'Игроки поворачивают', 'Самое близкое', 'Самое дальнее', 'Первое лицо']) {
  check(await page.evaluate((l) => document.querySelector('.room-camera-form')?.textContent.includes(l), l), `field «${l}»`);
}
await page.evaluate(() => document.activeElement?.blur());
await (await page.$('.room-camera-form')).screenshot({ path: `${OUT}/5-iso-fields.png` });
check(JSON.stringify(await camera()) === '{"mode":"iso"}', `kept: ${JSON.stringify(await camera())}`);
check((await lens()).fov > 20, 'the editor keeps its usual lens');

await film('iso-in', async () => {
  await clickText('Готово');
  await sleep(2500);
});
const l1 = await lens();
check(l1.fov < 2 && l1.near > 50, `isometric lens: fov ${l1.fov.toFixed(2)}, near ${l1.near.toFixed(0)}, far ${l1.far.toFixed(0)}`);
await page.screenshot({ path: `${OUT}/6-iso-game.png` });
const faded = () => page.evaluate(() => [...window.__antiVoid.game.roomView.surfaces.values()].filter((s) => s.opacity.target < 1).map((s) => s.key).sort().join(','));
check((await faded()) === 'ceiling,east,south', `the near walls step aside in isometry: ${await faded()}`);
await film('iso-turn', async () => {
  await page.keyboard.press('KeyC');
  await sleep(1600);
});
const l2 = await lens();
check(Math.abs(Math.abs(l2.yaw - l1.yaw) - Math.PI / 2) < 0.02, `C turns a quarter: ${l1.yaw.toFixed(2)} → ${l2.yaw.toFixed(2)}`);
await page.screenshot({ path: `${OUT}/7-iso-turned.png` });
// The author forbids turning: C does nothing.
await page.evaluate(() => {
  const client = window.__antiVoid.screen.get().session.client;
  client.setAmbience({ ...client.state.subspace.ambience, camera: { mode: 'iso', turn: false, tilt: 45 } });
});
await sleep(1500);
const l3 = await lens();
await page.keyboard.press('KeyC');
await sleep(1200);
check(Math.abs((await lens()).yaw - l3.yaw) < 0.01, 'no turning when the room forbids it');
await page.screenshot({ path: `${OUT}/8-iso-45.png` });
// The same room with the game's own camera, to compare.
await page.evaluate(() => {
  const client = window.__antiVoid.screen.get().session.client;
  const { camera: _c, ...rest } = client.state.subspace.ambience;
  client.setAmbience(rest);
});
await sleep(2000);
await page.screenshot({ path: `${OUT}/9-normal.png` });
// Isometry with the walls facing the camera stepped aside (the player's «front» fade), to compare.
await page.evaluate(async () => {
  const client = window.__antiVoid.screen.get().session.client;
  client.setAmbience({ ...client.state.subspace.ambience, camera: { mode: 'iso' } });
  const wf = await import('/src/game/camera/wallFade.ts');
  wf.setWallFade({ mode: 'front', opacity: 0.08 });
});
await sleep(2500);
await page.screenshot({ path: `${OUT}/10-iso-front.png` });
await page.evaluate(async () => (await import('/src/game/camera/wallFade.ts')).setWallFade({ mode: 'blocking', opacity: 0.08 }));

check(errors.length === 0, `no errors${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

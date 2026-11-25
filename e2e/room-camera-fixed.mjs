// Room camera, step 3: «Камера → фиксированная». «Взять с вида» takes the editor's view, «Предпросмотр»
// glides the editor's camera there and back, in the game the camera stands still while the Матия walks
// (or follows her with «Следить за Матией»).
// Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5271
//   BASE=http://127.0.0.1:5271/ GIF=1 node e2e/room-camera-fixed.mjs     then  python e2e/frames2gif.py e2e/out/room-camera-fixed 0.5
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5271/';
const OUT = 'e2e/out/room-camera-fixed';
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

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Камера', `fix${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
const clickText = (text, sel = 'button') => page.evaluate((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), text, sel);
const camera = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.ambience.camera ?? null);
const camPos = () => page.evaluate(() => {
  const p = window.__antiVoid.game.engine.camera.position;
  return { x: p.x, y: p.y, z: p.z, fov: window.__antiVoid.game.engine.camera.fov };
});
const SEC = '.room-camera-form';
const toggle = (label) => page.evaluate((l) => [...document.querySelectorAll('label.toggle')].find((t) => t.textContent.trim() === l)?.querySelector('input')?.click(), label);

await page.evaluate(async () => {
  const sub = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  for (const [x, z] of [[-3, -3], [3, -2], [-2, 3], [4, 4]]) client.createObject(sub.createSpatialObject('Стул', x, z));
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, walls: { ...s.walls, color: '#d8c7a6' }, floor: { ...s.floor, color: '#e6edf1' } });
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
await page.evaluate((s) => document.querySelector(`${s} .dd-btn`)?.click(), SEC);
await sleep(400);
await clickText('Фиксированная', '[role="option"]');
await sleep(900);
for (const l of ['Предпросмотр', 'Взять с вида', 'Поворот', 'Наклон', 'Расстояние, м', 'Угол обзора', 'Следить за Матией', 'Смотрит на', 'Самое близкое', 'Первое лицо']) {
  check(await page.evaluate((s, l) => document.querySelector(s)?.textContent.includes(l), SEC, l), `field «${l}»`);
}
await page.evaluate(() => document.activeElement?.blur());
await page.evaluate((s) => document.querySelector(s)?.scrollIntoView(), SEC);
await sleep(300);
await (await page.$(SEC)).screenshot({ path: `${OUT}/1-fields.png` });

// The author turns the editor's camera to a low corner view and takes it.
await page.evaluate(() => {
  const c = window.__antiVoid.game.cameraCtl;
  c.faceYaw(-2.4);
  c.lookAt(-1, 1, 1);
  for (let i = 0; i < 3; i++) c.zoom(-1);
});
await sleep(1500);
await page.screenshot({ path: `${OUT}/2-editor-view.png` });
await clickText('Взять с вида');
await sleep(900);
const taken = await camera();
log('  taken:', JSON.stringify(taken));
check(taken?.mode === 'fixed' && Math.abs(taken.yaw - -138) <= 2 && taken.distance > 3 && taken.look, 'the view is taken: angle, distance, point');

// Somewhere else, then «Предпросмотр» comes back to it.
await page.evaluate(() => window.__antiVoid.game.cameraCtl.faceYaw(0.8));
await sleep(1200);
const away = await camPos();
await film('preview', async () => {
  await toggle('Предпросмотр');
  await sleep(1800);
});
check(await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Взять с вида')?.disabled), '«Взять с вида» rests while previewing');
const shown = await camPos();
await page.screenshot({ path: `${OUT}/3-preview.png` });
await toggle('Предпросмотр');
await sleep(1500);
const back = await camPos();
check(Math.hypot(back.x - away.x, back.z - away.z) < 0.1, 'preview off gives the editor its own view back');

await film('to-game', async () => {
  await clickText('Готово');
  await sleep(2000);
});
const inGame = await camPos();
check(Math.hypot(inGame.x - shown.x, inGame.z - shown.z, inGame.y - shown.y) < 0.2, `the game shows the same view as the preview (${inGame.x.toFixed(1)},${inGame.z.toFixed(1)})`);
await page.screenshot({ path: `${OUT}/4-game.png` });
await film('walk', async () => {
  await page.keyboard.down('KeyW');
  await sleep(1500);
  await page.keyboard.up('KeyW');
  await sleep(500);
});
const afterWalk = await camPos();
check(Math.hypot(afterWalk.x - inGame.x, afterWalk.z - inGame.z) < 0.05, 'the camera stands still while the Матия walks');
await page.screenshot({ path: `${OUT}/5-walked.png` });
await page.mouse.move(683, 430);
await page.mouse.wheel({ deltaY: -300 });
await sleep(1200);
const zoomed = await camPos();
check(zoomed.fov < inGame.fov - 1 && Math.hypot(zoomed.x - inGame.x, zoomed.z - inGame.z) < 0.05, `the wheel narrows the lens: ${inGame.fov.toFixed(1)}° → ${zoomed.fov.toFixed(1)}°`);

// «Следить за Матией»: the camera goes along.
await page.evaluate(() => {
  const client = window.__antiVoid.screen.get().session.client;
  const a = client.state.subspace.ambience;
  client.setAmbience({ ...a, camera: { ...a.camera, follow: true } });
});
await sleep(1500);
const f0 = await camPos();
await film('follow', async () => {
  await page.keyboard.down('KeyD');
  await sleep(1300);
  await page.keyboard.up('KeyD');
  await sleep(800);
});
const f1 = await camPos();
check(Math.hypot(f1.x - f0.x, f1.z - f0.z) > 1, 'with «Следить за Матией» the camera goes along');
await page.screenshot({ path: `${OUT}/6-follow.png` });

check(errors.length === 0, `no errors${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

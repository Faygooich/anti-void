// Room camera, step 4: «Камера → сбоку» and «сверху». Сбоку: flat, nearly level, square at a wall, the
// camera follows the Матия left and right only. Сверху: flat, steep, north at the top.
// Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5271
//   BASE=http://127.0.0.1:5271/ GIF=1 node e2e/room-camera-flat.mjs     then  python e2e/frames2gif.py e2e/out/room-camera-flat 0.5
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5271/';
const OUT = 'e2e/out/room-camera-flat';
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
  await a.createSubspace('Камера', `flat${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
const clickText = (text, sel = 'button') => page.evaluate((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), text, sel);
const camera = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.ambience.camera ?? null);
const camPos = () => page.evaluate(() => {
  const g = window.__antiVoid.game;
  const p = g.engine.camera.position;
  return { x: p.x, y: p.y, z: p.z, fov: g.engine.camera.fov, rx: g.engine.camera.rotation.x, yaw: g.cameraCtl.viewYaw, fx: g.cameraCtl.focus.x, fz: g.cameraCtl.focus.z };
});
const SEC = '.room-camera-form';

await page.evaluate(async () => {
  const sub = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  for (const [x, z] of [[-3, -3], [3, -2], [-2, 3], [4, 4], [0, -4]]) client.createObject(sub.createSpatialObject('Стул', x, z));
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, walls: { ...s.walls, color: '#d8c7a6' }, floor: { ...s.floor, color: '#e6edf1' } });
  await new Promise((r) => setTimeout(r, 600));
});
log('  screen:', await page.evaluate(() => window.__antiVoid.screen.get().name), await page.evaluate(() => [...document.querySelectorAll('.dialog')].map((d) => d.textContent.slice(0, 120)).join(' | ')));
await page.waitForFunction(() => window.__antiVoid.game, { timeout: 30000 });
await page.evaluate(() => window.__antiVoid.game.enterEditor());
await sleep(1000);
await page.evaluate(() => document.querySelector('button[aria-label="Назад"]')?.click());
await sleep(400);
await clickText('Комната');
await sleep(500);
await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.trim() === 'Камера')?.click());
await sleep(500);
const pickMode = async (label) => {
  await page.evaluate((s) => document.querySelector(`${s} .dd-btn`)?.click(), SEC);
  await sleep(400);
  await clickText(label, '[role="option"]');
  await sleep(900);
};
await pickMode('Сбоку');
for (const l of ['Сторона', 'Наклон', 'Игроки поворачивают', 'Самое близкое', 'Первое лицо']) {
  check(await page.evaluate((s, l) => document.querySelector(s)?.textContent.includes(l), SEC, l), `сбоку: field «${l}»`);
}
check(await page.evaluate((s) => [...document.querySelectorAll(`${s} input[type="range"]`)].some((i) => i.value === '10'), SEC), 'сбоку: «Наклон» starts at 10°');
await page.evaluate(() => document.activeElement?.blur());
await page.evaluate((s) => document.querySelector(s)?.scrollIntoView(), SEC);
await sleep(300);
await (await page.$(SEC)).screenshot({ path: `${OUT}/1-side-fields.png` });
check((await camera())?.mode === 'side', 'the room keeps «сбоку»');

await film('side-in', async () => {
  await clickText('Готово');
  await sleep(2200);
});
const s0 = await camPos();
check(s0.fov < 2 && Math.abs(s0.yaw) < 0.02 && Math.abs(s0.rx + 10 * Math.PI / 180) < 0.02, `сбоку: flat, square at the north wall, 10° (fov ${s0.fov.toFixed(1)}, yaw ${s0.yaw.toFixed(2)})`);
await page.screenshot({ path: `${OUT}/2-side.png` });
await film('side-walk', async () => {
  await page.keyboard.down('KeyD');
  await sleep(1300);
  await page.keyboard.up('KeyD');
  await sleep(400);
  await page.keyboard.down('KeyW');
  await sleep(1300);
  await page.keyboard.up('KeyW');
  await sleep(700);
});
const s1 = await camPos();
check(s1.fx - s0.fx > 1, `сбоку: the camera goes right with the Матия (${s0.fx.toFixed(1)} → ${s1.fx.toFixed(1)})`);
check(Math.abs(s1.fz - s0.fz) < 0.05, 'сбоку: walking into the room does not move the camera in depth');
await page.screenshot({ path: `${OUT}/3-side-walked.png` });
await film('side-turn', async () => {
  await page.keyboard.press('KeyZ');
  await sleep(1800);
});
const s2 = await camPos();
check(Math.abs(s2.yaw - Math.PI / 2) < 0.03, `сбоку: a turn key turns a quarter onto the next wall (${s2.yaw.toFixed(2)})`);
await page.screenshot({ path: `${OUT}/4-side-turned.png` });

// «Сверху».
await page.evaluate(() => {
  const client = window.__antiVoid.screen.get().session.client;
  client.setAmbience({ ...client.state.subspace.ambience, camera: { mode: 'top' } });
});
await film('top-in', async () => {
  await sleep(2200);
});
const t0 = await camPos();
check(t0.fov < 2 && Math.abs(t0.rx + 75 * Math.PI / 180) < 0.02, `сверху: flat, 75° down (fov ${t0.fov.toFixed(1)})`);
check(Math.abs(Math.atan2(Math.sin(t0.yaw), Math.cos(t0.yaw))) < 0.03, 'сверху: north at the top');
await page.screenshot({ path: `${OUT}/5-top.png` });
await film('top-walk', async () => {
  await page.keyboard.down('KeyA');
  await sleep(1200);
  await page.keyboard.up('KeyA');
  await page.keyboard.down('KeyS');
  await sleep(1200);
  await page.keyboard.up('KeyS');
  await sleep(600);
});
await page.screenshot({ path: `${OUT}/6-top-walked.png` });

check(errors.length === 0, `no errors${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

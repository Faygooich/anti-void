// Room camera, step 5: «Камера → свободная». The Матия walks as usual, the camera stays where the
// player slides it (right/middle drag or Shift + drag, two fingers on a phone), «К Матии» (button or F)
// brings it back.
// Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5271
//   BASE=http://127.0.0.1:5271/ GIF=1 node e2e/room-camera-free.mjs     then  python e2e/frames2gif.py e2e/out/room-camera-free 0.5
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5271/';
const OUT = 'e2e/out/room-camera-free';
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
  await a.createSubspace('Камера', `free${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
const clickText = (text, sel = 'button') => page.evaluate((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), text, sel);
const hasButton = (text) => page.evaluate((t) => [...document.querySelectorAll('button')].some((b) => b.textContent.trim().endsWith(t)), text);
const state = () => page.evaluate(() => {
  const g = window.__antiVoid.game;
  const f = g.cameraCtl.focus;
  return { fx: f.x, fz: f.z, px: g.player.x, pz: g.player.z };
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
await page.waitForFunction(() => window.__antiVoid.game, { timeout: 30000 });
check(!(await hasButton('К Матии')), 'no «К Матии» under the usual camera');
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
await clickText('Свободная', '[role="option"]');
await sleep(900);
check((await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.ambience.camera))?.mode === 'free', 'the room keeps «свободная»');
await clickText('Готово');
await sleep(2000);
check(await hasButton('К Матии'), '«К Матии» in the bottom row');
await page.screenshot({ path: `${OUT}/1-game.png` });

const s0 = await state();
await film('walk-away', async () => {
  await page.keyboard.down('KeyD');
  await sleep(1500);
  await page.keyboard.up('KeyD');
  await sleep(600);
});
const s1 = await state();
check(s1.px - s0.px > 1 && Math.hypot(s1.fx - s0.fx, s1.fz - s0.fz) < 0.05, 'the Матия walks off, the camera stays');

await film('slide', async () => {
  await page.mouse.move(500, 450);
  await page.mouse.down({ button: 'right' });
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(500 - i * 25, 450 + i * 6);
    await sleep(40);
  }
  await page.mouse.up({ button: 'right' });
  await sleep(900);
});
const s2 = await state();
check(Math.hypot(s2.fx - s1.fx, s2.fz - s1.fz) > 0.5, `a right drag slides the view (${s1.fx.toFixed(1)},${s1.fz.toFixed(1)} → ${s2.fx.toFixed(1)},${s2.fz.toFixed(1)})`);
await page.screenshot({ path: `${OUT}/2-slid.png` });

await film('to-matia', async () => {
  await page.keyboard.press('KeyF');
  await sleep(1800);
});
const s3 = await state();
check(Math.hypot(s3.fx - s3.px, s3.fz - s3.pz) < 0.15, 'F brings the camera back over the Матия');
await page.screenshot({ path: `${OUT}/3-back.png` });

// The button too, after sliding off again.
await page.mouse.move(700, 450);
await page.mouse.down({ button: 'middle' });
for (let i = 1; i <= 10; i++) {
  await page.mouse.move(700 + i * 25, 450);
  await sleep(40);
}
await page.mouse.up({ button: 'middle' });
await sleep(800);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().endsWith('К Матии'))?.click());
await sleep(1800);
const s4 = await state();
check(Math.hypot(s4.fx - s4.px, s4.fz - s4.pz) < 0.15, 'the button brings it back too');

check(errors.length === 0, `no errors${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

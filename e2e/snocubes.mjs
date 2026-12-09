// Lowerspace's snocubes: down through the void, then frames by a small, a middle and a huge cube, and a
// ride through one (walked into, it carries the Матия through at its own slow pace). Shader errors fail it.
//   PORT=8150 DATA_DIR=<dir> node <server bundle>  and  DEV_API=http://127.0.0.1:8150 npx vite --port 5250
//   BASE=http://127.0.0.1:5250/ node e2e/snocubes.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5250/';
const OUT = 'e2e/out/snocubes';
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

const suffix = Math.random().toString(36).slice(2, 6);
const name = `cube${suffix}`;
const PASSWORD = 'secret-pass-1';
const reg = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password: PASSWORD }) });
if (!reg.ok) throw new Error(`register: ${reg.status}`);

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
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(300000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
const bad = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, PASSWORD);
if (bad) throw new Error(`login: ${JSON.stringify(bad)}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 40000 });
await page.evaluate(async (n) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: n }, { kind: 'home' });
  await a.createSubspace('Пустота', `oo${Math.random().toString(36).slice(2, 8)}`, null);
}, name);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 40000 });
await sleep(2500);
// The tutorial offer would sit over the screen.
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await sleep(600);

await page.evaluate(() => window.__antiVoid.game.player.teleportFree(6 + 161, 0));
await page.waitForFunction(() => window.__antiVoid.game?.lower, { timeout: 20000 });
await sleep(4000);
check(await page.evaluate(() => !!window.__antiVoid.game.snocubes), 'snocubes are there in Lowerspace');

const cubes = JSON.parse(await page.evaluate(() => JSON.stringify(window.__antiVoid.game.snocubes.cubes)));
const size = (c) => Math.max(c.w, c.h, c.d);
log(`${cubes.length} cubes round the player`);
check(cubes.length > 3, 'a few cubes within sight');

/** Whether a point is inside a cube (the game's insideSnocube). */
const inside = (c, x, y, z, m = 0) => {
  const dx = x - c.x;
  const dz = z - c.z;
  const lx = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw);
  const lz = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
  return Math.abs(lx) <= c.w / 2 + m && Math.abs(lz) <= c.d / 2 + m && Math.abs(y - c.y) <= c.h / 2 + m;
};
/** The camera's way on the level, from the Матия. */
const toCamera = () =>
  page.evaluate(() => {
    const g = window.__antiVoid.game;
    const cam = g.engine.camera.position;
    const l = Math.hypot(cam.x - g.player.x, cam.z - g.player.z) || 1;
    return { x: (cam.x - g.player.x) / l, z: (cam.z - g.player.z) / l };
  });
/** Stands the Матия just outside the cube on the camera's side (the cube behind her), `gap` metres off it. */
async function before(c, gap) {
  const d = await toCamera();
  let a = 0;
  while (inside(c, c.x + d.x * a, Math.min(c.y, 0.9), c.z + d.z * a, 0.5)) a += 0.1;
  await page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x, z), c.x + d.x * (a + gap), c.z + d.z * (a + gap));
}
async function frame(c, file, zoomOut = 0) {
  await before(c, 1.5);
  await page.evaluate((n) => {
    for (let i = 0; i < n; i++) window.__antiVoid.game.cameraCtl.zoom(1);
  }, zoomOut);
  await sleep(2000);
  await page.screenshot({ path: `${OUT}/${file}.png` });
  log('frame', file, JSON.stringify({ w: c.w.toFixed(1), h: c.h.toFixed(1), d: c.d.toFixed(1), bottom: (c.y - c.h / 2).toFixed(1) }));
}

const small = cubes.find((c) => size(c) < 3 && c.y - c.h / 2 < 2);
const middle = cubes.find((c) => size(c) > 5 && size(c) < 16 && c.y - c.h / 2 === 0);
const huge = cubes.find((c) => size(c) > 20);
const high = cubes.find((c) => c.y - c.h / 2 > 5 && c.y - c.h / 2 < 14);
if (small) await frame(small, '1-small');
if (middle) await frame(middle, '2-middle', 6);
if (high) await frame(high, '3-high', 12);
if (huge) await frame(huge, '4-huge', 12);

const ride = middle ?? cubes.find((c) => c.y - c.h / 2 === 0);
if (ride) {
  log('walking into a cube');
  await before(ride, 1);
  await sleep(600);
  // Away from the camera, into the cube behind her.
  await page.evaluate(() => window.__antiVoid.game.setStick({ x: 0, z: -1, run: false }));
  await page.waitForFunction(() => !!window.__antiVoid.game.player.carry, { timeout: 5000 }).catch(() => undefined);
  await page.evaluate(() => window.__antiVoid.game.setStick(null));
  const at = () => page.evaluate(() => ({ x: window.__antiVoid.game.player.x, z: window.__antiVoid.game.player.z, carry: !!window.__antiVoid.game.player.carry, t: performance.now() }));
  await sleep(300);
  const a = await at();
  await sleep(700);
  await page.screenshot({ path: `${OUT}/5-inside.png` });
  const b = await at();
  const speed = Math.hypot(b.x - a.x, b.z - a.z) / ((b.t - a.t) / 1000);
  log('ride', JSON.stringify({ a, b, speed: speed.toFixed(2) }));
  check(a.carry && b.carry, 'walked in, she is carried on without a key pressed');
  check(speed > 2.2 && speed < 2.8, `at about 2.5 m/s (${speed.toFixed(2)})`);
  await page.waitForFunction(() => !window.__antiVoid.game.player.carry, { timeout: 30000 });
  await sleep(1500);
  await page.screenshot({ path: `${OUT}/6-out.png` });
  check(true, 'and let go on the other side');
}

check(errors.length === 0, `no page or shader errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

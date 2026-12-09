// Step 3 of «Размер»: walking in a room drawn from cells, in the real game on a real server.
// - every cell of an L room is the room: no dark, no grey, the music whole (out-of-bounds is off);
// - its cut-out corner and past its outer walls are the void, as before;
// - the walls of the cut-out stop the Матия and she slides along them;
// - with the ceiling taken away she jumps through where it was, and still cannot get over a wall;
// - a cell taken away under her puts her on the nearest floor.
// Server edition (the Pages edition has no void effects):
//   PORT=8161 DATA_DIR=<empty dir> node <server bundle>   and   DEV_API=http://127.0.0.1:8161 npx vite --port 5263
//   BASE=http://127.0.0.1:5263/ GIF=1 node e2e/room-shape-walk.mjs      then  python e2e/frames2gif.py e2e/out/room-shape-walk 0.5
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5263/';
const OUT = 'e2e/out/room-shape-walk';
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

const name = `sh${Math.random().toString(36).slice(2, 7)}`;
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
  await a.createSubspace('Г', `g${Math.random().toString(36).slice(2, 8)}`, null);
}, name);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 40000 });
await sleep(2500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
await sleep(600);

// The L: a 4×4 square (x, z -12..12) without its north-east 2×2 (x 0..12, z -12..0).
const room = await page.evaluate(async () => {
  const m = await import('/src/model/roomShape.ts');
  let cells = Array.from({ length: m.GRID }, () => 0);
  ['##..', '##..', '####', '####'].forEach((row, i) => [...row].forEach((ch, j) => ch === '#' && (cells = m.withCell(cells, 4 + j, 4 + i, true))));
  const client = window.__antiVoid.screen.get().session.client;
  client.updateRoom(client.state.subspace.name, m.roomFromCells(cells, 4.5));
  await new Promise((r) => setTimeout(r, 1500));
  return client.state.subspace.room;
});
log('room', JSON.stringify(room));
check(room.cells?.length === 12 && room.width === 24, 'the server took the L (72 m schema, cells kept)');

/** Puts the Матия at (x, z) and reads what the void does there. */
async function oobAt(x, z) {
  const right = await page.evaluate(async (x, z) => {
    const g = window.__antiVoid.game;
    g.player.teleportFree(x, z);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { x: g.player.x, z: g.player.z };
  }, x, z);
  await sleep(900);
  return page.evaluate((right) => {
    const g = window.__antiVoid.game;
    return { distance: g.oob.distance, dark: g.engine.voidFx.dark, saturation: g.engine.voidFx.saturation, duck: g.music.duck, x: g.player.x, z: g.player.z, right };
  }, right);
}
log('out-of-bounds by the floor plan');
for (const [x, z, what] of [
  [-10, -10, 'the far north-west cell'],
  [-10, 10, 'the south-west cell'],
  [10, 10, 'the far south-east cell'],
  [10, 1, 'the cell just south of the cut-out'],
  [0, 0, 'the inside of the elbow'],
]) {
  const r = await oobAt(x, z);
  check(r.distance === 0 && r.dark === 0 && r.saturation === 1 && r.duck === 1, `${what} (${x}, ${z}) is the room: ${JSON.stringify(r)}`);
}
const cut = await oobAt(6, -6);
check(cut.distance > 5 && cut.saturation < 1 && cut.duck < 1, `the cut-out corner (6, -6) is the void (colour and music going): ${JSON.stringify(cut)}`);
const past = await oobAt(22, 6);
check(past.distance > 9 && past.dark > 0, `past the east wall (22, 6) is the void, darkening: ${JSON.stringify(past)}`);
await page.screenshot({ path: `${OUT}/oob-cut-out.png` });

// Walking: a camera from the south-east, above.
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-6, -6));
await sleep(800);
async function film(nameOf, fn) {
  const dir = `${OUT}/frames/${nameOf}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const gif = process.env.GIF === '1';
  const loop = (async () => {
    while (on) {
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
      times.push(Date.now());
      if (!gif) break;
    }
  })();
  await fn();
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', nameOf, times.length, 'frames');
}
const hold = async (keys, ms) => {
  for (const k of keys) await page.keyboard.down(k);
  await sleep(ms);
  for (const k of keys) await page.keyboard.up(k);
};
/** Screen-relative keys: with the camera turned to yaw 0, D walks east (+x), W north (-z). */
await page.evaluate(async () => {
  const cam = window.__antiVoid.game.cameraCtl;
  cam.yaw.target = 0;
  cam.yaw.value = 0;
  cam.pitch.target = 1.0;
  cam.userDistance = 24;
  cam.distance.target = 24;
  // Coloured walls and floor, so the film reads.
  const client = window.__antiVoid.screen.get().session.client;
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, walls: { ...s.walls, color: '#cdb892' }, floor: { ...s.floor, color: '#e6edf1' } });
  await new Promise((r) => setTimeout(r, 800));
});
await sleep(800);
await film('1-into-the-cut-out-wall', async () => {
  await hold(['KeyD'], 3500); // east along z -6: the cut-out's west wall at x 0
  await hold(['KeyS', 'KeyD'], 5000); // south-east: slides down the wall, round the elbow
  await hold(['KeyD'], 2500); // east along the cut-out's south wall
});
const after = await page.evaluate(() => ({ x: window.__antiVoid.game.player.x, z: window.__antiVoid.game.player.z }));
log('after the walk', JSON.stringify(after));
check(after.z > 0, 'she went round the elbow and never into the cut-out');
const stop = await page.evaluate(async () => {
  const g = window.__antiVoid.game;
  g.player.teleportFree(-6, -6);
  await new Promise((r) => setTimeout(r, 300));
  return null;
});
void stop;
await hold(['KeyD'], 3000);
const atWall = await page.evaluate(() => window.__antiVoid.game.player.x);
check(Math.abs(atWall - -0.35) < 0.06, `walking east from (-6, -6) stops at the cut-out's wall (x ${atWall.toFixed(3)})`);

// The ceiling taken away: jumps go up past where it was; the walls still hold her.
const ceiling = async () =>
  page.evaluate(async () => {
    const g = window.__antiVoid.game;
    g.player.teleportFree(-1, -6);
    await new Promise((r) => setTimeout(r, 300));
    // As if lifted onto a tower 20 m high: after one frame, is she still up there?
    g.player.y = 20;
    g.player.vy = 0;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { top: g.player.y, ceilingOpen: g.player.ceilingOpen };
  });
const closed = await ceiling();
check(closed.top < 4.5, `with the ceiling she is held under it (${closed.top.toFixed(2)} m)`);
await page.evaluate(async () => {
  const client = window.__antiVoid.screen.get().session.client;
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, removed: ['ceiling'] });
  await new Promise((r) => setTimeout(r, 1200));
});
const open = await ceiling();
check(open.ceilingOpen && open.top > 15, `the ceiling taken away: nothing holds her up there (${open.top.toFixed(2)} m)`);
// High above the walls she walks east into the cut-out's wall: it still stops her.
await page.evaluate(() => {
  const g = window.__antiVoid.game;
  g.player.y = 25;
  g.player.vy = 0;
});
await hold(['KeyD'], 1500);
const highX = await page.evaluate(() => window.__antiVoid.game.player.x);
check(highX < 0, `up above the walls the wall still stops her (x ${highX.toFixed(3)})`);
await sleep(3000);

// A cell taken away under her: onto the nearest floor, not into the void.
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(10, 10));
await sleep(600);
await page.evaluate(async () => {
  const m = await import('/src/model/roomShape.ts');
  const client = window.__antiVoid.screen.get().session.client;
  let cells = Array.from({ length: m.GRID }, () => 0);
  ['##', '##', '##', '##'].forEach((row, i) => [...row].forEach((ch, j) => ch === '#' && (cells = m.withCell(cells, 4 + j, 4 + i, true))));
  client.updateRoom(client.state.subspace.name, m.roomFromCells(cells, 4.5));
  await new Promise((r) => setTimeout(r, 1500));
});
const moved = await page.evaluate(() => ({ x: window.__antiVoid.game.player.x, z: window.__antiVoid.game.player.z, dark: window.__antiVoid.game.engine.voidFx.dark }));
check(moved.x <= 0 && moved.dark === 0, `her cell gone, she stands on the nearest floor: ${JSON.stringify(moved)}`);

log('errors', errors.length ? errors.join('\n') : 'none');
log(failures ? `${failures} FAILED` : 'all ok');
await browser.close();
process.exitCode = failures ? 1 : 0;

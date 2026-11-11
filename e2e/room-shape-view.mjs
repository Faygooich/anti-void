// How rooms drawn from cells look (step 2 of «Размер»): L, T and ring rooms from above and from inside,
// walls with a striped picture (does the pattern run on over the parts?), the floor's corner shade,
// and a plain old room (no cells) to compare with the code before the change. Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5261
//   BASE=http://127.0.0.1:5261/ TAG=after node e2e/room-shape-view.mjs     ONLY_OLD=1 for the old-code run
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5261/';
const TAG = process.env.TAG ?? 'after';
const ONLY_OLD = process.env.ONLY_OLD === '1';
const OUT = 'e2e/out/room-shape';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
await page.setViewport({ width: 1366, height: 768 });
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
  await a.createSubspace('Форма', `sh${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

// A striped wall picture (numbers show where each tile starts) and a checker floor.
await page.evaluate(async () => {
  const store = window.__antiVoid.persistence.assets;
  const make = async (w, h, draw, name) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await store.importFile(new File([blob], name, { type: 'image/png' }), name, 'image')).id;
  };
  const stripes = await make(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#efe6d2';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#b9a27a';
      g.fillRect(0, 0, w / 2, h);
      g.fillStyle = '#5a4a32';
      g.font = 'bold 90px sans-serif';
      g.fillText('▶', 30, 160);
    },
    'stripes.png',
  );
  const checker = await make(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#e8eef2';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#c6d3dc';
      g.fillRect(0, 0, w / 2, h / 2);
      g.fillRect(w / 2, h / 2, w / 2, h / 2);
    },
    'checker.png',
  );
  const client = window.__antiVoid.screen.get().session.client;
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, walls: { ...s.walls, texture: stripes, repeat: 4 }, floor: { ...s.floor, texture: checker, repeat: 6 } });
  await new Promise((r) => setTimeout(r, 1500));
});

/** Sets the room: `rows` = pictures of the cells ('#'), first row at grid row r0, first column at c0; or a plain room. */
const setRoom = (spec) =>
  page.evaluate(async (spec) => {
    const client = window.__antiVoid.screen.get().session.client;
    let room;
    if (spec.plain) room = spec.plain;
    else {
      const m = await import('/src/model/roomShape.ts');
      let cells = Array.from({ length: m.GRID }, () => 0);
      spec.rows.forEach((row, i) => [...row].forEach((ch, j) => ch === '#' && (cells = m.withCell(cells, spec.c0 + j, spec.r0 + i, true))));
      room = m.roomFromCells(cells, spec.height ?? 4.5);
    }
    client.updateRoom(client.state.subspace.name, room);
    await new Promise((r) => setTimeout(r, 1500));
    return client.state.subspace.room;
  }, spec);

/** The camera: `over` the room's middle, looking down at `pitch`, `dist` metres away, turned `yaw`. */
const view = (v) =>
  page.evaluate(async (v) => {
    const g = window.__antiVoid.game;
    const cam = g.cameraCtl;
    cam.enterEditor({ x: v.x, z: v.z });
    cam.distance.target = v.dist;
    cam.distance.value = v.dist;
    cam.pitch.target = v.pitch;
    cam.yaw.target = v.yaw;
    g.player.teleportFree?.(v.px ?? v.x, v.pz ?? v.z);
    await new Promise((r) => setTimeout(r, 2200));
  }, v);

const shot = async (name) => {
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${TAG}-${name}.png` });
  log('shot', name);
};

// A plain old room made by hand before the grid (like @subtale): must look exactly as before.
await setRoom({ plain: { width: 30, depth: 24, height: 6 } });
await view({ x: 0, z: 0, dist: 60, pitch: 0.9, yaw: Math.PI / 4 });
await shot('legacy-30x24-above');
await view({ x: -4, z: 4, dist: 16, pitch: 0.35, yaw: Math.PI / 4 });
await shot('legacy-30x24-inside');
// The usual room.
await setRoom({ plain: { width: 12, depth: 12, height: 4.5 } });
await view({ x: 0, z: 0, dist: 26, pitch: 0.75, yaw: Math.PI / 4 });
await shot('usual-12x12');

if (!ONLY_OLD) {
  // L: a 4×4 square without its north-east 2×2.
  const L = await setRoom({ rows: ['##..', '##..', '####', '####'], c0: 4, r0: 4 });
  log('L room', JSON.stringify(L));
  await view({ x: -6, z: -6, dist: 62, pitch: 1.0, yaw: Math.PI / 4 });
  await shot('L-above');
  await view({ x: -2, z: 4, dist: 18, pitch: 0.3, yaw: Math.PI * 0.85 });
  await shot('L-inside-corner');
  // T.
  await setRoom({ rows: ['######', '..##..', '..##..', '..##..'], c0: 3, r0: 4 });
  await view({ x: 0, z: -4, dist: 70, pitch: 1.0, yaw: Math.PI / 4 });
  await shot('T-above');
  await view({ x: 0, z: 8, dist: 16, pitch: 0.25, yaw: 0 });
  await shot('T-inside-stem');
  // A ring: a 4×4 with its middle 2×2 taken out.
  await setRoom({ rows: ['####', '#..#', '#..#', '####'], c0: 4, r0: 4 });
  await view({ x: 0, z: 0, dist: 62, pitch: 1.05, yaw: Math.PI / 4, px: -9, pz: 9 });
  await shot('ring-above');
  await view({ x: -9, z: 9, dist: 18, pitch: 0.3, yaw: Math.PI / 4 });
  await shot('ring-inside');
  // The ceiling taken away and corner shade of the floor of the L seen from above.
  await setRoom({ rows: ['##..', '##..', '####', '####'], c0: 4, r0: 4 });
  await page.evaluate(async () => {
    const client = window.__antiVoid.screen.get().session.client;
    const s = client.state.subspace.surfaces;
    client.setSurfaces({ ...s, walls: { ...s.walls, texture: null }, floor: { ...s.floor, texture: null }, removed: ['ceiling'] });
    await new Promise((r) => setTimeout(r, 1500));
  });
  await view({ x: -6, z: -6, dist: 48, pitch: 1.2, yaw: Math.PI / 4 });
  await shot('L-plain-above-no-ceiling');
  // The biggest room.
  await setRoom({ rows: Array(12).fill('############'), c0: 0, r0: 0, height: 8 });
  await view({ x: 0, z: 0, dist: 150, pitch: 0.9, yaw: Math.PI / 4 });
  await shot('max-72x72');
}

log('errors', errors.length ? errors.join('\n') : 'none');
await browser.close();

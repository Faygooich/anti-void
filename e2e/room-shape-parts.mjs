// Step 4 of «Размер»: posters on the parts of a wall. In an L room the north side has two parts (the
// room's north wall and the cut-out's south side), and so has the east side. The «Место» tab shows
// «Часть: 2 из 2» for a poster on the second one, switching the part moves it there, and «Разместить
// кликом» on a wall picks the side and the part by itself. Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5261
//   BASE=http://127.0.0.1:5261/ node e2e/room-shape-parts.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5261/';
const OUT = 'e2e/out/room-shape-parts';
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
await page.setViewport({ width: 1366, height: 820 });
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
  await a.createSubspace('Части', `pt${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());

// The L, coloured walls, and a red sign on the north side's second part (the cut-out's south side, z 0, x 0..12).
const id = await page.evaluate(async () => {
  const m = await import('/src/model/roomShape.ts');
  const sub = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  let cells = Array.from({ length: m.GRID }, () => 0);
  ['##..', '##..', '####', '####'].forEach((row, i) => [...row].forEach((ch, j) => ch === '#' && (cells = m.withCell(cells, 4 + j, 4 + i, true))));
  client.updateRoom(client.state.subspace.name, m.roomFromCells(cells, 4.5));
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, walls: { ...s.walls, color: '#d8c7a6' }, floor: { ...s.floor, color: '#e6edf1' } });
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#c0392b';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#fff';
  g.font = 'bold 120px sans-serif';
  g.fillText('!', 100, 175);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const asset = (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'sign.png', { type: 'image/png' }), 'sign.png', 'image')).id;
  const o = sub.createWallObject('Знак', 'north', 0, 1.9);
  o.part = 1;
  o.sprite = { ...o.sprite, assetId: asset, frameWidth: 256, frameHeight: 256, frameCount: 1 };
  o.size = { w: 1.2, h: 1.2 };
  client.createObject(o);
  await new Promise((r) => setTimeout(r, 1200));
  return o.id;
});

const world = () =>
  page.evaluate(async (id) => {
    const w = await import('/src/model/walls.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const o = client.state.subspace.objects.find((x) => x.id === id);
    const p = w.surfacePoint(w.objectFrame(o, client.state.subspace.room), o.local.x, o.local.y);
    return { wallId: o.wallId, part: o.part ?? 0, local: o.local, world: { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) } };
  }, id);
const before = await world();
log('sign', JSON.stringify(before));
check(before.world.x === 6 && before.world.z === 0, 'the sign hangs in the middle of the cut-out’s south side (6, 0)');

// The editor, «Полный», the sign picked, «Место».
await page.evaluate((id) => {
  const g = window.__antiVoid.game;
  g.enterEditor();
  g.select(id);
}, id);
await sleep(1200);
const clickText = (text, sel = 'button') => page.evaluate((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), text, sel);
await clickText('Полный');
await sleep(400);
await clickText('Место');
await sleep(600);
// A camera from the south-west, so the sign and the cut-out are in sight.
const view = (v) =>
  page.evaluate(async (v) => {
    const cam = window.__antiVoid.game.cameraCtl;
    cam.locked = false;
    cam.lookAt(v.x, 1.2, v.z);
    cam.distance.target = v.dist;
    cam.pitch.target = v.pitch;
    cam.yaw.target = v.yaw;
    await new Promise((r) => setTimeout(r, 1800));
  }, v);
await view({ x: 3, z: 4, dist: 22, pitch: 0.55, yaw: Math.PI * 0.12 });
const fields = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('label.field')].map((f) => [f.querySelector('.field-label, span')?.textContent.trim(), f.querySelector('.dd-btn')?.textContent.trim()]).filter((r) => r[1]),
  );
const f1 = await fields();
log('fields', JSON.stringify(f1));
check(f1.some(([l, v]) => l?.startsWith('Часть') && v === '2 из 2'), 'the «Место» tab shows «Часть: 2 из 2»');
await page.screenshot({ path: `${OUT}/1-part-2-of-2.png` });

// Switch the part to «1 из 2»: the sign goes to the room's north wall (z -12), as near as it gets.
await page.evaluate(() => {
  const f = [...document.querySelectorAll('label.field')].find((x) => x.textContent.trim().startsWith('Часть'));
  f.querySelector('.dd-btn').click();
});
await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('.dd-pop [role="option"]')].find((o) => o.textContent.trim() === '1 из 2')?.click());
await sleep(1000);
const after = await world();
log('sign', JSON.stringify(after));
check(after.part === 0 && after.world.z === -12, 'on «1 из 2» it hangs on the room’s north wall (z -12)');
await view({ x: -3, z: -4, dist: 22, pitch: 0.55, yaw: Math.PI * 0.12 });
await page.screenshot({ path: `${OUT}/2-part-1-of-2.png` });

// «Разместить кликом» on the east side's second part (x 12, z 0..12), seen from the west.
await view({ x: 2, z: 5, dist: 9, pitch: 0.25, yaw: -Math.PI / 2 });
await clickText('Разместить кликом');
await sleep(400);
const at = await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const cam = g.engine.camera;
  const v = new cam.position.constructor(12, 1.6, 5).project(cam);
  const r = g.engine.renderer.domElement.getBoundingClientRect();
  return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
});
await page.mouse.move(at.x, at.y);
await sleep(300);
await page.mouse.click(at.x, at.y);
await sleep(1200);
const clicked = await world();
log('sign', JSON.stringify(clicked));
check(clicked.wallId === 'east' && clicked.part === 1 && Math.abs(clicked.world.x - 12) < 0.01 && Math.abs(clicked.world.z - 5) < 0.3, 'a click on the east side’s second part puts it there, part and all');
const f2 = await fields();
check(f2.some(([l, v]) => l?.startsWith('Часть') && v === '2 из 2') && f2.some(([, v]) => v === 'Правая'), 'the tab then says «Правая», «Часть: 2 из 2»');
await page.screenshot({ path: `${OUT}/3-placed-by-click.png` });

log('errors', errors.length ? errors.join('\n') : 'none');
log(failures ? `${failures} FAILED` : 'all ok');
await browser.close();
process.exitCode = failures ? 1 : 0;

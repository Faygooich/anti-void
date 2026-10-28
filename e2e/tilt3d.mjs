// Three axes of turn for everything: a sprite facing the camera tipped after facing, a poster leaning
// out of its wall, an NPC laid on her side; and the rings in the Simple editor (three for a poster,
// dragged by the mouse, one Ctrl+Z per drag). Screenshots for the author. Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5207
//   BASE=http://127.0.0.1:5207/ node e2e/tilt3d.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5207/';
const OUT = 'e2e/out/tilt3d';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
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
  await a.createSubspace('Наклон', `tl${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

const shot = async (name) => {
  await sleep(500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim() === t || e.getAttribute('aria-label') === t), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => [...document.querySelectorAll(s)].filter((e) => e.textContent.trim() === t || e.getAttribute('aria-label') === t)[0].click(),
    text,
    selector,
  );
  await sleep(500);
};
const obj = (name) => page.evaluate((n) => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === n) ?? null, name);
const onPath = (sel, f) =>
  page.evaluate(
    (s, f) => {
      const el = document.querySelector(s);
      const p = el.getPointAtLength(el.getTotalLength() * f);
      return { x: p.x, y: p.y };
    },
    sel,
    f,
  );
const drag = async (from, to, steps = 10) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await sleep(25);
  }
  await page.mouse.up();
  await sleep(800);
};

// A recognisable picture: an arrow with a stripe, so a lean and a turn can be told apart.
await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#c0532b';
  g.fillRect(20, 20, 216, 216);
  g.fillStyle = '#fff4d8';
  g.beginPath();
  g.moveTo(128, 40);
  g.lineTo(210, 150);
  g.lineTo(150, 150);
  g.lineTo(150, 220);
  g.lineTo(106, 220);
  g.lineTo(106, 150);
  g.lineTo(46, 150);
  g.closePath();
  g.fill();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const asset = (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'arrow.png', { type: 'image/png' }), 'arrow.png', 'image')).id;
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const pic = (o) => ({ ...o, sprite: { ...o.sprite, assetId: asset, frameWidth: 256, frameHeight: 256, frameCount: 1 } });
  const noSolid = (o) => ({ ...o, collision: { ...o.collision, enabled: false } });
  client.createObject(noSolid(pic({ ...m.createSpatialObject('Прямой', -2.4, 0.4), billboard: 'yaw', size: { w: 0.9, h: 0.9 } })));
  client.createObject(noSolid(pic({ ...m.createSpatialObject('Заваленный', -1.2, 0.4), billboard: 'yaw', size: { w: 0.9, h: 0.9 }, tilt: { x: 0, z: 70 } })));
  client.createObject(noSolid(pic({ ...m.createSpatialObject('Откинутый', 0, 0.4), billboard: 'yaw', size: { w: 0.9, h: 0.9 }, tilt: { x: -60, z: 0 } })));
  client.createObject(pic({ ...m.createWallObject('Плакат', 'north', -1.2, 1.7), size: { w: 0.9, h: 0.9 } }));
  client.createObject(pic({ ...m.createWallObject('Отогнутый', 'north', 0.3, 1.7), size: { w: 0.9, h: 0.9 }, tilt: { x: 40, y: 0 } }));
  client.createObject(pic({ ...m.createWallObject('Боком', 'north', 1.6, 1.7), size: { w: 0.9, h: 0.9 }, tilt: { x: 0, y: -50 } }));
  const who = window.__antiVoid.matias.get()[0];
  const npc = m.createNpcObject(who, 1.8, 0.6);
  npc.name = 'Лежит';
  npc.tilt = { x: 0, z: 80 };
  client.createObject(npc);
  const standing = m.createNpcObject(who, 2.6, 0.6);
  standing.name = 'Стоит';
  client.createObject(standing);
  await new Promise((r) => setTimeout(r, 1200));
});
await sleep(800);
await shot('00-room');

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await page.evaluate(() => window.__antiVoid.game.select(window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'Отогнутый').id));
await sleep(1300);
await clickText('Трансформация');
await sleep(400);
await clickText('Крутить');
await sleep(500);
const rings = await page.evaluate(() => [...document.querySelectorAll('.transform-gizmo .gz-ring')].map((g) => g.dataset.h));
log('poster rings (Simple)', rings.join(','));
for (const id of ['r-roll', 'r-tiltX', 'r-tiltY']) if (!rings.includes(id)) fail(`no ${id} ring on a poster`);
await shot('01-poster-rings');

// Drag the poster's top ring: it leans further, and one Ctrl+Z gives it back.
const before = await obj('Отогнутый');
// The rings cross each other: start where the ring asked for is the one under the mouse.
const free = await page.evaluate(() => {
  const el = document.querySelector('[data-h="r-tiltX"] .gz-hit');
  const n = el.getTotalLength();
  for (let f = 0.02; f < 0.98; f += 0.01) {
    const a = el.getPointAtLength(n * f);
    const b = el.getPointAtLength(n * (f + 0.03));
    const top = (p) => document.elementFromPoint(p.x, p.y)?.closest('[data-h]')?.dataset.h;
    if (top(a) === 'r-tiltX' && top(b) === 'r-tiltX') return { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
  }
  return null;
});
if (!free) fail('no free stretch on the tiltX ring');
else await drag(free.a, free.b);
const after = await obj('Отогнутый');
log('tilt', JSON.stringify(before.tilt), '->', JSON.stringify(after.tilt));
// (the free stretch of a crossing ring is short, so the drag is only a few degrees)
if (Math.abs((after.tilt?.x ?? 0) - 40) < 3) fail('dragging the ring did not lean the poster');
if ((after.tilt?.y ?? 0) !== 0) fail('the top ring leaned the poster sideways too');
if (after.rotation !== before.rotation) fail('the lean changed the turn in the plane too');
await shot('02-poster-leaned');
await page.keyboard.down('Control');
await page.keyboard.press('KeyZ');
await page.keyboard.up('Control');
await sleep(800);
const back = await obj('Отогнутый');
if (Math.abs((back.tilt?.x ?? 0) - 40) > 1e-6) fail(`one Ctrl+Z did not undo the drag (tilt.x=${back.tilt?.x})`);

// A sprite facing the camera and an NPC have rings too.
for (const [name, want] of [
  ['Откинутый', ['r-roll', 'r-tiltX', 'r-tiltZ']],
  ['Лежит', ['r-tiltX', 'r-tiltZ']],
]) {
  await page.evaluate((n) => window.__antiVoid.game.select(window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === n).id), name);
  await sleep(1200);
  const have = await page.evaluate(() => [...document.querySelectorAll('.transform-gizmo .gz-ring')].map((g) => g.dataset.h).sort());
  log(name, 'rings', have.join(','));
  if (JSON.stringify(have) !== JSON.stringify([...want].sort())) fail(`${name}: rings ${have} instead of ${want}`);
  await shot(`03-${name}`);
}

// Simple editor: the three sliders of a sprite and the two of an NPC are in the panel.
await clickText('Трансформация');
await sleep(400);
const panel = await page.evaluate(() => document.body.innerText);
for (const text of ['Наклон вперёд-назад', 'Наклон вбок']) if (!panel.includes(text)) fail(`the NPC panel has no «${text}» slider`);
await shot('04-npc-panel');
if (errors.length) fail(`page errors: ${errors.slice(0, 3).join(' | ')}`);
log('done');
await browser.close();

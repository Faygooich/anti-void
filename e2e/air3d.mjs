// Points in the air and reach in 3D: a click on the top of a table sets a rule step's point with its
// height, the arrow in the room raises it, and E reaches a lamp only from near its height.
// Screenshots for the author. Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5207
//   BASE=http://127.0.0.1:5207/ node e2e/air3d.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5207/';
const OUT = 'e2e/out/air3d';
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
  await a.createSubspace('Воздух', `ar${Math.random().toString(36).slice(2, 8)}`, null);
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
const markAction = () =>
  page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'Метка').rules[0].actions[0]);

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const solid = (o) => ({ ...o, collision: { enabled: true, width: 2, depth: 1 } });
  client.createObject(solid({ ...m.createSpatialObject('Стол', 1.2, 0.2), billboard: 'none', size: { w: 2, h: 1 } }));
  const mark = m.createSpatialObject('Метка', -1, -1);
  mark.collision = { ...mark.collision, enabled: false };
  mark.rules = [{ id: 'r1', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'showText', text: 'Тут', seconds: 4, atPoint: true, relative: true, x: 0, y: 2, z: 0 }], cooldown: 0 }];
  client.createObject(mark);
  const interact = (o) => ({ ...o, collision: { ...o.collision, enabled: false }, rules: [{ id: 'e', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0 }] });
  client.createObject(interact({ ...m.createSpatialObject('Стул', 0, -1.5) }));
  const lamp = interact(m.createSpatialObject('Лампа', 3, 0));
  lamp.position = { x: 3, y: 3.5, z: 0 };
  client.createObject(lamp);
  await new Promise((r) => setTimeout(r, 900));
});

// ── reach in 3D: the lamp under the ceiling is out of E's reach from the floor ──
const near = (x, y, z) =>
  page.evaluate(
    (x, y, z) => window.__antiVoid.game.detector.nearestInteractable(window.__antiVoid.screen.get().session.client.state.subspace, x, z, y)?.name ?? null,
    x,
    y,
    z,
  );
const reach = { chairFloor: await near(0, 0, -1.2), lampFloor: await near(3, 0, 0.5), lampHigh: await near(3, 2.5, 0.5) };
log('reach', JSON.stringify(reach));
if (reach.chairFloor !== 'Стул') fail('the chair on the floor is out of reach from the floor');
if (reach.lampFloor !== null) fail('E reaches the lamp under the ceiling from the floor');
if (reach.lampHigh !== 'Лампа') fail('E does not reach the lamp from a height beside it');

// ── a point on a table top ──
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await page.evaluate(() => window.__antiVoid.game.select(window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'Метка').id));
await sleep(1300);
await clickText('Полный');
await clickText('Поведение');
await page.evaluate(() => document.querySelector('.rule-summary').click());
await sleep(1000);
await shot('00-rule');
await clickText('Указать на сцене');
await sleep(500);
// Over the table's top (the middle of it, 1 m high).
const topAt = await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const r = g.engine.canvas.getBoundingClientRect();
  const v = g.engine.camera.position.clone().set(1.2, 1, 0.2).project(g.engine.camera);
  return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
});
await page.mouse.move(topAt.x, topAt.y);
await sleep(400);
await shot('01-ghost-on-table');
await page.mouse.click(topAt.x, topAt.y);
await sleep(900);
const picked = await markAction();
log('picked', JSON.stringify({ x: picked.x, y: picked.y, z: picked.z }));
log('table top on the screen', JSON.stringify(topAt));
if (Math.abs(picked.y - 1) > 0.05) fail(`the click on the table top gave a height of ${picked.y}, not 1`);
if (Math.abs(picked.x - (1.2 - -1)) > 0.4) fail(`the click on the table top gave x=${picked.x}`);
await shot('02-picked');

// ── the arrow in the room raises it ──
const knob = await page.evaluate(() => {
  const el = document.querySelector('.point-height .gz-hit-head');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
});
if (!knob) fail('no height arrow on the picked point');
else {
  await page.mouse.move(knob.x, knob.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(knob.x, knob.y - i * 4);
    await sleep(25);
  }
  await page.mouse.up();
  await sleep(900);
  const raised = await markAction();
  log('raised', picked.y, '->', raised.y);
  if (!(raised.y > picked.y + 0.2)) fail('pulling the arrow up did not raise the point');
  if (raised.x !== picked.x || raised.z !== picked.z) fail('the arrow moved the point across the room too');
  await shot('03-raised');
}
if (errors.length) fail(`page errors: ${errors.slice(0, 3).join(' | ')}`);
log('done');
await browser.close();

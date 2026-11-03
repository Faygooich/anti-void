// MANY objects at once in the «Трансформация» tool: a picked set of 3+ and a group turn on three axes and
// resize as one about one pivot, colliders and zones go along, locked ones stay, one Ctrl+Z / Ctrl+Y per drag.
// Setup as in transform.mjs (Pages edition: npx vite --mode pages --host 127.0.0.1 --port 5207).
// Single-object tool: handles to drag (move, turn, size), the keys G, R, T
// with X/Y/Z and Ctrl, Esc calling a drag off, one Ctrl+Z per drag, a poster on its wall, a locked
// object wearing a lock. Screenshots for the author. Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5207
//   BASE=http://127.0.0.1:5207/ node e2e/transform.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5207/';
const OUT = 'e2e/out/transform-many';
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
await page.evaluate(() => localStorage.removeItem('anti-void.editorMode'));
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Трансформация', `tr${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim() === t || e.getAttribute('aria-label') === t), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim() === t || e.getAttribute('aria-label') === t);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(500);
};
const obj = (name) => page.evaluate((n) => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === n) ?? null, name);
const select = async (name) => {
  const o = await obj(name);
  await page.evaluate((id) => window.__antiVoid.game.select(id), o.id);
  await sleep(1300);
  return o;
};
/** The middle of a handle part on the screen (svg coords are page coords: the svg fills the window). */
const at = (sel) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width || r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }, sel);
/** A point along a ring's path, as a fraction of its length. */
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
const drag = async (from, to, { steps = 12, hold = null, before } = {}) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await sleep(25);
  }
  if (before) await before();
  if (hold) await hold();
  await page.mouse.up();
  await sleep(700);
};


const dist = (a, b) => Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z, a.position.y - b.position.y);
const zoneOf = (o) => o.rules.find((r) => r.trigger.type === 'zone')?.trigger;
const ctrlKey = async (code) => {
  await page.keyboard.down('Control');
  await page.keyboard.press(code);
  await page.keyboard.up('Control');
  await sleep(900);
};
const undo = () => ctrlKey('KeyZ');
const redo = () => ctrlKey('KeyY');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const zone = { id: 'z1', enabled: true, trigger: { type: 'zone', edge: 'in', shape: 'rect', radius: 1, w: 1.5, d: 1, height: 2, offset: { x: 0.8, y: 0, z: 0 }, yaw: 0 }, conditions: [], actions: [], cooldown: 0 };
  const a = { ...m.createSpatialObject('Ящик А', -1.6, -0.6), billboard: 'none', rules: [zone] };
  const b = { ...m.createSpatialObject('Ящик Б', 1.4, -0.9), billboard: 'none', collision: { enabled: true, width: 1, depth: 1, shapes: [{ kind: 'box', x: 0, y: 0.5, z: 0, w: 1, h: 1, d: 0.6, yaw: 0 }] } };
  client.createObject(a);
  client.createObject(b);
  client.createObject(m.createSpatialObject('Куст В', 0.2, 1.1));
  client.createObject({ ...m.createSpatialObject('Сейф', 0, 0.2), locked: true });
  await new Promise((r) => setTimeout(r, 800));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await clickText('Полный');
await sleep(500);

const names = ['Ящик А', 'Ящик Б', 'Куст В', 'Сейф'];
const all = async () => Object.fromEntries(await Promise.all(names.map(async (n) => [n, await obj(n)])));
const pick = async (list) => {
  const ids = await Promise.all(list.map(async (n) => (await obj(n)).id));
  await page.evaluate((ids) => window.__antiVoid.game.pickMany(ids), ids);
  await sleep(1300);
};
/** The middle of the four knobs of the size circle: the pivot on the screen. */
const knobsMid = () =>
  page.evaluate(() => {
    const r = document.querySelector('[data-h="s-all"] .gz-hit-head')?.getBoundingClientRect();
    return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
/** One corner knob of the size circle (the four squares share one path whose middle is the pivot: the lower right square is 41 px off it each way). */
const knobAt = () =>
  page.evaluate(() => {
    const r = document.querySelector('[data-h="s-all"] .gz-hit-head')?.getBoundingClientRect();
    return r && r.width ? { x: r.left + r.width / 2 + 41, y: r.top + r.height / 2 + 41 } : null;
  });
const takenBack = async (was, what) => {
  const back = await all();
  if (!names.every((n) => same(back[n], was[n]))) fail(`one Ctrl+Z did not take ${what} back`);
};
const broughtBack = async (now, what) => {
  const again = await all();
  if (!names.every((n) => same(again[n], now[n]))) fail(`Ctrl+Y did not bring ${what} back`);
};

await clickText('Трансформация');
await sleep(300);

// ── three picked objects (the locked one is picked as the fourth: it must stay) ──
await pick(['Ящик А', 'Ящик Б', 'Куст В', 'Сейф']);
await clickText('Крутить');
await sleep(500);
for (const id of ['r-yaw', 'r-tiltX', 'r-tiltZ']) if (!(await page.$(`.transform-gizmo [data-h="${id}"]`))) fail(`no ${id} ring over many objects`);
await shot('01-many-rings');

let was = await all();
const dA = dist(was['Ящик А'], was['Ящик Б']);
let p0 = await onPath('[data-h="r-yaw"] .gz-hit', 0.05);
let p1 = await onPath('[data-h="r-yaw"] .gz-hit', 0.25);
await drag(p0, p1, { steps: 10 });
let now = await all();
await shot('02-many-turned-y');
const turnA = now['Ящик А'].rotation - was['Ящик А'].rotation;
log('A-B distance', dA, '->', dist(now['Ящик А'], now['Ящик Б']), 'A rot', was['Ящик А'].rotation, '->', now['Ящик А'].rotation);
if (Math.abs(turnA) < 20) fail('the yaw ring did not turn the picked objects');
if (Math.abs(turnA - (now['Ящик Б'].rotation - was['Ящик Б'].rotation)) > 0.5) fail('the objects did not turn by the same angle');
if (Math.abs(dist(now['Ящик А'], now['Ящик Б']) - dA) > 0.02) fail('the objects did not keep their distance (not turned as one)');
if (same(now['Ящик А'].position, was['Ящик А'].position) || same(now['Куст В'].position, was['Куст В'].position)) fail('the objects stayed where they were: no orbit round the centre');
if (!same(now['Сейф'], was['Сейф'])) fail('a locked object was turned with the rest');
const zWas = zoneOf(was['Ящик А']);
const zNow = zoneOf(now['Ящик А']);
log('zone yaw', zWas.yaw, '->', zNow.yaw, 'offset', JSON.stringify(zNow.offset));
if (Math.abs(zNow.yaw - zWas.yaw) < 5) fail('the zone did not turn with its object');
if (!same(now['Ящик Б'].collision, was['Ящик Б'].collision)) fail('the collider shapes changed (they should only ride with the object)');

await undo();
await takenBack(was, 'the whole turn of many objects');
await redo();
await broughtBack(now, 'the turn');
await undo();

// a tip about X
p0 = await onPath('[data-h="r-tiltX"] .gz-hit', 0.1);
p1 = await onPath('[data-h="r-tiltX"] .gz-hit', 0.3);
await drag(p0, p1, { steps: 10 });
now = await all();
log('tilt A', JSON.stringify(was['Ящик А'].tilt), '->', JSON.stringify(now['Ящик А'].tilt));
if (same(now['Ящик А'].tilt, was['Ящик А'].tilt) || same(now['Ящик Б'].tilt, was['Ящик Б'].tilt)) fail('the X ring did not tip the standing objects');
if (!same(now['Сейф'], was['Сейф'])) fail('a locked object was tipped with the rest');
await undo();
await takenBack(was, 'the tip');

// ── one size ──
await clickText('Размер');
await sleep(500);
if (!(await page.$('.transform-gizmo [data-h="s-all"]'))) fail('no size handle over many objects');
if (await page.$('.transform-gizmo [data-h="s-w"]')) fail('width/height handles over many (the size is proportional only)');
await shot('03-many-size');
was = await all();
const knob = await knobAt();
const base = await knobsMid();
if (!knob || !base) fail('no size knob on the screen');
else {
  const k = 1.5;
  await drag(knob, { x: base.x + (knob.x - base.x) * k, y: base.y + (knob.y - base.y) * k }, { steps: 10 });
  now = await all();
  await shot('04-many-sized');
  const fA = now['Ящик А'].scale / was['Ящик А'].scale;
  const fB = now['Ящик Б'].scale / was['Ящик Б'].scale;
  const fC = now['Куст В'].scale / was['Куст В'].scale;
  const dNow = dist(now['Ящик А'], now['Ящик Б']);
  log('size factors', fA, fB, fC, 'A-B', dA, '->', dNow);
  if (Math.abs(fA - 1) < 0.1) fail('the size handle did not resize the picked objects');
  if (Math.abs(fA - fB) > 0.01 || Math.abs(fA - fC) > 0.01) fail('the objects did not grow by one factor');
  if (Math.abs(dNow / dA - fA) > 0.03) fail('the distances did not grow by the same factor (the shape was not kept)');
  const zs = zoneOf(now['Ящик А']);
  log('zone w', zWas.w, '->', zs.w);
  if (Math.abs(zs.w / zWas.w - fA) > 0.02) fail('the zone did not grow with its object');
  if (!same(now['Ящик Б'].collision, was['Ящик Б'].collision)) fail('the collider data changed instead of riding with the size');
  if (!same(now['Сейф'], was['Сейф'])) fail('a locked object was resized');
  await undo();
  await takenBack(was, 'the whole resize');
  await redo();
  await broughtBack(now, 'the resize');
  await undo();
}

// ── a group ──
await page.evaluate(async () => {
  const m = await import('/src/model/groups.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const objs = client.state.subspace.objects.filter((o) => ['Ящик А', 'Ящик Б', 'Куст В'].includes(o.name));
  client.history.together(() => {
    for (const o of m.grouped(objs, 'Тест')) client.updateObject(o);
  });
  await new Promise((r) => setTimeout(r, 600));
  window.__antiVoid.game.selectGroup(client.state.subspace.objects.find((o) => o.name === 'Ящик А').group.id);
});
await sleep(1500);
await clickText('Крутить');
await sleep(500);
for (const id of ['r-yaw', 'r-tiltX', 'r-tiltZ']) if (!(await page.$(`.transform-gizmo [data-h="${id}"]`))) fail(`no ${id} ring over a group`);
await shot('05-group-rings');
was = await all();
p0 = await onPath('[data-h="r-yaw"] .gz-hit', 0.05);
p1 = await onPath('[data-h="r-yaw"] .gz-hit', 0.25);
await drag(p0, p1, { steps: 10 });
now = await all();
await shot('06-group-turned');
log('group A rot', was['Ящик А'].rotation, '->', now['Ящик А'].rotation);
if (Math.abs(now['Ящик А'].rotation - was['Ящик А'].rotation) < 20) fail('the group did not turn');
if (Math.abs(dist(now['Ящик А'], now['Ящик Б']) - dist(was['Ящик А'], was['Ящик Б'])) > 0.02) fail('the group did not turn as one');
if (!now['Ящик А'].group || now['Ящик А'].group.id !== was['Ящик А'].group.id) fail('the group mark was lost');
await undo();
await takenBack(was, 'the group turn');
await redo();
await broughtBack(now, 'the group turn');
await undo();

await clickText('Размер');
await sleep(500);
was = await all();
const gk = await knobAt();
const gm = await knobsMid();
if (!gk || !gm) fail('no size knob on a group');
else {
  await drag(gk, { x: gm.x + (gk.x - gm.x) * 0.6, y: gm.y + (gk.y - gm.y) * 0.6 }, { steps: 10 });
  now = await all();
  const f1 = now['Ящик А'].scale / was['Ящик А'].scale;
  const f2 = now['Куст В'].scale / was['Куст В'].scale;
  log('group size factors', f1, f2);
  if (Math.abs(f1 - 1) < 0.05 || Math.abs(f1 - f2) > 0.01) fail('the group did not resize by one factor');
  await undo();
  await takenBack(was, 'the group resize');
}

await shot('07-end');
if (errors.length) {
  console.error('page errors:', errors.slice(0, 5));
  process.exitCode = 1;
}
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

// The «Трансформация» tool in the room editor: handles to drag (move, turn, size), the keys G, R, T
// with X/Y/Z and Ctrl, Esc calling a drag off, one Ctrl+Z per drag, a poster on its wall, a locked
// object wearing a lock. Screenshots for the author. Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5207
//   BASE=http://127.0.0.1:5207/ node e2e/transform.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5207/';
const OUT = 'e2e/out/transform';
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

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  client.createObject({ ...m.createSpatialObject('Стул', -1.6, -0.6), billboard: 'none' });
  client.createObject(m.createSpatialObject('Куст', 1.4, -0.9));
  client.createObject(m.createWallObject('Картина', 'north', 0.6, 1.6));
  client.createObject({ ...m.createSpatialObject('Сейф', 0, 0.8), locked: true });
  await new Promise((r) => setTimeout(r, 700));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);

// ── move by the X arrow ──
let chair = await select('Стул');
await clickText('Трансформация');
await sleep(400);
if (!(await page.$('.transform-gizmo [data-h="a-x"]'))) fail('no X arrow on the picked object');
await shot('01-move-handles');
const mid = await at('[data-h="free"] .gz-hit');
const head = await at('[data-h="a-x"] .gz-hit-head');
if (!mid || !head) fail('handles not on the screen');
const ux = (head.x - mid.x) / Math.hypot(head.x - mid.x, head.y - mid.y);
const uy = (head.y - mid.y) / Math.hypot(head.x - mid.x, head.y - mid.y);
await drag(head, { x: head.x + ux * 90, y: head.y + uy * 90 }, { before: () => shot('02-dragging-x') });
let now = await obj('Стул');
log('x', chair.position.x, '->', now.position.x, 'z', chair.position.z, '->', now.position.z);
if (!(now.position.x > chair.position.x + 0.2)) fail('dragging the X arrow did not move the chair along X');
if (Math.abs(now.position.z - chair.position.z) > 1e-6 || Math.abs(now.position.y - chair.position.y) > 1e-6) fail('the X arrow moved other coordinates too');

// One drag, one Ctrl+Z.
await page.keyboard.down('Control');
await page.keyboard.press('KeyZ');
await page.keyboard.up('Control');
await sleep(800);
now = await obj('Стул');
if (Math.abs(now.position.x - chair.position.x) > 1e-6) fail(`one Ctrl+Z did not take the whole drag back (x=${now.position.x})`);

// ── turn by the ring ──
await clickText('Крутить');
await sleep(400);
await shot('03-rotate-simple');
const centre = await at('[data-h="r-yaw"] .gz-hit');
const p0 = await onPath('[data-h="r-yaw"] .gz-hit', 0.05);
const p1 = await onPath('[data-h="r-yaw"] .gz-hit', 0.25);
await drag(p0, p1, { steps: 10 });
now = await obj('Стул');
log('rotation', chair.rotation, '->', now.rotation, centre);
if (Math.abs(now.rotation - chair.rotation) < 20) fail('dragging the ring did not turn the chair');

// ── the full editor: tilt rings, width and height ──
await clickText('Полный');
await sleep(600);
for (const id of ['r-yaw', 'r-tiltX', 'r-tiltZ']) if (!(await page.$(`.transform-gizmo [data-h="${id}"]`))) fail(`no ${id} ring in the full editor`);
await shot('04-rotate-full');
await clickText('Размер');
await sleep(400);
await shot('05-size-full');
const wKnob = await at('[data-h="s-w"] .gz-hit-head');
const sMid = await at('[data-h="s-all"] .gz-hit');
chair = await obj('Стул');
if (wKnob && sMid) {
  const k = 1.6;
  await drag(wKnob, { x: sMid.x + (wKnob.x - sMid.x) * k, y: sMid.y + (wKnob.y - sMid.y) * k });
  now = await obj('Стул');
  log('w', chair.size.w, '->', now.size.w, 'h', chair.size.h, '->', now.size.h);
  if (!(now.size.w > chair.size.w * 1.3) || now.size.h !== chair.size.h) fail('the width knob did not widen the chair alone');
} else fail('no width knob');
await clickText('Простой');
await sleep(500);

// ── G, then X, with Ctrl: on the 0.1 m grid along X only ──
const bush = await select('Куст');
await page.mouse.move(600, 420);
await sleep(200);
await page.keyboard.press('KeyG');
await sleep(200);
await page.keyboard.press('KeyX');
await page.keyboard.down('Control');
for (let i = 1; i <= 10; i++) {
  await page.mouse.move(600 + i * 9, 420 + i * 2);
  await sleep(25);
}
await shot('06-key-g-x-ctrl');
await page.mouse.down();
await page.mouse.up();
await page.keyboard.up('Control');
await sleep(800);
now = await obj('Куст');
log('bush x', bush.position.x, '->', now.position.x);
if (Math.abs(now.position.x - bush.position.x) < 0.05) fail('G X did not move the bush');
if (Math.abs(now.position.x * 10 - Math.round(now.position.x * 10)) > 1e-3) fail(`Ctrl did not snap to 0.1 m: ${now.position.x}`);
if (Math.abs(now.position.z - bush.position.z) > 1e-6) fail('G X moved the bush off its X line');
if ((await page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId)) !== bush.id) fail('the click that ended G picked something else');

// ── R, Esc: nothing changes ──
const before = await obj('Куст');
await page.keyboard.press('KeyR');
for (let i = 1; i <= 8; i++) {
  await page.mouse.move(600 + i * 6, 420 - i * 8);
  await sleep(25);
}
await page.keyboard.press('Escape');
await sleep(600);
now = await obj('Куст');
if (now.rotation !== before.rotation) fail('Esc did not call the turn off');
if ((await page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId)) !== bush.id) fail('Esc during a drag let go of the object');

// ── T: the whole size ──
await page.keyboard.press('KeyT');
for (let i = 1; i <= 10; i++) {
  await page.mouse.move(600 + i * 14, 420 + i * 6);
  await sleep(25);
}
await page.mouse.down();
await page.mouse.up();
await sleep(700);
now = await obj('Куст');
log('bush scale', before.scale, '->', now.scale);
if (now.scale === before.scale) fail('T did not resize the bush');

// ── a poster slides along its wall ──
await clickText('Двигать');
const poster = await select('Картина');
await shot('07-poster-move');
const pHead = await at('[data-h="a-right"] .gz-hit-head');
const pMid = await at('[data-h="free"] .gz-hit');
if (pHead && pMid) {
  await drag(pMid, { x: pMid.x + 60, y: pMid.y - 30 });
  now = await obj('Картина');
  log('poster', poster.local, '->', now.local, now.wallId);
  if (now.wallId !== 'north' || (now.local.x === poster.local.x && now.local.y === poster.local.y)) fail('the poster did not slide along its wall');
} else fail('no poster handles');

// ── a locked object: a lock, and G does nothing ──
const safe = await select('Сейф');
if (await page.$('.transform-gizmo [data-h]')) fail('a locked object has handles');
if (!(await page.$('.transform-gizmo .gz-lock'))) fail('a locked object has no lock mark');
await page.keyboard.press('KeyG');
await sleep(100);
const twitched = await page.evaluate(() => !!document.querySelector('.gz-lock.gz-twitch'));
await page.screenshot({ path: `${OUT}/08-locked-twitch.png` });
for (let i = 1; i <= 6; i++) {
  await page.mouse.move(600 + i * 12, 420);
  await sleep(25);
}
await sleep(500);
now = await obj('Сейф');
if (JSON.stringify(now.position) !== JSON.stringify(safe.position)) fail('G moved a locked object');
if (!twitched) fail('the lock did not twitch at G');
if ((await page.evaluate(() => window.__antiVoid.game.stores.editor.get().selectedId)) !== safe.id) fail('the locked object was let go');
await shot('08-locked');

// ── off: no handles, keys free ──
await clickText('Трансформация');
await sleep(400);
if (await page.$('.transform-gizmo')) fail('the handles stayed with the tool off');

if (errors.length) fail(`page errors: ${errors.slice(0, 5).join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'ok');
await browser.close();

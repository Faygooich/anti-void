// The colliders' view in the room editor: no frames by themselves, the whole room's by the button, the
// picked object's while its collider is edited by hand. Screenshots for the author. Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5207
//   BASE=http://127.0.0.1:5207/ node e2e/colliders.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5207/';
const OUT = 'e2e/out/colliders';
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
  await a.createSubspace('Коллайдеры', `co${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

const shot = async (name) => {
  await sleep(400);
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
const pathLen = (sel) => page.evaluate((s) => (document.querySelector(s)?.getAttribute('d') ?? '').length, sel);

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const solid = (o) => ({ ...o, collision: { enabled: true, width: 1, depth: 1 } });
  client.createObject(solid({ ...m.createSpatialObject('Ящик', -1.6, -0.6), billboard: 'none', rotation: 30, size: { w: 1.4, h: 1 } }));
  client.createObject(solid(m.createSpatialObject('Куст', 1.4, -0.9)));
  client.createObject(solid({ ...m.createSpatialObject('Стол', 0, 1.2), billboard: 'none', size: { w: 2, h: 1 } }));
  await new Promise((r) => setTimeout(r, 700));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);

await page.evaluate(() => {
  const s = window.__antiVoid.screen.get().session.client.state.subspace;
  window.__antiVoid.game.select(s.objects.find((o) => o.name === 'Ящик').id);
});
await sleep(1300);
await shot('01-picked');
const mine = await pathLen('.co-core');
const rest = await pathLen('.co-others');
log('picked frame', mine, 'others', rest);
if (mine > 0) fail('the picked object shows its collider without the button or hand editing');
if (rest > 0) fail('the others show without the button');

await clickText('Коллайдеры');
await sleep(600);
await shot('02-whole-room');
if ((await pathLen('.co-others')) < 100) fail('the button did not show the room');
if ((await pathLen('.co-core')) < 100) fail('the button did not show the picked object either');

await clickText('Коллайдеры');
await sleep(400);
if ((await pathLen('.co-others')) > 0) fail('the button did not hide the room');
if ((await pathLen('.co-core')) > 0) fail('the picked object still shows after the button is off');
// ── a hand-made collider (Full mode, «Поведение») ──
await clickText('Полный');
await sleep(600);
await clickText('Поведение');
await sleep(500);
await clickText('Ручной коллайдер');
await sleep(900);
await shot('03-manual-collider');
const shapes = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'Ящик').collision.shapes);
log('shapes', JSON.stringify(shapes));
if (!shapes?.length) fail('the manual collider was not written out');
await clickText('+ Цилиндр');
await sleep(700);
const after = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'Ящик').collision.shapes.map((s) => s.kind));
log('after adding', after.join(','));
if (!after.includes('cylinder')) fail('adding a cylinder did not work');
await shot('04-with-cylinder');
// ── the faces in the room ──
await clickText('+ Коробка');
await sleep(500);
await clickText('Править в комнате');
await sleep(900);
if ((await pathLen('.co-core')) < 100) fail('the picked collider is not drawn while it is edited by hand');
const knob = (id) =>
  page.evaluate((i) => {
    const el = document.querySelector(`.collider-gizmo [data-f="${i}"] .gz-hit-head`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }, id);
const shapesNow = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'Ящик').collision.shapes);
await shot('05-faces');
const kp = await knob('x+');
const kn = await knob('x-');
if (!kp || !kn) fail('no face knobs');
else {
  const before = (await shapesNow())[0];
  const len = Math.hypot(kp.x - kn.x, kp.y - kn.y);
  const ux = (kp.x - kn.x) / len;
  const uy = (kp.y - kn.y) / len;
  await page.mouse.move(kp.x, kp.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(kp.x + ux * 8 * i, kp.y + uy * 8 * i);
    await sleep(25);
  }
  await shot('06-dragging');
  await page.mouse.up();
  await sleep(900);
  const after = (await shapesNow())[0];
  log('w', before.w, '->', after.w, 'x', before.x, '->', after.x);
  if (!(after.w > before.w + 0.1)) fail('dragging the face did not widen the box');
  if (!(after.x > before.x)) fail('the box did not grow towards the dragged face');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyZ');
  await page.keyboard.up('Control');
  await sleep(800);
  const undone = (await shapesNow())[0];
  if (Math.abs(undone.w - before.w) > 1e-6) fail('one Ctrl+Z did not undo the drag');
}
await clickText('Автоматический');
await sleep(600);
if (await page.evaluate(() => 'shapes' in window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'Ящик').collision)) fail('Автоматический did not clear the shapes');
if (errors.length) fail(`page errors: ${errors.slice(0, 3).join(' | ')}`);
log('done');
await browser.close();

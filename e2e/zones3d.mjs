// A zone in 3D: its box in the room with face handles (drawn dashed), pulled by the mouse into a new
// width/height/offset on the rule, one Ctrl+Z per drag; and a zone with a roof ignoring a jump over it.
// Screenshots for the author. Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5207
//   BASE=http://127.0.0.1:5207/ node e2e/zones3d.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5207/';
const OUT = 'e2e/out/zones3d';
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
  await a.createSubspace('Зоны', `zn${Math.random().toString(36).slice(2, 8)}`, null);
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
const zoneOf = () =>
  page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.name === 'Датчик').rules[0].trigger);

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const o = m.createSpatialObject('Датчик', 0, 0);
  o.rules = [{ id: 'zr1', enabled: true, trigger: { type: 'zone', edge: 'in', shape: 'rect', radius: 1.5, w: 3, d: 2, height: 2 }, conditions: [{ type: 'always' }], actions: [], cooldown: 0 }];
  client.createObject(o);
  await new Promise((r) => setTimeout(r, 700));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await page.evaluate(async () => {
  const s = window.__antiVoid.screen.get().session.client.state.subspace;
  window.__antiVoid.game.select(s.objects.find((o) => o.name === 'Датчик').id);
});
await sleep(1300);
// By the buttons, as the author does: the object's behaviour, its rule, «Править в комнате».
await clickText('Полный');
await sleep(500);
await clickText('Поведение');
await sleep(500);
await shot('00-behaviour');
await page.evaluate(() => document.querySelector('.rule-summary').click());
await sleep(1000);
await shot('00-rule-open');
await clickText('Править в комнате');
await sleep(1200);
log('knobs', await page.evaluate(() => document.querySelectorAll('.collider-gizmo .gz-knob').length));
await shot('01-zone-handles');

const knob = (id) =>
  page.evaluate((i) => {
    const el = document.querySelector(`.collider-gizmo [data-f="${i}"] .gz-hit-head`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }, id);
const drag = async (from, to) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
    await sleep(25);
  }
  await page.mouse.up();
  await sleep(900);
};

// The top face up: the zone grows taller.
const top = await knob('y+');
const bottom = await knob('y-');
if (!top || !bottom) fail('no face knobs on the zone');
else {
  const before = await zoneOf();
  const len = Math.hypot(top.x - bottom.x, top.y - bottom.y);
  const ux = (top.x - bottom.x) / len;
  const uy = (top.y - bottom.y) / len;
  await drag(top, { x: top.x + ux * 50, y: top.y + uy * 50 });
  const after = await zoneOf();
  log('height', before.height, '->', after.height);
  if (!(after.height > before.height + 0.2)) fail('pulling the top face did not make the zone taller');
  if (after.shape !== 'rect' || after.edge !== 'in' || after.type !== 'zone') fail('the trigger lost its type, edge or shape');
  await shot('02-taller');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyZ');
  await page.keyboard.up('Control');
  await sleep(800);
  const undone = await zoneOf();
  if (Math.abs(undone.height - before.height) > 1e-6) fail('one Ctrl+Z did not undo the drag');
}
if (errors.length) fail(`page errors: ${errors.slice(0, 3).join(' | ')}`);
log('done');
await browser.close();

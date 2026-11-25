// Room camera, author's round after step 6: «Камера» is its own room tab between «Атмосфера» and
// «Планировка»; «Предпросмотр» shows the camera in the editor while it is being changed; the full
// editor opens an empty room on its (empty) object list, not on «Выберите тип объекта».
// Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5271
//   BASE=http://127.0.0.1:5271/ GIF=1 node e2e/room-camera-tab.mjs     then  python e2e/frames2gif.py e2e/out/room-camera-tab 0.5
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5271/';
const OUT = 'e2e/out/room-camera-tab';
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
await page.setViewport({ width: 1366, height: 860 });
page.setDefaultNavigationTimeout(300000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const film = async (name, fn) => {
  if (process.env.GIF !== '1') return fn();
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const loop = (async () => {
    while (on) {
      const t = Date.now();
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
      times.push(t);
    }
  })();
  await fn();
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
};

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Камера', `tab${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await sleep(500);
const clickText = (text, sel = 'button') => page.evaluate((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), text, sel);
const bodyHas = (text) => page.evaluate((t) => document.body.textContent.includes(t), text);
const lens = () => page.evaluate(() => window.__antiVoid.game.engine.camera.fov);
const toggle = (label) => page.evaluate((l) => [...document.querySelectorAll('label.toggle')].find((t) => t.textContent.trim() === l)?.querySelector('input')?.click(), label);
const editorMode = (m) => page.evaluate(async (m) => (await import('/src/editor/object/editorMode.ts')).editorMode.set(m), m);

// An empty room, the full editor: straight to the (empty) list.
check((await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.length)) === 0, 'the room is empty');
await editorMode('full');
await clickText('Редактор');
await sleep(1500);
check(!(await bodyHas('Выберите тип объекта')), 'full editor: no «Выберите тип объекта»');
check(await bodyHas('Объекты'), 'full editor: the object list is open');
await page.screenshot({ path: `${OUT}/1-full-empty.png` });
await clickText('Готово');
await sleep(1000);
// The simple one still starts by choosing.
await editorMode('simple');
await clickText('Редактор');
await sleep(1500);
check(await bodyHas('Выберите тип объекта'), 'simple editor: still starts with «Выберите тип объекта»');
await page.screenshot({ path: `${OUT}/2-simple-empty.png` });
await clickText('Готово');
await sleep(1000);
await editorMode('full');
await clickText('Редактор');
await sleep(1500);

// The room's tabs.
await clickText('Комната');
await sleep(600);
const tabs = await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].map((b) => b.textContent.trim()));
check(tabs.join('|').endsWith('Вид|Атмосфера|Камера|Планировка'), `room tabs: ${tabs.join(' | ')}`);
await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.trim() === 'Атмосфера')?.click());
await sleep(500);
const sections = await page.evaluate(() => [...document.querySelectorAll('.section > button')].map((b) => b.textContent.trim()));
check(!sections.includes('Камера'), `«Атмосфера» has no «Камера» section any more (${sections.join(' | ')})`);
await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.trim() === 'Камера')?.click());
await sleep(600);
check(await page.evaluate(() => !!document.querySelector('.room-camera-form')), 'the «Камера» tab has the camera form');
await page.screenshot({ path: `${OUT}/3-tab.png` });

// Something to look at.
await page.evaluate(async () => {
  const sub = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  for (const [x, z] of [[-3, -3], [3, -2], [-2, 3], [4, 4]]) client.createObject(sub.createSpatialObject('Стул', x, z));
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, walls: { ...s.walls, color: '#d8c7a6' }, floor: { ...s.floor, color: '#e6edf1' } });
  await new Promise((r) => setTimeout(r, 600));
});

// «Предпросмотр»: the editor shows the camera as it is picked and tuned.
check((await lens()) > 20, 'the editor\'s own lens first');
await film('preview', async () => {
  await toggle('Предпросмотр');
  await sleep(400);
  await page.evaluate(() => document.querySelector('.room-camera-form .dd-btn')?.click());
  await sleep(400);
  await clickText('Изометрия', '[role="option"]');
  await sleep(2000);
});
check((await lens()) < 2, 'preview on + изометрия: the editor shows the isometry');
await page.screenshot({ path: `${OUT}/4-preview-iso.png` });
await film('preview-top', async () => {
  await page.evaluate(() => document.querySelector('.room-camera-form .dd-btn')?.click());
  await sleep(400);
  await clickText('Сверху', '[role="option"]');
  await sleep(2000);
});
const rx = await page.evaluate(() => window.__antiVoid.game.engine.camera.rotation.x);
check(Math.abs(rx + (75 * Math.PI) / 180) < 0.05, 'and follows a change to «сверху»');
await page.screenshot({ path: `${OUT}/5-preview-top.png` });
await film('preview-off', async () => {
  await toggle('Предпросмотр');
  await sleep(1800);
});
check((await lens()) > 20, 'preview off: the editor\'s own camera back');

// Another session's half-made gift file (src/game/gift) breaks its own module now and then: not this feature's.
const own = errors.filter((e) => !e.includes('/src/game/gift/'));
if (own.length !== errors.length) log('  (left out', errors.length - own.length, 'error(s) from src/game/gift)');
check(own.length === 0, `no errors${own.length ? ': ' + own.slice(0, 3).join(' / ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

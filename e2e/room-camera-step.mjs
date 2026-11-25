// Room camera, step 6: rule step «Сменить камеру». The step's card has the same fields as
// «Атмосфера → Камера» with «камера комнаты» first, «Переход: Плавно | Сразу» and «Для кого».
// For whoever set it off: their own camera; for everyone: the room's own; «камера комнаты» back.
// Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5271
//   BASE=http://127.0.0.1:5271/ GIF=1 node e2e/room-camera-step.mjs     then  python e2e/frames2gif.py e2e/out/room-camera-step 0.5
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5271/';
const OUT = 'e2e/out/room-camera-step';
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
  await a.createSubspace('Камера', `step${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
const lens = () => page.evaluate(() => window.__antiVoid.game.engine.camera.fov);
const roomCamera = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.ambience.camera ?? null);
const fire = (id) => page.evaluate((id) => window.__antiVoid.screen.get().session.client.interact(id, 'click'), id);

// A lever: the clicker alone sees the room in isometry. A sign: «сверху» for everyone, at once. A stone: the room's camera back.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const c = window.__antiVoid.screen.get().session.client;
  const mk = (name, x, z, id, action) => {
    const o = m.createSpatialObject(name, x, z);
    o.id = id;
    o.rules = [{ id: `r_${id}`, enabled: true, trigger: { type: 'click' }, conditions: [{ type: 'always' }], actions: [action], cooldown: 0 }];
    c.createObject(o);
  };
  mk('рычаг', -3, -2, 'o_lever', { type: 'setCamera', camera: { mode: 'iso', side: 'east' }, instant: false, audience: 'self' });
  mk('табличка', 3, -2, 'o_sign', { type: 'setCamera', camera: { mode: 'top' }, instant: true, audience: 'all' });
  mk('камень', 0, 3, 'o_stone', { type: 'setCamera', camera: null, instant: false, audience: 'all' });
  const s = c.state.subspace.surfaces;
  c.setSurfaces({ ...s, walls: { ...s.walls, color: '#d8c7a6' }, floor: { ...s.floor, color: '#e6edf1' } });
  await new Promise((r) => setTimeout(r, 800));
});

// The step's card in the editor.
await page.evaluate(() => window.__antiVoid.game.enterEditor());
await sleep(1500);
await page.evaluate(() => window.__antiVoid.game.select('o_lever'));
await sleep(900);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Полный')?.click());
await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.includes('Поведение'))?.click());
await sleep(400);
const sentence = await page.evaluate(() => document.body.textContent ?? '');
check(sentence.includes('сменить камеру: изометрия'), 'the rule reads «сменить камеру: изометрия»');
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Открыть логику'))?.click());
await sleep(1000);
await page.evaluate(() => {
  const buttons = [...(document.querySelector('.rule')?.querySelectorAll('button') ?? [])];
  buttons[buttons.length - 1]?.click();
});
await sleep(900);
const form = await page.evaluate(() => document.body.textContent ?? '');
for (const w of ['Сменить камеру', 'Вид', 'Сторона', 'Наклон', 'Самое близкое', 'Переход', 'Плавно', 'Сразу', 'Кто увидит']) check(form.includes(w), `the step's card has «${w}»`);
await page.screenshot({ path: `${OUT}/1-step-card.png` });
// «камера комнаты» is first in its list.
await page.evaluate(() => [...document.querySelectorAll('.dd-sketch')].at(-1)?.click());
await sleep(500);
const first = await page.evaluate(() => document.querySelector('[role="option"]')?.textContent?.trim());
check(first === 'Камера комнаты', `«Камера комнаты» first in «Вид» (${first})`);
await page.screenshot({ path: `${OUT}/2-step-modes.png` });
await page.keyboard.press('Escape');
await sleep(300);
await page.keyboard.press('Escape');
await sleep(500);
await page.evaluate(() => window.__antiVoid.game.exitEditor());
await sleep(1500);

// Playing.
check((await lens()) > 20, 'the usual camera to start');
await film('lever-self', async () => {
  await fire('o_lever');
  await sleep(2200);
});
check((await lens()) < 2, 'the lever: isometry for whoever pulled it');
check((await roomCamera()) === null, 'the room keeps its own camera');
await page.screenshot({ path: `${OUT}/3-lever.png` });

await film('sign-all', async () => {
  await fire('o_sign');
  await sleep(1500);
});
check((await roomCamera())?.mode === 'top', 'the sign: «сверху» is the room\'s camera now');
const rx = await page.evaluate(() => window.__antiVoid.game.engine.camera.rotation.x);
check(Math.abs(rx + (75 * Math.PI) / 180) < 0.05, 'and the clicker sees it too (their own one gave way)');
await page.screenshot({ path: `${OUT}/4-sign.png` });

await fire('o_lever');
await sleep(1800);
check((await lens()) < 2 && Math.abs((await page.evaluate(() => window.__antiVoid.game.engine.camera.rotation.x)) + (30 * Math.PI) / 180) < 0.05, 'the lever again: own isometry over the room\'s «сверху»');
await film('stone-back', async () => {
  await fire('o_stone');
  await sleep(2200);
});
const rx2 = await page.evaluate(() => window.__antiVoid.game.engine.camera.rotation.x);
check(Math.abs(rx2 + (75 * Math.PI) / 180) < 0.05, '«камера комнаты»: back to the room\'s (now «сверху»)');
await page.screenshot({ path: `${OUT}/5-stone.png` });

check(errors.length === 0, `no errors${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

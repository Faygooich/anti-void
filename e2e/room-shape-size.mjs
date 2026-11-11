// Step 5 of «Размер»: the editor's «Комната» → «Вид | Атмосфера | Размер». The size tab's 12 × 12 grid:
// a drag marks a rectangle (filmed), «Применить» changes the room, Ctrl+Z puts it back with what it
// moved, two pieces are refused, and a room made before the grid shows only «Перевести на клетки».
// Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5261
//   BASE=http://127.0.0.1:5261/ GIF=1 node e2e/room-shape-size.mjs     then  python e2e/frames2gif.py e2e/out/room-shape-size 0.6
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5261/';
const OUT = 'e2e/out/room-shape-size';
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

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Размер', `sz${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await page.evaluate(async () => {
  const client = window.__antiVoid.screen.get().session.client;
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, walls: { ...s.walls, color: '#d8c7a6' }, floor: { ...s.floor, color: '#e6edf1' } });
});
const room = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.room);
const clickText = (text, sel = 'button') => page.evaluate((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), text, sel);

// A chair first: an empty room opens the editor on «add an object».
const chair = await page.evaluate(async () => {
  const sub = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const o = sub.createSpatialObject('Стул', 2, 2);
  client.createObject(o);
  await new Promise((r) => setTimeout(r, 600));
  return o.id;
});
await page.evaluate(() => window.__antiVoid.game.enterEditor());
await sleep(1000);
// The editor may open on «add an object»: back to the list.
await page.evaluate(() => document.querySelector('button[aria-label="Назад"]')?.click());
await sleep(400);
await clickText('Комната');
await sleep(500);
if (process.env.DEBUG) {
  log(await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean).join(' | ')));
  await page.screenshot({ path: `${OUT}/_debug.png` });
}
const tabs = await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].map((b) => b.textContent.trim()));
check(JSON.stringify(tabs) === JSON.stringify(['Вид', 'Атмосфера', 'Размер']), `the room's tabs: ${tabs.join(' | ')}`);
await clickText('Атмосфера');
await sleep(400);
check(await page.evaluate(() => [...document.querySelectorAll('.grow-scroll')].some((e) => e.textContent.includes('Свет'))), '«Атмосфера» holds the light, fog and particles');
await clickText('Размер');
await sleep(600);
const caption = () => page.evaluate(() => document.querySelector('.room-size-head')?.textContent.trim());
check((await caption()) === '2 × 2 клеток - 12 × 12 м', `a usual room: «${await caption()}»`);
// A wide camera for the room.
await page.evaluate(() => {
  const cam = window.__antiVoid.game.cameraCtl;
  cam.locked = false;
  cam.lookAt(3, 1, 3);
  cam.distance.target = 52;
  cam.pitch.target = 0.95;
});
await sleep(1200);
await page.screenshot({ path: `${OUT}/1-tab.png` });

/** Middle of cell (c, r) of the grid on the screen. */
const cellXY = (c, r) =>
  page.evaluate(
    (c, r) => {
      const b = document.querySelector('.room-size-grid').getBoundingClientRect();
      return { x: b.left + ((c + 0.5) / 12) * b.width, y: b.top + ((r + 0.5) / 12) * b.height };
    },
    c,
    r,
  );
async function film(name, fn) {
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const gif = process.env.GIF === '1';
  const loop = (async () => {
    while (on) {
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png`, clip: { x: 1000, y: 0, width: 366, height: 860 } });
      times.push(Date.now());
      if (!gif) break;
    }
  })();
  await fn();
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
}
const drag = async (from, to, mid) => {
  const a = await cellXY(...from);
  const b = await cellXY(...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    await sleep(120);
  }
  if (mid) await mid();
  await page.mouse.up();
  await sleep(300);
};

// Add a 3 × 3 rectangle east and south of the middle (cells 7..9, rows 5..7): an L-ish shape.
await film('1-drag-add', async () => {
  await sleep(400);
  await drag([7, 5], [9, 7], async () => {
    await sleep(300);
    await page.screenshot({ path: `${OUT}/2-dragging.png` });
  });
  await sleep(600);
});
check((await caption()) === '5 × 3 клеток - 30 × 18 м', `after the drag: «${await caption()}»`);
check((await room()).width === 12, 'nothing changed in the room before «Применить»');
// Take one cell away by a click: the middle's south-west (5, 6).
await drag([5, 6], [5, 6]);
await clickText('Применить');
await sleep(1500);
const r1 = await room();
check(r1.width === 30 && r1.depth === 18 && r1.cells?.[6] === ((1 << 6) | (1 << 7) | (1 << 8) | (1 << 9)), `«Применить»: the room is the drawn shape ${JSON.stringify(r1)}`);
await page.screenshot({ path: `${OUT}/3-applied.png` });

// A chair on the east cells; then the room back to the usual: the chair comes in; Ctrl+Z puts both back.
await page.evaluate(async (id) => {
  const client = window.__antiVoid.screen.get().session.client;
  const o = client.state.subspace.objects.find((x) => x.id === id);
  client.updateObject({ ...o, position: { ...o.position, x: 15, z: 3 } });
  await new Promise((r) => setTimeout(r, 600));
}, chair);
await drag([7, 5], [9, 7]);
await clickText('Применить');
await sleep(1500);
const chairAt = () => page.evaluate((id) => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.id === id).position, chair);
const c1 = await chairAt();
check((await room()).width === 12 && c1.x <= 6, `cells taken away: the chair came in to x ${c1.x}`);
await page.evaluate(() => document.querySelector('.editor-tabs-row')?.click());
await page.keyboard.down('Control');
await page.keyboard.press('KeyZ');
await page.keyboard.up('Control');
await sleep(1500);
const c2 = await chairAt();
check((await room()).width === 30 && c2.x === 15, `Ctrl+Z: the room and the chair are back (x ${c2.x})`);

// Two pieces: refused.
await drag([0, 0], [0, 0]);
const warn = await page.evaluate(() => document.querySelector('.room-size-warn')?.textContent.trim());
const applyOff = await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Применить')?.disabled);
check(warn === 'Комната должна быть одним куском' && applyOff, `a cell apart: «${warn}», «Применить» off`);
await page.screenshot({ path: `${OUT}/4-two-pieces.png` });
await clickText('Сбросить');
await sleep(300);

// The height alone, by «Применить».
await page.evaluate(() => {
  const s = [...document.querySelectorAll('.room-size input[type="range"]')][0];
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(s, '8');
  s.dispatchEvent(new Event('input', { bubbles: true }));
  s.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(300);
check((await room()).height === 4.5, 'the height waits for «Применить»');
await clickText('Применить');
await sleep(1200);
check((await room()).height === 8, 'and changes by it');

// A room made before the grid (like @subtale): only «Перевести на клетки», nothing else.
await page.evaluate(async () => {
  const client = window.__antiVoid.screen.get().session.client;
  client.updateRoom(client.state.subspace.name, { width: 30, depth: 24, height: 6 });
  await new Promise((r) => setTimeout(r, 1200));
});
const legacy = await page.evaluate(() => ({ buttons: [...document.querySelectorAll('.room-size button')].map((b) => b.textContent.trim()), grid: !!document.querySelector('.room-size-grid'), sliders: document.querySelectorAll('.room-size input').length }));
check(JSON.stringify(legacy.buttons) === '["Перевести на клетки"]' && !legacy.grid && legacy.sliders === 0, `an old room: ${JSON.stringify(legacy)}`);
await page.screenshot({ path: `${OUT}/5-legacy.png` });
await clickText('Перевести на клетки');
await sleep(1500);
const conv = await room();
check(conv.width === 36 && conv.depth === 24 && conv.height === 6 && conv.cells?.length === 12, `converted, rounded out: ${JSON.stringify(conv)}`);
check((await caption()) === '6 × 4 клеток - 36 × 24 м', `the grid now: «${await caption()}»`);
await page.screenshot({ path: `${OUT}/6-converted.png` });

log('errors', errors.length ? errors.join('\n') : 'none');
log(failures ? `${failures} FAILED` : 'all ok');
await browser.close();
process.exitCode = failures ? 1 : 0;

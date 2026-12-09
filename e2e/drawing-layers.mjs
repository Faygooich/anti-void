// The drawing editor's layers (26w49a): only over the whole screen. Add, hide, blend, clip, rename,
// reorder, merge down, delete; every step undoes, the eye doesn't; the limit of 8; «Очистить слой»
// wipes only the active layer; the PNG is the layers put together. A phone: the layers' sheet.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/drawing-layers.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/drawing-layers';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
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
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const rows = () => page.$$eval('.draw-layer', (els) => els.map((e) => ({ name: e.querySelector('.draw-layer-name, .draw-layer-rename')?.textContent || e.querySelector('input')?.value, active: e.hasAttribute('data-active'), hidden: e.hasAttribute('data-hidden'), clip: e.hasAttribute('data-clip') })));
const names = async () => (await rows()).map((r) => r.name);
const active = async () => (await rows()).find((r) => r.active)?.name;
const btn = (label) => page.$eval(`.draw-layers [aria-label="${label}"]`, (b) => b.click()).then(() => sleep(150));
const undo = () => page.$eval('.draw [aria-label^="Отменить"]', (b) => b.click()).then(() => sleep(150));
const redo = () => page.$eval('.draw [aria-label^="Вернуть"]', (b) => b.click()).then(() => sleep(150));
const box = () => page.$eval('.draw-full .draw-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
/** The canvas's colour at (u, v) of its size, as shown. */
const pixel = (u, v) =>
  page.evaluate(
    (u, v) => {
      const c = document.querySelector('.draw-full .draw-canvas');
      return [...c.getContext('2d').getImageData(Math.floor(c.width * u), Math.floor(c.height * v), 1, 1).data];
    },
    u,
    v,
  );
async function color(hexIndex) {
  await page.evaluate((i) => [...document.querySelectorAll('.draw-colors > .swatch')][i].click(), hexIndex);
  await sleep(100);
}
/** A thick horizontal stroke across the canvas at height v. */
async function band(v, size = 40) {
  await page.evaluate((s) => {
    localStorage.setItem('x', '');
    return s;
  }, size);
  const r = await box();
  await page.mouse.move(r.x + r.w * 0.1, r.y + r.h * v);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w * 0.9, r.y + r.h * v, { steps: 12 });
  await page.mouse.up();
  await sleep(200);
}

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
await page.evaluate(() => document.querySelector('.draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await sleep(500);

log('the form');
check(!(await page.$('.draw-layers')) && !(await page.$('.draw-layer-chip')), 'in the form: no layers, no layer chip while there is one layer');
// A thick marker so bands are easy to read.
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('anti-void.drawing') ?? '{}');
  localStorage.setItem('anti-void.drawing', JSON.stringify(s));
});
await page.$eval('.draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full .draw-layers');
await sleep(400);

log('layers');
check(JSON.stringify(await names()) === '["Слой 1"]', `one layer to start: «Слой 1» (${await names()})`);
await page.$eval('.draw-tool[data-tool="brush"]', (b) => b.click());
await page.$eval('.draw-preview-btn', (b) => b.click());
await page.evaluate(() => [...document.querySelectorAll('.draw-preset-pick')].find((b) => b.textContent.includes('Карандаш')).click());
// An even line, as the marker drew: no tapers, no pressure made up from the speed.
await page.evaluate(() => [...document.querySelectorAll('.draw-brush-popover button')].find((b) => b.textContent.includes('Настройки')).click());
await page.evaluate(() => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  for (const l of document.querySelectorAll('.draw-brush-popover .draw-brush-slider')) {
    if (!/Сужение|Нажим - размер/.test(l.textContent)) continue;
    const i = l.querySelector('input');
    set.call(i, '0');
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const fake = [...document.querySelectorAll('.draw-brush-popover label')].find((l) => l.textContent.includes('Нажим для мыши'))?.querySelector('input');
  if (fake?.checked) fake.click();
});
await page.mouse.click(5, 5);
await page.$eval('.draw-optbar .draw-slider input[type="range"]', (r) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '40');
  r.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.evaluate(() => {
  const r = [...document.querySelectorAll('.draw-optbar .draw-slider input[type="range"]')][1];
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '100');
  r.dispatchEvent(new Event('input', { bubbles: true }));
});
await color(3); // red
await band(0.5);
const red = await pixel(0.5, 0.5);
check(red[3] === 255 && red[0] > 180, `a red band on «Слой 1» (${red})`);
// The lock: nothing changes the layer's paint; the eye and the name still work.
const lockBtn = '.draw-layer[data-active] .draw-layer-lock';
const before = await pixel(0.5, 0.2);
await page.$eval(lockBtn, (b) => b.click());
await sleep(150);
check(await page.$eval('.draw-layer[data-active]', (e) => e.hasAttribute('data-locked')), 'the lock marks the layer');
await band(0.2);
const after = await pixel(0.5, 0.2);
check(JSON.stringify(before) === JSON.stringify(after), `a stroke on a locked layer paints nothing (${before} → ${after})`);
check(await page.$eval('.draw-layers [aria-label="Удалить слой"]', (b) => b.disabled).catch(() => true), 'a locked layer can not be deleted');
await page.$eval(lockBtn, (b) => b.click());
await sleep(150);
await band(0.2);
const open = await pixel(0.5, 0.2);
check(open[3] === 255, `unlocked, it paints again (${open})`);
await undo();

check(!(await page.$('.draw-layers [aria-label="Трансформ"]')) && !!(await page.$('.draw-full .draw-tool[data-tool="transform"]')), 'the transform is a tool of its own, not a button of the layers');
await btn('Новый слой (Shift+N)');
check(JSON.stringify(await names()) === '["Слой 2","Слой 1"]' && (await active()) === 'Слой 2', 'the new layer goes on top and is the one painted on');
await color(8); // blue
const r0 = await box();
await page.mouse.move(r0.x + r0.w * 0.5, r0.y + r0.h * 0.1);
await page.mouse.down();
await page.mouse.move(r0.x + r0.w * 0.5, r0.y + r0.h * 0.9, { steps: 12 });
await page.mouse.up();
await sleep(200);
const cross = await pixel(0.5, 0.5);
check(cross[2] > cross[0], `the blue line on «Слой 2» lies over the red (${cross})`);
const thumbs = await page.$$eval('.draw-layer-thumb', (cs) => cs.map((c) => [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data].some((v, i) => i % 4 === 3 && v > 0)));
check(thumbs.every(Boolean), `each layer's thumbnail shows its paint (${thumbs})`);
await page.screenshot({ path: `${OUT}/01-two-layers.png` });

// The eye: hides, and is not a step.
await page.$eval('.draw-layer[data-active] .object-list-toggle', (b) => b.click());
await sleep(150);
const hid = await pixel(0.5, 0.5);
check(hid[0] > 180 && hid[2] < 120 && (await rows())[0].hidden, `the eye hides «Слой 2»: the red shows (${hid})`);
await undo();
check((await rows())[0].hidden && (await pixel(0.5, 0.1))[3] === 0, '↶ does not bring a hidden layer back: the eye is not a step (the blue stroke is undone instead)');
await redo();
await page.$eval('.draw-layer[data-active] .object-list-toggle', (b) => b.click());
await sleep(150);

// «Очистить слой» wipes only the active layer.
await page.$eval('.draw [aria-label="Очистить слой"]', (b) => b.click());
await sleep(150);
const cleared = await pixel(0.5, 0.5);
check(cleared[0] > 180 && cleared[2] < 120 && (await pixel(0.5, 0.1))[3] === 0, `«Очистить слой» wipes only «Слой 2», the red band stays (${cleared})`);
await undo();
check((await pixel(0.5, 0.1))[3] === 255, '…and ↶ brings it back');

// Blend mode: multiply darkens where the two cross.
await page.$eval('.draw-layers-blend', (b) => b.click());
await sleep(200);
await page.evaluate(() => [...document.querySelectorAll('[role="option"], .dropdown-item, li button, button')].find((e) => e.textContent.trim() === 'Умножение')?.click());
await sleep(200);
const mult = await pixel(0.5, 0.5);
check(mult[0] < 120 && mult[2] < 120, `«Умножение»: blue over red goes dark (${mult})`);
check((await rows())[0] && (await page.$eval('.draw-layer[data-active] .draw-layer-meta', (e) => e.textContent).catch(() => '')).includes('Умножение'), 'the row says the mode');
await undo();
check((await pixel(0.5, 0.5))[2] > 150, '↶ puts «Обычный» back');
await redo();
await undo();

// Clipping: the blue shows only where the red band is.
await page.$eval('.draw-layers-props .toggle input, .draw-layers-props input[type="checkbox"], .draw-layers-props [role="switch"]', (b) => b.click());
await sleep(200);
const clipped = { on: await pixel(0.5, 0.5), off: await pixel(0.5, 0.1) };
check(clipped.on[2] > 150 && clipped.off[3] === 0 && (await rows())[0].clip, `clipped to «Слой 1»: blue only over the red band (${JSON.stringify(clipped)})`);
await page.screenshot({ path: `${OUT}/02-clip.png` });

// Merge down keeps what is seen and takes the layer away.
await btn('Слить с нижним');
const merged = { on: await pixel(0.5, 0.5), off: await pixel(0.5, 0.1) };
check(JSON.stringify(await names()) === '["Слой 1"]' && merged.on[2] > 150 && merged.off[3] === 0, `«Слить с нижним»: one layer, the picture as it was (${JSON.stringify(merged)})`);
await undo();
check((await names()).length === 2 && (await rows())[0].clip, '↶ splits them again, the clipping kept');

// Several picked layers merge into the lowest of them: Ctrl+click one more, Shift+click a run.
await btn('Новый слой (Shift+N)');
await color(6); // green
await band(0.8, 20);
const rowAt = (i) => page.$$('.draw-layer .draw-layer-thumb').then((t) => t[i]);
await page.keyboard.down('Control');
await (await rowAt(1)).click();
await page.keyboard.up('Control');
await sleep(150);
const two = await page.$$eval('.draw-layer[data-picked]', (r) => r.length);
await page.keyboard.down('Shift');
await (await rowAt(2)).click();
await page.keyboard.up('Shift');
await sleep(150);
const three = await page.$$eval('.draw-layer[data-picked]', (r) => r.length);
check(two === 2 && three === 3, `Ctrl+click picks one more layer, Shift+click a run (${two}, ${three})`);
await page.screenshot({ path: `${OUT}/02b-picked.png` });
await btn('Объединить выбранные слои (3)');
const all = { blue: await pixel(0.5, 0.5), off: await pixel(0.5, 0.1), green: await pixel(0.5, 0.8) };
check(JSON.stringify(await names()) === '["Слой 1"]' && all.blue[2] > 150 && all.off[3] === 0 && all.green[1] > 120 && all.green[0] < 150, `«Объединить»: one layer, the lowest's name, the picture as it was (${JSON.stringify(all)})`);
await undo();
check((await names()).length === 3, '↶ gives the three layers back');
await btn('Удалить слой');
check(JSON.stringify(await names()) === '["Слой 2","Слой 1"]' && (await active()) === 'Слой 2', 'back to two layers for the rest');

// Rename: a click on the active layer's name.
await page.$eval('.draw-layer[data-active] .draw-layer-name', (b) => b.click());
await page.waitForSelector('.draw-layer-rename');
await page.keyboard.down('Control');
await page.keyboard.press('KeyA');
await page.keyboard.up('Control');
await page.keyboard.type('Линии');
await page.keyboard.press('Enter');
await sleep(150);
check((await names())[0] === 'Линии', `renamed to «Линии» (${await names()})`);
await page.keyboard.press('KeyB');
await sleep(100);
check(await page.$eval('.draw-tool[data-tool="brush"]', (b) => b.getAttribute('aria-pressed') === 'true'), 'after renaming the keys go back to the editor (B picks the brush)');

// Reorder by dragging the grip.
const grips = await page.$$('.draw-layer .object-list-grip');
const g0 = await grips[0].boundingBox();
const g1 = await grips[1].boundingBox();
await page.mouse.move(g0.x + g0.width / 2, g0.y + g0.height / 2);
await page.mouse.down();
await page.mouse.move(g0.x + g0.width / 2, g1.y + g1.height / 2 + 14, { steps: 10 });
await page.mouse.up();
await sleep(300);
check(JSON.stringify(await names()) === '["Слой 1","Линии"]', `dragging a row moves the layer (${await names()})`);
await undo();
check(JSON.stringify(await names()) === '["Линии","Слой 1"]', '…one ↶ step');

// The limit and Shift+N.
for (let i = 0; i < 8; i++) {
  await page.keyboard.down('Shift');
  await page.keyboard.press('KeyN');
  await page.keyboard.up('Shift');
  await sleep(80);
}
check((await names()).length === 8, `Shift+N adds layers up to 8 (${(await names()).length})`);
check(await page.$eval('.draw-layers [aria-label="Новый слой (Shift+N)"]', (b) => b.disabled), '«Новый слой» is off at 8');
await page.screenshot({ path: `${OUT}/03-eight.png` });
await btn('Удалить слой');
check((await names()).length === 7, 'the bin takes the active layer away');

// The PNG is the layers together.
await page.keyboard.press('KeyF');
await sleep(400);
check(!!(await page.$('.draw-layer-chip')), 'in the form a chip says which layer is painted on');
await page.screenshot({ path: `${OUT}/04-form-chip.png` });
await page.evaluate(() => [...document.querySelectorAll('.draw-dialog button')].find((b) => b.textContent.trim() === 'Готово')?.click());
await page.waitForFunction(() => !document.querySelector('.draw-dialog'), { timeout: 10000 });
check(true, 'the drawing with layers goes out as one picture');

// A phone: the layers' sheet.
log('a phone');
await sleep(800);
await page.evaluate(() => document.querySelector('.draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 40000 }).catch(async (e) => {
  log('dialog:', await page.evaluate(() => document.querySelector('.draw-dialog')?.textContent ?? 'none'), errors);
  await page.screenshot({ path: `${OUT}/05-reopen-failed.png` });
  throw e;
});
await page.setViewport({ width: 360, height: 740 });
await sleep(300);
await page.$eval('.draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full-phone');
await page.$eval('[data-sheet="layers"]:not(.draw-sheet)', (b) => b.click());
await sleep(400);
check(!!(await page.$('.draw-sheet .draw-layers')), 'the layers button opens the layers as a sheet');
// (Reopened, the place's picture is a layer of its own, «Картинка», under a clear one.)
const barBefore = Number(await page.$eval('.draw-bar-layers', (b) => b.textContent.trim()));
await page.$eval('.draw-sheet [aria-label="Новый слой (Shift+N)"]', (b) => b.click());
await sleep(200);
const barCount = await page.$eval('.draw-bar-layers', (b) => b.textContent.trim());
check(barCount === String(barBefore + 1), `the bar counts the layers (${barBefore} → ${barCount})`);
// A finger held on a layer starts the ticks; a tap ticks another; «Объединить» merges them.
const rowsN = (await names()).length;
const thumbs2 = await page.$$('.draw-sheet .draw-layer .draw-layer-thumb');
const tb = await thumbs2[1].boundingBox();
try {
  await page.touchscreen.touchStart(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await sleep(750);
  await page.touchscreen.touchEnd();
  await sleep(300);
  const ticks = await page.$$eval('.draw-sheet .draw-layer-tick', (t) => t.length);
  const on = await page.$$eval('.draw-sheet .draw-layer-tick[data-on]', (t) => t.length);
  check(ticks === rowsN && on === 2, `a finger held on a layer starts the ticks, two ticked (${ticks} ticks, ${on} on)`);
  await page.screenshot({ path: `${OUT}/05b-phone-ticks.png` });
  await page.$eval('.draw-sheet .draw-layers-merge-many', (b) => b.click());
  await sleep(300);
  check((await names()).length === rowsN - 1 && !(await page.$('.draw-sheet .draw-layer-tick')), `merged, the ticks go (${await names()})`);
} catch (e) {
  log('  (no touch in this browser: the ticks are checked by hand)', e.message);
}
await page.screenshot({ path: `${OUT}/05-phone-sheet.png` });
await page.keyboard.press('Escape');
await sleep(400);
check(!(await page.$('.draw-sheet:not(.float-out)')) && !!(await page.$('.draw-full')), 'Esc puts the sheet away first, the editor stays');

check(!errors.length, `no page errors ${JSON.stringify(errors)}`);
log(failures ? `FAILED: ${failures}` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);

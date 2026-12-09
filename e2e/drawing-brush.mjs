// The brushes' ⚙ cards (26w49a step 7): the pencil's line thins at both ends (the end once the
// mouse lifts) and on fast stretches with a mouse (the fake pressure); with the tapers and the fake
// pressure off it is even again; a tap is a whole dot; «Сбросить»; the phone's size button opens
// the brush sheet. Screenshots: strokes before / after.
// Uses the Pages edition:  npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/drawing-brush.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/drawing-brush';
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

const box = () => page.$eval('.draw-full .draw-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
/** A mouse stroke across the canvas at height `v` (0…1), `ms` between moves (slow = thick). */
async function stroke(v, ms = 12, n = 40, u0 = 0.1, u1 = 0.9) {
  const r = await box();
  await page.mouse.move(r.x + r.w * u0, r.y + r.h * v);
  await page.mouse.down();
  for (let i = 1; i <= n; i++) {
    await page.mouse.move(r.x + r.w * (u0 + ((u1 - u0) * i) / n), r.y + r.h * v);
    await sleep(ms);
  }
  await page.mouse.up();
  await sleep(300);
}
/** How thick the ink is (canvas px) at `u` across, round height `v`. */
const thickness = (u, v) =>
  page.evaluate(
    (u, v) => {
      const c = document.querySelector('.draw-full .draw-canvas');
      const x = Math.floor(c.width * u);
      const y0 = Math.max(0, Math.floor(c.height * v) - 40);
      const d = c.getContext('2d').getImageData(x, y0, 1, 80).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++;
      return n;
    },
    u,
    v,
  );
/** The ⚙ card: a slider by its label to `v` (0…100), as a hand would. */
const slide = (label, v) =>
  page.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.draw-brush-popover .draw-brush-slider')].find((l) => l.textContent.includes(label));
      const input = row.querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(v));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    label,
    v,
  );
const sliderValue = (label) => page.evaluate((label) => Number([...document.querySelectorAll('.draw-brush-popover .draw-brush-slider')].find((l) => l.textContent.includes(label)).querySelector('input').value), label);
/** The brush's circle opens its card; `settings`: «Настройки» shown too. */
const openCard = async (settings = true) => {
  if (!(await page.$('.draw-brush-popover'))) await page.$eval('.draw-full .draw-preview-btn', (b) => b.click());
  await page.waitForSelector('.draw-brush-popover');
  await sleep(300);
  if (settings && !(await page.$('.draw-brush-popover .draw-brush-slider'))) {
    await clickIn('.draw-brush-popover button', 'Настройки');
    await sleep(200);
  }
};
const clickIn = (sel, text) => page.evaluate((sel, text) => [...document.querySelectorAll(sel)].find((b) => b.textContent.trim().includes(text)).click(), sel, text);
const presets = () => page.evaluate(() => [...document.querySelectorAll('.draw-preset-pick')].map((b) => (b.getAttribute('aria-selected') === 'true' ? '*' : '') + b.textContent.trim()));
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('anti-void.drawing') ?? '{}'));
const closeCard = async () => {
  await page.mouse.click(5, 790);
  await sleep(300);
};

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
// The pen, 12 px, no smoothing (so the stroke goes where the mouse goes), as the editor would remember it.
await page.evaluate(() => localStorage.setItem('anti-void.drawing', JSON.stringify({ tool: 'brush', preset: 'pen', smoothing: 'off', tools: { brush: { size: 12, opacity: 1 } } })));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.createMatia({ kind: 'home' });
});
await sleep(1200);
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Кисти', `brush${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
const id = await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const o = m.createSpatialObject('Кисти', 0, 0);
  window.__antiVoid.screen.get().session.client.createObject(o);
  await new Promise((r) => setTimeout(r, 600));
  return o.id;
});
for (const text of ['Меню', 'Редактор']) {
  await page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().includes(t)).click(), text);
  await sleep(800);
}
await page.evaluate((id) => window.__antiVoid.game.select(id), id);
await sleep(1000);
await page.evaluate(() => document.querySelector('.object-panel .draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 15000 });
await page.$eval('.draw-dialog .draw-expand', (b) => b.click());
await page.waitForSelector('.draw-full .draw-canvas');
await sleep(600);
// The PC form starts on «Карандаш» (26w49a): the pen's checks pick «Ручка» first.
check((await saved()).preset === 'pencil', 'the PC form starts on «Кисть: Карандаш»');
await openCard(false);
await clickIn('.draw-preset-pick', 'Ручка');
await closeCard();

log('the pen as it comes: tapers and the fake pressure');
await stroke(0.2);
const ends = [await thickness(0.13, 0.2), await thickness(0.5, 0.2), await thickness(0.87, 0.2)];
log('  start / middle / end', ends);
check(ends[1] > 10 && ends[0] < ends[1] * 0.7, `thinner where it starts (${ends[0]} < ${ends[1]})`);
check(ends[2] < ends[1] * 0.7, `thinner where it ends, once the mouse lifted (${ends[2]} < ${ends[1]})`);
await stroke(0.4, 0, 8);
const fast = await thickness(0.5, 0.4);
check(fast > 0 && fast < ends[1] * 0.8, `a fast stroke is thinner (${fast} < ${ends[1]})`);
// A tap: a whole dot, not a taper's tip.
const r = await box();
await page.mouse.click(r.x + r.w * 0.5, r.y + r.h * 0.55);
await sleep(300);
const dot = await thickness(0.5, 0.55);
check(dot >= ends[1] * 0.8, `a tap is a whole dot (${dot})`);

log('the ⚙ card: tapers and the fake pressure off, the line is even');
await openCard();
const card = await page.evaluate(() => {
  const c = document.querySelector('.draw-brush-popover');
  return { sliders: c.querySelectorAll('input[type="range"]').length, text: c.textContent };
});
check(card.sliders >= 5 && card.text.includes('Сужение в начале') && card.text.includes('Нажим для мыши и пальца'), `a card with the pen's settings (${card.sliders} sliders)`);
check((await presets()).join('|') === '*Ручка|Карандаш|Мягкая кисть', `the ready presets, the pen picked (${await presets()})`);
await page.screenshot({ path: `${OUT}/02-card.png` });
await slide('Сужение в начале', 0);
await slide('Сужение в конце', 0);
await page.evaluate(() => [...document.querySelectorAll('.draw-brush-popover label')].find((l) => l.textContent.includes('Нажим для мыши')).querySelector('input,button')?.click());
await sleep(200);
await closeCard();
await stroke(0.75);
const even = [await thickness(0.13, 0.75), await thickness(0.5, 0.75), await thickness(0.87, 0.75)];
log('  start / middle / end', even);
check(even[1] > 10 && Math.abs(even[0] - even[1]) <= 2 && Math.abs(even[2] - even[1]) <= 2, 'the same width all along');
await page.screenshot({ path: `${OUT}/01-strokes.png` });

await openCard();
await page.evaluate(() => [...document.querySelectorAll('.draw-brush-popover button')].find((b) => b.textContent.trim() === 'Сбросить').click());
await sleep(300);
check((await sliderValue('Сужение в начале')) === 50 && (await sliderValue('Сужение в конце')) === 100 && (await sliderValue('Вязкость')) === 10, '«Сбросить» puts the pen back');

log('presets of one\'s own');
await slide('Сужение в начале', 100);
await clickIn('.draw-brush-popover button', 'Сохранить как');
await sleep(200);
await page.$eval('.draw-preset-naming input', (i) => i.select());
await page.keyboard.type('Тушь');
await page.$eval('.draw-preset-icon', (b) => b.click());
await page.$eval('.draw-preset-icon', (b) => b.click());
await page.screenshot({ path: `${OUT}/06-naming.png` });
await page.keyboard.press('Enter');
await sleep(300);
await page.screenshot({ path: `${OUT}/04-presets.png` });
check((await presets()).join('|') === 'Ручка|Карандаш|Мягкая кисть|*Тушь', `«Тушь» saved and picked (${await presets()})`);
check((await sliderValue('Сужение в начале')) === 100 && (await page.$$('.draw-brush-popover input[type="range"]')).length === 9, 'it keeps the settings, the same set as every brush');
check((await saved()).ownPresets[0].icon === 'brushInk', `the icon picked by pressing it (marker → softBrush → ${(await saved()).ownPresets[0].icon})`);
await slide('Жёсткость', 0);
await sleep(200);
check((await saved()).ownPresets[0].dynamics.hardness === 0, 'a softer edge is just a setting');
await page.$eval('.draw-preset[data-own] [aria-label^="Переименовать"]', (b) => b.click());
await sleep(200);
await page.$eval('.draw-preset-naming input', (i) => i.select());
await page.keyboard.type('Акварель');
await page.keyboard.press('Enter');
await sleep(300);
check((await presets()).includes('*Акварель'), `renamed (${await presets()})`);
await clickIn('.draw-preset-pick', 'Ручка');
await sleep(200);
// The pen was changed before «Тушь» was saved from it; changing «Тушь» left it so.
check((await sliderValue('Сужение в начале')) === 100 && (await sliderValue('Мин. размер')) === 25, 'the pen kept its own settings');
await clickIn('.draw-brush-popover button', 'Сбросить');
await sleep(200);
await closeCard();
check((await page.$eval('.draw-tool[data-tool="brush"]', (b) => b.title)).includes('Ручка'), 'the brush button names the preset');
await openCard(false);
await page.screenshot({ path: `${OUT}/05-presets-closed.png` });
await closeCard();
const round = [];
for (let i = 0; i < 3; i++) {
  await page.keyboard.press('KeyB');
  await sleep(120);
  round.push((await saved()).preset);
}
check(round[0] === 'pencil' && round[1] === 'soft' && round[2].startsWith('own:'), `B goes round the presets, own ones too (${round})`);
await openCard(false);
await page.$eval('.draw-preset[data-own] [aria-label^="Удалить"]', (b) => b.click());
await sleep(200);
check((await presets()).length === 3 && (await saved()).ownPresets.length === 0, 'deleted');
await closeCard();

log('the pencil: one width all along, whatever the hand');
await openCard(false);
await clickIn('.draw-preset-pick', 'Карандаш');
await sleep(200);
await closeCard();
await stroke(0.92, 0, 8);
const pencil = [await thickness(0.13, 0.92), await thickness(0.5, 0.92), await thickness(0.87, 0.92)];
log('  start / middle / end, fast', pencil);
check(pencil[1] > 10 && Math.abs(pencil[0] - pencil[1]) <= 2 && Math.abs(pencil[2] - pencil[1]) <= 2, 'the pencil: the same width all along, even fast');

await page.keyboard.press('KeyN');
await sleep(300);
check(!(await page.$('.draw-full .draw-preview-btn')), 'the pixel pencil\'s circle opens nothing');
await page.keyboard.press('KeyE');
await sleep(300);
await openCard();
check((await page.$eval('.draw-brush-popover', (c) => c.textContent)).includes('Ластик') && !(await page.$('.draw-brush-popover .draw-preset')), 'the eraser\'s circle opens its settings alone');
await closeCard();
await page.keyboard.press('KeyB');
await sleep(300);

log('phone');
await page.setViewport({ width: 360, height: 740 });
await sleep(800);
if (await page.$('.draw-full-phone')) {
  await page.$eval('.draw-bar-size', (b) => b.click());
  await sleep(500);
  const sheet = await page.evaluate(() => document.querySelector('.draw-sheet[data-sheet="brush"]')?.querySelectorAll('.draw-preset').length ?? 0);
  check(sheet === 3, `the size button opens the presets (${sheet})`);
  await page.screenshot({ path: `${OUT}/03-phone.png` });
} else log('  (the editor stays the PC one after a resize: the phone is checked by hand)');

check(!errors.length, `no page errors (${errors.join(' | ')})`);
await browser.close();
log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);

// «Анимация»: a tall or wide frame stays inside its card and the preview (bug 2026-12-09), and
// «Рисовать кадры» takes the object's picture into the full-screen drawing editor.
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/anim-fit-draw.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/anim-fit-draw';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c, what) => (c ? log('  ✓', what) : (failures++, log('  ✗', what)));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe',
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
const shot = async (name) => (await sleep(400), await page.screenshot({ path: `${OUT}/${name}.png` }), log('shot', name));
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 15000 }, text, selector);
  await page.evaluate((t, s) => {
    const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
    els.sort((a, b) => a.textContent.length - b.textContent.length);
    els[0].click();
  }, text, selector);
  await sleep(500);
};
const nextFile = (w, h, color) =>
  page.evaluate((w, h, color) => {
    if (!window.__filePatched) {
      window.__filePatched = true;
      const click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        if (this.type !== 'file' || !window.__nextFile) return click.call(this);
        const dt = new DataTransfer();
        dt.items.add(window.__nextFile);
        window.__nextFile = null;
        this.files = dt.files;
        this.dispatchEvent(new Event('change'));
      };
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    return new Promise((r) => c.toBlob((b) => ((window.__nextFile = new File([b], 'f.png', { type: 'image/png' })), r()), 'image/png'));
  }, w, h, color);
/** Every frame canvas (cards + preview) lies inside its box's padding edge. */
const inside = () =>
  page.$$eval('.anim-dialog .anim-thumb-canvas, .anim-dialog .anim-preview-canvas', (cs) =>
    cs.map((c) => {
      const box = c.parentElement.getBoundingClientRect();
      const r = c.getBoundingClientRect();
      // object-fit: the drawn picture inside the canvas element box.
      const s = Math.min(r.width / c.width, r.height / c.height, 1);
      const w = c.width * s, h = c.height * s;
      const x = r.x + (r.width - w) / 2, y = r.y + (r.height - h) / 2;
      return { ok: x >= box.x - 0.5 && y >= box.y - 0.5 && x + w <= box.right + 0.5 && y + h <= box.bottom + 0.5, box: [box.width, box.height].map(Math.round), pic: [w, h].map(Math.round) };
    }),
  );

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Анимация', `anim${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
const id = await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const o = m.createSpatialObject('Бутылка', 0, 0);
  client.createObject(o);
  await new Promise((r) => setTimeout(r, 600));
  return o.id;
});
await clickText('Меню');
await clickText('Редактор');
await sleep(1000);
await page.evaluate((id) => window.__antiVoid.game.select(id), id);
await sleep(1200);
const openAnim = () => page.evaluate(() => [...document.querySelectorAll('.object-panel button')].find((b) => b.textContent.includes('Анимация...')).click());
await openAnim();
await page.waitForSelector('.anim-dialog');
await sleep(500);
// The bottle from the report: 108 × 406, then a wide one and a tiny one.
await nextFile(108, 406, '#d04040');
await page.$eval('.anim-dialog .anim-add', (b) => b.click());
await sleep(700);
let fit = await inside();
check(fit.length === 2 && fit.every((f) => f.ok), `a tall frame fits its card and the preview ${JSON.stringify(fit)}`);
await shot('01-tall');
await nextFile(400, 60, '#4060d0');
await page.$eval('.anim-dialog .anim-add', (b) => b.click());
await sleep(700);
await nextFile(12, 12, '#40a040');
await page.$eval('.anim-dialog .anim-add', (b) => b.click());
await sleep(700);
fit = await inside();
check(fit.every((f) => f.ok), `wide and tiny frames fit too ${JSON.stringify(fit)}`);
const cardH = await page.$$eval('.anim-dialog .anim-card', (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
check(new Set(cardH).size === 1, `cards stay square, one height ${JSON.stringify(cardH)}`);
await shot('02-mixed');
// Changed: «Рисовать кадры» asks first.
await clickText('Рисовать кадры', '.anim-dialog button');
await sleep(500);
await shot('03-asks');
check(await page.evaluate(() => document.body.textContent.includes('Выбросить изменения?')), 'with changes it asks first');
await clickText('Вернуться');
await clickText('Готово', '.anim-dialog button');
await sleep(2000);
await openAnim();
await page.waitForSelector('.anim-dialog');
await sleep(800);
await clickText('Рисовать кадры', '.anim-dialog button');
await sleep(2500);
check(!(await page.$('.anim-dialog')), 'the animation window closed');
check(!!(await page.$('.draw-dialog, .drawing-editor, [class*="draw-"]')), 'the drawing editor opened');
await shot('04-draw');
// The numbers beside the sliders are typed into in place.
const sizeValue = () => page.evaluate(() => {
  const l = [...document.querySelectorAll('.draw-slider')].find((x) => x.textContent.includes('Толщина'));
  return { text: l.querySelector('.draw-value-edit').textContent, range: l.querySelector('input[type=range]').value };
});
const before = await sizeValue();
const box = await page.evaluate(() => {
  const l = [...document.querySelectorAll('.draw-slider')].find((x) => x.textContent.includes('Толщина'));
  const r = l.querySelector('.draw-value-edit').getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
});
await page.mouse.click(box.x, box.y);
await sleep(300);
check(await page.evaluate(() => document.activeElement?.classList.contains('draw-value-edit')), 'a click puts the caret into the number');
await page.keyboard.type('25');
await shot('05-typing');
await page.keyboard.press('Enter');
await sleep(400);
const after = await sizeValue();
check(after.text === '25' && after.range === '25', `typed 25: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
// Opacity with its %: 40, then Esc keeps it.
const op = await page.evaluate(() => {
  const l = [...document.querySelectorAll('.draw-slider')].find((x) => x.textContent.includes('Непрозрачность'));
  const r = l.querySelector('.draw-value-edit').getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
});
await page.mouse.click(op.x, op.y);
await page.keyboard.type('40');
await page.keyboard.press('Enter');
await sleep(300);
await page.mouse.click(op.x, op.y);
await page.keyboard.type('7');
await page.keyboard.press('Escape');
await sleep(300);
const opText = await page.evaluate(() => [...document.querySelectorAll('.draw-slider')].find((x) => x.textContent.includes('Непрозрачность')).querySelector('.draw-value-edit').textContent);
check(opText === '40%', `opacity typed 40, Esc kept it: ${opText}`);
check(!!(await page.$('.draw-full, .draw-dock, .draw-full-side')), 'Esc in the number did not close the whole-screen editor');
await shot('06-typed');
check(!errors.length, `no page errors ${JSON.stringify(errors)}`);
log(failures ? `${failures} FAILED` : 'all good');
await browser.close();
process.exit(failures ? 1 : 0);

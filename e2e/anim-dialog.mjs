// «Анимация» (26w49a): the frames of a sheet as cards. Add from files, copy, take away, reorder,
// speed, direction; «Готово» packs one sheet. A Матия's part picks its states' frames by a click.
// Closing with changes asks first. PC and phone shots.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/anim-dialog.mjs          HEADED=1 to watch, GIF=1 to film
//   then: python e2e/frames2gif.py e2e/out/anim-dialog 0.6
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = process.env.OUT ?? (process.env.MOBILE === '1' ? 'e2e/out/anim-dialog-phone' : 'e2e/out/anim-dialog');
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
const MOBILE = process.env.MOBILE === '1';
await page.setViewport(MOBILE ? { width: 390, height: 844, hasTouch: true, isMobile: true } : { width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const shot = async (name) => {
  await sleep(400);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
/** GIF=1: screenshots in a loop while fn runs, for e2e/frames2gif.py. */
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
  await sleep(600);
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(500);
};
/** The next file picker gets a PNG of w × h in one colour (no OS window). */
const nextFile = (w, h, color) =>
  page.evaluate(
    (w, h, color) => {
      if (!window.__filePatched) {
        window.__filePatched = true;
        const click = HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click = function () {
          if (this.type !== 'file' || !window.__nextFile) return click.call(this);
          const f = window.__nextFile;
          window.__nextFile = null;
          const dt = new DataTransfer();
          dt.items.add(f);
          this.files = dt.files;
          this.dispatchEvent(new Event('change'));
        };
      }
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = color;
      g.beginPath();
      g.arc(w / 2, h / 2, Math.min(w, h) / 2.5, 0, Math.PI * 2);
      g.fill();
      return new Promise((r) => c.toBlob((b) => ((window.__nextFile = new File([b], 'f.png', { type: 'image/png' })), r()), 'image/png'));
    },
    w,
    h,
    color,
  );
const cards = () => page.$$eval('.anim-dialog .anim-card:not(.anim-add)', (els) => els.length);
const add = async (w, h, color) => {
  await nextFile(w, h, color);
  await page.$eval('.anim-dialog .anim-add', (b) => b.click());
  await sleep(500);
};

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });

// ── A Матия's part: states picked by a click ──
log('a part');
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
await clickText('Анимация...');
await page.waitForSelector('.anim-dialog');
await sleep(600);
const partCards0 = await cards();
for (const c of ['#e8584a', '#5aa8e6']) await add(40, 40, c);
check((await cards()) === partCards0 + 2, `two frames added (${partCards0} → ${await cards()})`);
check(!!(await page.$('.anim-dialog .segmented')), 'a part shows the states');
// A part's window is the full one: it starts on «Кадры»; «стоит» picks the frames.
await clickText('стоит', '.anim-dialog .segmented button');
const last = (await cards()) - 1;
await page.evaluate((i) => document.querySelectorAll('.anim-dialog .anim-card:not(.anim-add)')[i].click(), last);
await sleep(200);
check((await page.$$eval('.anim-dialog .anim-card[data-picked]', (e) => e.length)) === 1, 'a click on a frame puts it into «стоит»');
await shot('01-part-states');
await clickText('Готово', '.anim-dialog button');
await sleep(1200);
// The editor keeps its draft to itself: open the window again and read it back.
await clickText('Анимация...');
await page.waitForSelector('.anim-dialog .segmented');
await clickText('стоит', '.anim-dialog .segmented button');
await page.waitForFunction((n) => document.querySelectorAll('.anim-dialog .anim-card:not(.anim-add)').length === n, { timeout: 10000 }, last + 1).catch(() => null);
await sleep(300);
const picked = await page.$$eval('.anim-dialog .anim-card:not(.anim-add)', (els) => els.map((e) => e.hasAttribute('data-picked')));
check(picked.length === last + 1 && picked[last] && picked.filter(Boolean).length === 1, `the part took the sheet and its «стоит» frame (${JSON.stringify(picked)})`);
await clickText('Отмена', '.anim-dialog button');
await sleep(400);

// ── An object: add, copy, remove, reorder, speed, direction ──
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Анимация', `anim${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('an object');
const id = await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const o = m.createSpatialObject('Анимация', 0, 0);
  client.createObject(o);
  await new Promise((r) => setTimeout(r, 600));
  return o.id;
});
await clickText('Меню');
await clickText('Редактор');
await sleep(1000);
await page.evaluate((id) => window.__antiVoid.game.select(id), id);
await sleep(1200);
await page.evaluate(() => [...document.querySelectorAll('.object-panel button')].find((b) => b.textContent.includes('Анимация...')).click());
await page.waitForSelector('.anim-dialog');
await sleep(500);
check((await cards()) === 0 && !!(await page.$('.anim-preview[data-empty]')), 'no picture yet: no frames, the preview says so');
await shot('02-object-empty');
await film('simple', async () => {
for (const c of ['#e8584a', '#6fbf5a', '#5aa8e6']) await add(48, 48, c);
await add(80, 40, '#d9a640');
check((await cards()) === 4, `four frames (${await cards()})`);
check(!!(await page.$('.anim-dialog .note')), 'a frame of another size: the note says it is fitted');
await page.$eval('.anim-dialog .anim-card:not(.anim-add) [aria-label="Дублировать кадр"]', (b) => b.click());
await sleep(300);
check((await cards()) === 5, 'the copy button doubles a frame');
await page.evaluate(() => [...document.querySelectorAll('.anim-dialog .anim-card:not(.anim-add)')].at(-1).querySelector('.anim-op-danger').click());
await sleep(300);
check((await cards()) === 4, 'the × takes a frame away');
// Drag the last card (blue) onto the first.
const boxes = await page.$$eval('.anim-dialog .anim-card:not(.anim-add)', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
const lastBefore = await page.$$eval('.anim-dialog .anim-card:not(.anim-add) canvas', (cs) => cs.at(-1).toDataURL());
const [from, to] = [boxes.at(-1), boxes[0]];
await page.mouse.move(from.x, from.y);
await page.mouse.down();
for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
await page.mouse.up();
await sleep(500);
const order = await page.$$eval('.anim-dialog .anim-card:not(.anim-add) canvas', (cs) => cs.map((c) => c.toDataURL()));
check(order[0] === lastBefore && order.at(-1) !== lastBefore, 'dragging a card moves the frame');
await shot('03-object-frames');
});
await page.evaluate(() => {
  const r = document.querySelector('.anim-dialog .slider input[type="range"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '12');
  r.dispatchEvent(new Event('input', { bubbles: true }));
  r.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(200);
check((await page.$eval('.anim-ms', (e) => e.textContent)).includes('83'), 'the speed says how long a frame lasts');
// Closing with changes asks first; «Вернуться» keeps them.
await clickText('Отмена', '.anim-dialog button');
await sleep(400);
check(await page.evaluate(() => document.body.textContent.includes('Выбросить изменения?')), 'closing with changes asks first');
await shot('04-leave-asks');
await clickText('Вернуться');
await sleep(300);
check((await cards()) === 4, 'back: the frames are still there');
await clickText('Готово', '.anim-dialog button');
await page.waitForFunction((id) => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.id === id)?.sprite.frameCount === 4, { timeout: 15000 }, id).catch(() => null);
const sprite = await page.evaluate((id) => {
  const o = window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.id === id);
  return { n: o.sprite.frameCount, w: o.sprite.frameWidth, h: o.sprite.frameHeight, fps: o.sprite.fps, vertical: !!o.sprite.vertical };
}, id);
check(sprite.n === 4 && sprite.w === 48 && sprite.h === 48 && sprite.fps === 12, `the object plays the sheet ${JSON.stringify(sprite)}`);
await page.evaluate(() => [...document.querySelectorAll('.object-panel button')].find((b) => b.textContent.includes('Анимация...')).click());
await page.waitForFunction(() => document.querySelectorAll('.anim-dialog .anim-card:not(.anim-add)').length === 4, { timeout: 10000 }).catch(() => null);
check((await cards()) === 4, 'opened again: the same four frames');
await shot('05-object-reopened');
// «Кадров в листе»: the picture cut again, here into two frames of 96 px.
let cutW = [];
await film('cut', async () => {
const cutTo = async (n) => {
  await page.click('.anim-cut input');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.type(String(n));
  await page.keyboard.press('Enter');
  await sleep(200);
};
await cutTo(2);
await clickText('Разрезать', '.anim-dialog button');
await sleep(500);
cutW = await page.$$eval('.anim-dialog .anim-card:not(.anim-add) canvas', (cs) => cs.map((c) => c.width));
check(cutW.length === 2 && cutW[0] === 96, `«Разрезать» cuts the sheet into 2 frames of 96 px (${JSON.stringify(cutW)})`);
await cutTo(5);
await clickText('Разрезать', '.anim-dialog button');
await sleep(300);
check(await page.evaluate(() => document.querySelector('.anim-dialog')?.textContent.includes('не делится')), 'a count that does not divide the width says so');
});
await clickText('Отмена', '.anim-dialog button');
await clickText('Выбросить');
check(!(await page.evaluate(() => document.querySelector('.object-panel').textContent.includes('Кадров в листе'))), 'the object panel has no «Кадров в листе» any more');
await page.evaluate(() => [...document.querySelectorAll('.object-panel button')].find((b) => b.textContent.includes('Анимация...')).click());
await page.waitForFunction(() => document.querySelectorAll('.anim-dialog .anim-card:not(.anim-add)').length === 4, { timeout: 10000 }).catch(() => null);

// ── The full editor: many frames, picking, reverse, there and back, stepping ──
log('the full editor');
await page.evaluate(() => [...document.querySelectorAll('.object-panel button')].find((b) => b.textContent.trim() === 'Полный')?.click());
await sleep(600);
await page.evaluate(() => [...document.querySelectorAll('.object-panel button')].find((b) => b.textContent.includes('Анимация...')).click());
await page.waitForFunction(() => document.querySelectorAll('.anim-dialog[data-full] .anim-card:not(.anim-add)').length === 4, { timeout: 10000 }).catch(() => null);
check(!!(await page.$('.anim-dialog[data-full]')), 'the full editor opens the full window');
const info = await page.$eval('.anim-info', (e) => e.textContent).catch(() => '');
check(!!(await page.$('.anim-transport')) && info.includes('192×48'), `frame and sheet sizes shown (${info})`);
const sig = () => page.$$eval('.anim-dialog .anim-card:not(.anim-add) canvas', (cs) => cs.map((c) => c.toDataURL().slice(-40)));
const before = await sig();
const card = (i) => page.$$('.anim-dialog .anim-card:not(.anim-add)').then((l) => l[i]);
await film('full', async () => {
await (await card(0)).click();
await page.keyboard.down('Shift');
await (await card(2)).click();
await page.keyboard.up('Shift');
await sleep(200);
check((await page.$eval('.anim-selcount', (e) => e.textContent)).includes('3'), 'Shift-click picks a run of three');
check((await page.$$eval('.anim-card:not(.anim-add)', (els) => [...els].findIndex((e) => e.hasAttribute('data-playing')) + 1)) === 3, 'a click shows that frame and stops');
await clickText('Развернуть', '.anim-selbar button');
const rev = await sig();
check(rev[0] === before[2] && rev[2] === before[0] && rev[3] === before[3], 'Развернуть turns the picked run around');
await clickText('Туда-обратно', '.anim-selbar button');
check((await cards()) === 5, `Туда-обратно adds the middle back (${await cards()})`);
await page.keyboard.press('ArrowLeft');
await sleep(150);
check((await page.$$eval('.anim-card:not(.anim-add)', (els) => [...els].findIndex((e) => e.hasAttribute('data-playing')) + 1)) === 2, '← steps one frame back');
check(!!(await page.$('.anim-card[data-playing]')), 'the shown frame is marked in the strip');
await page.keyboard.down('Control');
await page.keyboard.press('KeyA');
await page.keyboard.up('Control');
await sleep(150);
check((await page.$eval('.anim-selcount', (e) => e.textContent)).includes('5'), 'Ctrl+A picks all');
await (await card(4)).click();
await page.keyboard.press('Delete');
await sleep(250);
check((await cards()) === 4, 'Delete takes the picked frame away');
await shot('08-full');
for (let k = 0; k < 6; k++) await add(24, 24, ['#e8584a', '#6fbf5a', '#5aa8e6'][k % 3]);
await page.evaluate(() => [...document.querySelectorAll('.anim-selbar button')].find((b) => b.textContent.includes('Выбрать все'))?.click());
await sleep(200);
await page.$eval('.anim-selbar [aria-label="Дублировать кадр"]', (b) => b.click());
await sleep(200);
await page.evaluate(() => [...document.querySelectorAll('.anim-selbar button')].find((b) => b.textContent.includes('Выбрать все'))?.click());
await sleep(200);
await page.$eval('.anim-selbar [aria-label="Дублировать кадр"]', (b) => b.click());
await sleep(400);
const nMany = await cards();
check(nMany >= 33 && (await page.$eval('.anim-strip', (e) => e.dataset.density)) === 'small', `many frames: small cards (${nMany})`);
await page.evaluate(() => [...document.querySelectorAll('.anim-selbar button')].find((b) => b.textContent.includes('Снять'))?.click());
await shot('09-full-many');
});
await clickText('Отмена', '.anim-dialog button');
await clickText('Выбросить');

check(!errors.length, `no page errors ${JSON.stringify(errors)}`);
log(failures ? `FAILED: ${failures}` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);

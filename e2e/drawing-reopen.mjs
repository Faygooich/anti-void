// Opening a picture again (26w49a step 6): a drawing made here opens with its layers and frames
// (kept on this device beside the asset), «i» by «Слои» says so; an old sheet not drawn here opens
// cut into its frames at its own size with its speed; a picture bigger than the editor takes opens
// smaller with a note; «Очистить слой» in the layers' row.
// Uses the Pages edition:  npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/drawing-reopen.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/drawing-reopen';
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
await page.setViewport({ width: 1366, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const shot = async (name) => {
  await sleep(350);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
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
const objectOf = (id) =>
  page.evaluate(async (id) => {
    const o = window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.id === id);
    return { asset: o.sprite.assetId, frames: o.sprite.frameCount, fps: o.sprite.fps };
  }, id);
/** Opens the selected object's pencil and the whole screen. */
async function openFull() {
  await page.evaluate(() => document.querySelector('.object-panel .draw-open-btn').click());
  await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 15000 });
  await sleep(500);
  await page.$eval('.draw-dialog .draw-expand', (b) => b.click());
  await page.waitForSelector('.draw-full .draw-frames');
  await sleep(500);
}
async function done() {
  await clickText('Свернуть', '.draw-full button');
  await sleep(400);
  await clickText('Готово', '.draw-dialog button');
  await sleep(1200);
}
async function cancel() {
  await clickText('Свернуть', '.draw-full button');
  await sleep(300);
  await clickText('Отмена', '.draw-dialog button');
  await sleep(400);
  // The leave question, if something was done.
  if (await page.$('[role="alertdialog"]')) await clickText('Выбросить', '[role="alertdialog"] button').catch(() => undefined);
  await sleep(400);
}
async function stroke(u0, v) {
  const r = await page.$eval('.draw-full .draw-canvas', (c) => {
    const b = c.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  });
  await page.mouse.move(r.x + r.w * u0, r.y + r.h * v);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w * (u0 + 0.4), r.y + r.h * v, { steps: 10 });
  await page.mouse.up();
  await sleep(300);
}
const layers = () => page.$$eval('.draw-full .draw-dock .draw-layer', (ls) => ls.map((l) => l.querySelector('.draw-layer-name')?.textContent.trim() ?? l.querySelector('.draw-layer-rename')?.value.trim()));
const frameTabs = () => page.$$eval('.draw-full .draw-frame-tab', (t) => t.length);
const size = () => page.$eval('.draw-full .draw-canvas', (c) => [c.width, c.height]);

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.createMatia({ kind: 'home' });
});
await sleep(1200);
await page.evaluate(async () => {
  const a = window.__antiVoid;
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Слои', `reopen${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

/** A new object in the room, with `sprite` over the empty one. */
const makeObject = (name, sprite) =>
  page.evaluate(
    async (name, sprite) => {
      const m = await import('/src/model/subspace.ts');
      const client = window.__antiVoid.screen.get().session.client;
      const o = m.createSpatialObject(name, 0, 0);
      if (sprite) o.sprite = { ...o.sprite, ...sprite };
      client.createObject(o);
      await new Promise((r) => setTimeout(r, 600));
      return o.id;
    },
    name,
    sprite,
  );
const select = async (id) => {
  await page.evaluate((id) => window.__antiVoid.game.select(id), id);
  await sleep(1000);
};
/** A PNG `w` × `h` with `n` bands of colour side by side, as an asset. */
const pngAsset = (w, h, n) =>
  page.evaluate(
    async (w, h, n) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      const colors = ['#e8594a', '#58a7e5', '#6fbf5a', '#f0c94a'];
      for (let i = 0; i < n; i++) {
        g.fillStyle = colors[i % colors.length];
        g.fillRect((i * w) / n + 2, 2, w / n - 4, h - 4);
      }
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      return (await window.__antiVoid.persistence.assets.importFile(blob, 'sheet.png', 'image')).id;
    },
    w,
    h,
    n,
  );

await clickText('Меню');
await clickText('Редактор');
await sleep(1000);

// ── A drawing made here: two layers, two frames ──
const drawn = await makeObject('Рисунок');
await select(drawn);
await openFull();
check(!!(await page.$('.draw-full .draw-dock-layers .info-tip')), '«i» by «Слои»');
await stroke(0.1, 0.3);
await page.$eval('.draw-full [aria-label="Новый слой (Shift+N)"]', (b) => b.click());
await sleep(300);
await stroke(0.1, 0.6);
await page.$eval('.draw-full .draw-frames [aria-label="Новый кадр"]', (b) => b.click());
await sleep(300);
await stroke(0.3, 0.5);
const before = { layers: await layers(), frames: await frameTabs(), size: await size() };
log('  drawn', JSON.stringify(before));
await shot('01-drawn');
await done();
const first = await objectOf(drawn);
check(!!first.asset && first.frames === 2, `the object took a 2-frame sheet ${JSON.stringify(first)}`);
// The record is written once the asset is in: give it a moment.
await sleep(800);
await openFull();
const again = { layers: await layers(), frames: await frameTabs(), size: await size() };
log('  reopened', JSON.stringify(again));
check(JSON.stringify(again.layers) === JSON.stringify(before.layers), `the layers came back as they were ${JSON.stringify(again.layers)}`);
check(!again.layers.includes('Картинка'), 'no flat «Картинка» layer');
check(again.frames === 2, 'both frames came back');
check(again.size[0] === before.size[0] && again.size[1] === before.size[1], `the same canvas ${again.size}`);
check(await page.$eval('.draw-full [aria-label^="Отменить"]', (b) => b.disabled).catch(() => false), 'opening is not a step to undo');
await shot('02-reopened-layers');
// «Очистить слой» in the layers' row.
const clear = await page.$('.draw-full .draw-dock .draw-layers-clear');
check(!!clear, '«Очистить слой» in the layers row');
if (clear) {
  await clear.click();
  await sleep(300);
  check(await page.$eval('.draw-full .draw-dock .draw-layers-clear', (b) => b.disabled), 'the layer is clear after it');
}
await shot('03-layer-cleared');
await cancel();

// ── An old sheet not drawn here: cut into its frames, at its own size, its speed ──
const sheetAsset = await pngAsset(96, 32, 3);
const sheet = await makeObject('Лист', { assetId: sheetAsset, frameWidth: 32, frameHeight: 32, frameCount: 3, fps: 5 });
await select(sheet);
await openFull();
const s = { layers: await layers(), frames: await frameTabs(), size: await size(), fps: await page.$eval('.draw-full .draw-fps-input', (i) => i.value) };
log('  old sheet', JSON.stringify(s));
check(s.frames === 3, 'three frames');
check(s.size[0] === 32 && s.size[1] === 32, `one frame's size, 32×32 (${s.size})`);
check(s.layers.includes('Картинка'), 'the picture in «Картинка»');
check(s.fps === '5', 'the sheet\'s speed, 5 per second');
const colours = await page.evaluate(async () => {
  const out = [];
  for (const tab of document.querySelectorAll('.draw-full .draw-frame-tab')) {
    tab.click();
    await new Promise((r) => setTimeout(r, 250));
    const c = document.querySelector('.draw-full .draw-canvas');
    out.push([...c.getContext('2d').getImageData(16, 16, 1, 1).data].slice(0, 3).join(','));
  }
  return out;
});
check(colours[0] !== colours[1] && colours[1] !== colours[2], `each frame its own band ${JSON.stringify(colours)}`);
await shot('04-old-sheet');
await cancel();

// ── Bigger than the editor takes: smaller, with a note ──
const bigAsset = await pngAsset(2400, 800, 1);
const big = await makeObject('Большой', { assetId: bigAsset, frameWidth: 2400, frameHeight: 800, frameCount: 1 });
await select(big);
await page.evaluate(() => document.querySelector('.object-panel .draw-open-btn').click());
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 15000 });
await sleep(600);
const bigSize = await page.$eval('.draw-dialog .draw-canvas', (c) => [c.width, c.height]);
const note = await page.evaluate(() => [...document.querySelectorAll('.draw-dialog .note')].map((n) => n.textContent).join(' '));
check(Math.max(...bigSize) <= 1024 && Math.abs(bigSize[0] / bigSize[1] - 3) < 0.02, `made smaller, same shape (${bigSize})`);
check(note.includes('уменьшенной'), `the note says so («${note.trim()}»)`);
await shot('05-big');

check(!errors.length, `no page errors (${errors.join(' | ')})`);
await browser.close();
log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);

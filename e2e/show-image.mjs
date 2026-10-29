// «Показать изображение»: the picture stands in the middle of the window whatever menu or window is
// open, and "Размер" scales it in percent of the uploaded picture, keeping its proportions.
// The Pages edition: PAGES=1 BASE=http://127.0.0.1:5192/ node e2e/show-image.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const OUT = 'e2e/out/show-image';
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
page.setDefaultNavigationTimeout(500000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

const press = async (code) => {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.down(code);
  await sleep(80);
  await page.keyboard.up(code);
  await sleep(250);
};

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 500000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  await a.createSubspace('Картинка', 'img_e2e', null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

// A 200x100 picture (2:1), a counter with a menu, a button with the picture at 50%, 100% and 300%.
const ids = await page.evaluate(async () => {
  const a = window.__antiVoid;
  const m = await import('/src/model/subspace.ts');
  const client = a.screen.get().session.client;
  const c = document.createElement('canvas');
  c.width = 200;
  c.height = 100;
  const g = c.getContext('2d');
  g.fillStyle = '#c0392b';
  g.fillRect(0, 0, 200, 100);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 100, 50);
  g.font = 'bold 40px sans-serif';
  g.fillText('2:1', 60, 70);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const pic = (await a.persistence.assets.importFile(new File([blob], 'wide.png', { type: 'image/png' }), 'wide.png', 'image')).id;
  const counter = m.createSpatialObject('Стойка', -1.5, -1);
  counter.id = 'o_counter';
  const show = (size, offsetX, offsetY) => ({ type: 'showImage', assetId: pic, seconds: 30, ...(size ? { size } : {}), ...(offsetX ? { offsetX } : {}), ...(offsetY ? { offsetY } : {}) });
  counter.rules = [
    { id: 'menu', enabled: true, trigger: { type: 'interact' }, conditions: [], cooldown: 0, actions: [{ type: 'showMenu', title: 'Кофейня', text: 'Что будешь?', buttons: [{ label: 'Кофе', price: '', image: null, signal: '' }, { label: 'Ничего', price: '', image: null, signal: '' }] }] },
    { id: 's50', enabled: true, trigger: { type: 'interact' }, conditions: [], cooldown: 0, actions: [show(50)] },
    { id: 's200', enabled: true, trigger: { type: 'interact' }, conditions: [], cooldown: 0, actions: [show(200)] },
    { id: 'off', enabled: true, trigger: { type: 'interact' }, conditions: [], cooldown: 0, actions: [show(100, 10, -20)] },
    { id: 's1000', enabled: true, trigger: { type: 'interact' }, conditions: [], cooldown: 0, actions: [show(1000)] },
  ];
  client.createObject(counter);
  await new Promise((r) => setTimeout(r, 800));
  return { pic };
});
log('asset', ids.pic);

/** The overlay's picture: its centre against the window's centre, and its proportions. */
const measure = () =>
  page.evaluate(() => {
    const img = document.querySelector('.image-overlay img');
    if (!img) return null;
    const r = img.getBoundingClientRect();
    return { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight, nw: img.naturalWidth, nh: img.naturalHeight };
  });
const clearImage = async () => {
  await page.evaluate(() => window.__antiVoid.game.stores.image.set(null));
  await sleep(150);
};
const check = async (name, expectSize) => {
  const m = await measure();
  log(name, JSON.stringify(m));
  if (!m) return fail(`${name}: no picture`);
  if (Math.abs(m.cx - m.vw / 2) > 2 || Math.abs(m.cy - m.vh / 2) > 2) fail(`${name}: picture is not in the middle (${m.cx},${m.cy} vs ${m.vw / 2},${m.vh / 2})`);
  if (Math.abs(m.w / m.h - m.nw / m.nh) > 0.03) fail(`${name}: proportions changed (${m.w}x${m.h})`);
  if (expectSize && Math.abs(m.w - expectSize) > 2) fail(`${name}: width ${m.w}, expected ${expectSize}`);
  return m;
};
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const openMenu = async () => {
  await page.evaluate(() => window.__antiVoid.screen.get().session.client.interact('o_counter', 'interact', 'menu'));
  await page.waitForSelector('.prompt-card', { timeout: 10000 });
  await sleep(1200);
};

const both = [
  ['desktop', { width: 1366, height: 768 }],
  ['phone', { width: 390, height: 844 }],
];
for (const [label, vp] of both) {
  await page.setViewport(vp);
  await sleep(600);
  // Without a menu.
  await page.evaluate(async (id) => {
    const url = await window.__antiVoid.persistence.assets.url(id);
    window.__antiVoid.game.stores.image.set({ url, until: performance.now() + 60000 });
  }, ids.pic);
  await sleep(500);
  await check(`${label} no menu`);
  await shot(`${label}-no-menu`);
  await clearImage();
  // With the menu open: the picture is shown by the menu's own button, like a player would get it.
  await openMenu();
  await page.evaluate(async (id) => {
    const url = await window.__antiVoid.persistence.assets.url(id);
    window.__antiVoid.game.stores.image.set({ url, until: performance.now() + 60000 });
  }, ids.pic);
  await sleep(500);
  await check(`${label} with menu`);
  await shot(`${label}-with-menu`);
  await clearImage();
  await press('Escape');
  await sleep(300);
}

// «Размер»: through the real action, in percent of the uploaded picture (200x100 here).
await page.setViewport({ width: 1366, height: 768 });
await sleep(600);
for (const [rule, want] of [['s50', 100], ['s200', 400], ['s1000', null]]) {
  await page.evaluate((r) => window.__antiVoid.screen.get().session.client.interact('o_counter', 'interact', r), rule);
  await sleep(1500);
  const m = await check(`size ${rule}`, want);
  if (!want && m && (m.w > m.vw || m.h > m.vh)) fail(`size ${rule}: bigger than the window`);
  await shot(`size-${rule}`);
  await clearImage();
}
// «Сдвиг»: 10% of the width right, 20% of the height up from the middle.
await page.evaluate(() => window.__antiVoid.screen.get().session.client.interact('o_counter', 'interact', 'off'));
await sleep(1500);
const off = await measure();
log('offset', JSON.stringify(off));
if (!off) fail('offset: no picture');
else {
  const dx = off.cx - off.vw / 2;
  const dy = off.cy - off.vh / 2;
  if (Math.abs(dx - off.vw * 0.1) > 3 || Math.abs(dy + off.vh * 0.2) > 3) fail(`offset: moved by ${dx},${dy}`);
}
await shot('offset');
await clearImage();
log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();

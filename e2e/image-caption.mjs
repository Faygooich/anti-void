// «Подпись» of «Показать изображение»: a line under the picture shown over the screen.
//   PAGES=1 BASE=http://127.0.0.1:5195/ node e2e/image-caption.mjs      (Pages edition, no server)
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5195/';
const OUT = 'e2e/out/image-caption';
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
  headless: process.env.HEADED === '0',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  await a.createSubspace('Подписи', 'caps_e2e', null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

await page.evaluate(async () => {
  const a = window.__antiVoid;
  const m = await import('/src/model/subspace.ts');
  const client = a.screen.get().session.client;
  // A key on a paper tag, drawn here: a thing to look over.
  const c = document.createElement('canvas');
  c.width = 420;
  c.height = 300;
  const g = c.getContext('2d');
  g.fillStyle = '#e8dcc0';
  g.fillRect(0, 0, 420, 300);
  g.strokeStyle = '#2c2a27';
  g.lineWidth = 6;
  g.strokeRect(6, 6, 408, 288);
  g.beginPath();
  g.arc(130, 150, 56, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(130, 150, 20, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.moveTo(186, 150); g.lineTo(360, 150); g.moveTo(320, 150); g.lineTo(320, 200); g.moveTo(350, 150); g.lineTo(350, 190);
  g.stroke();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const pic = (await a.persistence.assets.importFile(new File([blob], 'key.png', { type: 'image/png' }), 'key.png', 'image')).id;
  const mk = (id, name, x, caption, style = {}) => {
    const o = m.createSpatialObject(name, x, -1);
    o.id = id;
    o.rules = [{ id: 'r', enabled: true, trigger: { type: 'interact' }, conditions: [], cooldown: 0, actions: [{ type: 'showImage', assetId: pic, seconds: 30, size: 100, offsetX: 0, offsetY: 0, ...(caption !== undefined ? { caption } : {}), ...style }] }];
    client.createObject(o);
  };
  mk('o_short', 'Ключ', -2, 'Старый латунный ключ. На бирке выцарапано: «3».', { captionFont: 'p:caveat', captionColor: '#a33b2b' });
  mk('o_long', 'Ключ длинный', 0, 'Тяжёлый латунный ключ с зазубренной бородкой. Кольцо стёрто от частых рук, а на бирке кто-то давно выцарапал одну цифру: «3». Судя по запаху, им давно никто не пользовался.');
  mk('o_none', 'Ключ без подписи', 2, undefined);
  await new Promise((r) => setTimeout(r, 800));
});

const show = async (id, name) => {
  await page.evaluate((i) => window.__antiVoid.screen.get().session.client.interact(i, 'interact'), id);
  await page.waitForSelector('.image-overlay', { timeout: 10000 });
  await sleep(1200);
  const info = await page.evaluate(() => {
    const cap = document.querySelector('.image-overlay-caption');
    const img = document.querySelector('.image-overlay img').getBoundingClientRect();
    const c = cap?.getBoundingClientRect();
    return { caption: cap?.textContent ?? null, under: c ? c.top >= img.bottom - 1 : null, inside: c ? c.bottom <= innerHeight && c.left >= 0 && c.right <= innerWidth : null };
  });
  log(name, JSON.stringify(info));
  await shot(name);
  await page.keyboard.press('Escape');
  await sleep(500);
  return info;
};
const a = await show('o_short', '01-short');
if (!a.caption || !a.under || !a.inside) fail('short caption wrong');
const b = await show('o_long', '02-long');
if (!b.caption || !b.under || !b.inside) fail('long caption wrong');
const c = await show('o_none', '03-none');
if (c.caption !== null) fail('a caption without one');

// The editor: the step's fields in the object's card («Поведение»).
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate((t, s) => [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t)).sort((x, y) => x.textContent.length - y.textContent.length)[0].click(), text, selector);
  await sleep(600);
};
await clickText('Меню');
await clickText('Редактор');
await sleep(800);
await page.evaluate(() => window.__antiVoid.game.select('o_short'));
await sleep(900);
await clickText('Поведение', '.editor-tabs-row button');
await sleep(500);
// Unfold the rule with the chevron at the right of its header.
await page.mouse.click(1300, 405);
await sleep(900);
await page.evaluate(() => [...document.querySelectorAll('.field')].find((x) => x.textContent.includes('Подпись'))?.scrollIntoView({ block: 'center' }));
await sleep(400);
await shot('04-editor');
const font = await page.evaluate(() => [...document.querySelectorAll('.field')].find((f) => f.textContent.includes('Шрифт подписи'))?.querySelector('button'));
await page.evaluate(() => {
  const f = [...document.querySelectorAll('.field')].find((x) => x.textContent.includes('Шрифт подписи'));
  f?.scrollIntoView();
  f?.querySelector('button')?.click();
});
await sleep(900);
await shot('05-editor-font-list');
log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();

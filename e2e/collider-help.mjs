// The help cards «i» of the collider (auto and manual) and of the hitbox in the room editor.
//   npx vite --mode pages --host 127.0.0.1 --port 5207
//   BASE=http://127.0.0.1:5207/ node e2e/collider-help.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5207/';
const OUT = 'e2e/out/collider-help';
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
  await a.createSubspace('Коллайдеры', `co${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

const shot = async (name) => {
  await sleep(400);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim() === t || e.getAttribute('aria-label') === t), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => [...document.querySelectorAll(s)].filter((e) => e.textContent.trim() === t || e.getAttribute('aria-label') === t)[0].click(),
    text,
    selector,
  );
  await sleep(500);
};
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  client.createObject({ ...m.createSpatialObject('Ящик', -1.6, -0.6), collision: { enabled: true, width: 1, depth: 1 } });
  await new Promise((r) => setTimeout(r, 700));
});
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await page.evaluate(() => {
  const s = window.__antiVoid.screen.get().session.client.state.subspace;
  window.__antiVoid.game.select(s.objects.find((o) => o.name === 'Ящик').id);
});
await sleep(1000);
await clickText('Полный');
await clickText('Поведение');
const tip = async (what, name) => {
  const ok = await page.evaluate((w) => {
    const b = [...document.querySelectorAll('.info-tip')].find((e) => (e.getAttribute('aria-label') ?? '').includes(w));
    if (!b) return false;
    b.scrollIntoView({ block: 'center' });
    b.click();
    return true;
  }, what);
  if (!ok) fail('no tip for ' + what);
  await sleep(700);
  await shot(name);
  const text = await page.evaluate(() => document.querySelector('.info-card')?.textContent ?? '');
  log(name, text);
  await page.keyboard.press('Escape');
  await sleep(400);
};
await tip('Коллайдер', '01-collider-auto');
await clickText('Ручной коллайдер');
await sleep(600);
await tip('Коллайдер', '02-collider-manual');
await clickText('Ещё');
await sleep(500);
await tip('Хитбокс', '03-hitbox');
// «Поворот к камере» lives in «Вид» now, not in «Место».
const hasBillboard = () => page.evaluate(() => [...document.querySelectorAll('.field-label, label, span')].some((e) => e.textContent.trim() === 'Поворот к камере'));
await clickText('Место');
if (await hasBillboard()) fail('«Поворот к камере» is still in «Место»');
await clickText('Вид');
if (!(await hasBillboard())) fail('«Поворот к камере» is not in «Вид»');
await page.evaluate(() => [...document.querySelectorAll('.info-tip')].find((e) => (e.getAttribute('aria-label') ?? '').includes('Поворот к камере'))?.scrollIntoView({ block: 'center' }));
await shot('04-look-billboard');
log('errors', errors.length, errors.slice(0, 3));
await browser.close();

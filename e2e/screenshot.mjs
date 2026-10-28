// Hiding the interface (F1 / menu; a phone gets an eye button back) and the screenshot dialog
// (a sharper picture drawn again on the device, and a GIF of a few seconds).
// Uses the Pages edition: npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/screenshot.mjs          HEADED=1 to watch
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseGIF, decompressFrames } from 'gifuct-js';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/screenshot';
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
});
const errors = [];

async function enterRoom(query) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${BASE}?e2e=1${query}`).catch(() => page.goto(`${BASE}?e2e=1${query}`));
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
    await a.createSubspace('Скрин', `shot${Math.random().toString(36).slice(2, 8)}`, null);
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  await sleep(1500);
  return page;
}

const shot = async (page, name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (page, text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(600);
};
const count = (page, sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
/** The preview's file, saved next to the shots. */
const savePreview = async (page, name) => {
  const { b64, w, h } = await page.evaluate(async () => {
    const img = document.querySelector('.shot-preview');
    const buf = await (await fetch(img.src)).arrayBuffer();
    let s = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { b64: btoa(s), w: img.naturalWidth, h: img.naturalHeight };
  });
  const bytes = Buffer.from(b64, 'base64');
  writeFileSync(`${OUT}/${name}`, bytes);
  log('saved', name, `${w}×${h}`, `${Math.round(bytes.length / 1024)} KB`);
  return { bytes, w, h };
};

// ── PC ─────────────────────────────────────────────────────
const page = await enterRoom('');
await page.evaluate(() => window.__antiVoid.screen.get().session.client.sendChat('Привет! Это реплика для снимка'));
await sleep(700);
await shot(page, '01-normal');

await page.keyboard.press('F1');
await sleep(500);
if ((await count(page, '.hud-br')) || (await count(page, '.labels')) || (await count(page, '.chat, .chat-panel'))) fail('F1 left interface on screen');
const hint = await page.evaluate(() => document.querySelector('.hint-pill')?.textContent ?? '');
if (!hint.includes('F1')) fail(`no "F1 — bring back" hint: ${hint}`);
await shot(page, '02-hidden-f1-hint');
await sleep(3300);
if (await count(page, '.hint-pill')) fail('hint did not go away');
await shot(page, '03-hidden-clean');
await page.keyboard.press('F1');
await sleep(500);
if (!(await count(page, '.hud-br'))) fail('F1 did not bring the interface back');

await clickText(page, 'Меню');
await clickText(page, 'Скрыть интерфейс', '.menu-pop button');
if (await count(page, '.hud-br')) fail('menu item did not hide the interface');
await page.keyboard.press('F1');
await sleep(400);
if (!(await count(page, '.hud-br'))) fail('F1 after menu-hide did not bring it back');

// Picture ×2 with names and the bubble.
await clickText(page, 'Меню');
await clickText(page, 'Сделать скриншот', '.menu-pop button');
await clickText(page, '×2', '.dialog button');
await shot(page, '04-dialog-photo');
await page.evaluate(() => window.__antiVoid.screen.get().session.client.sendChat('Привет! Это реплика для снимка, достаточно длинная, чтобы перенестись на вторую строку'));
await sleep(700);
await clickText(page, 'Снять', '.dialog button');
await page.waitForSelector('.shot-preview', { timeout: 20000 });
await sleep(400);
await shot(page, '05-photo-preview');
const dpr = await page.evaluate(() => window.devicePixelRatio);
const png = await savePreview(page, 'photo-x2.png');
if (png.w !== Math.floor(1280 * dpr * 2) || png.h !== Math.floor(800 * dpr * 2)) fail(`picture ${png.w}×${png.h}, expected ×2 of ${1280 * dpr}×${800 * dpr}`);

// ×4 without own Матия, JPG.
await clickText(page, 'Другие настройки', '.dialog button');
await clickText(page, '×4', '.dialog button');
await clickText(page, 'JPG', '.dialog button');
await page.evaluate(() => [...document.querySelectorAll('.dialog .toggle')].find((l) => l.textContent.includes('Без своей'))?.querySelector('input').click());
await sleep(300);
await clickText(page, 'Снять', '.dialog button');
await page.waitForSelector('.shot-preview', { timeout: 30000 });
const jpg = await savePreview(page, 'photo-x4-noself.jpg');
if (jpg.bytes[0] !== 0xff || jpg.bytes[1] !== 0xd8) fail('not a JPEG');
if (jpg.w * jpg.h > 16_000_000) fail(`over the pixel budget: ${jpg.w}×${jpg.h}`);

// GIF, 2 s, while walking.
await clickText(page, 'Другие настройки', '.dialog button');
await page.evaluate(() => [...document.querySelectorAll('.dialog .toggle')].find((l) => l.textContent.includes('Без своей'))?.querySelector('input').click());
await clickText(page, 'GIF', '.dialog button');
await page.evaluate(() => {
  const f = [...document.querySelectorAll('.dialog input')].find((i) => i.closest('label, div')?.textContent.includes('Длина') && i.type !== 'range');
  if (f) {
    f.focus();
    f.value = '2';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    f.blur();
  }
});
await sleep(300);
await shot(page, '06-dialog-gif');
await clickText(page, 'Записать', '.dialog button');
await sleep(300);
if (!(await count(page, '.rec-pill'))) fail('no recording pill');
await page.keyboard.down('KeyD');
await sleep(900);
await shot(page, '07-recording');
await page.keyboard.up('KeyD');
await page.waitForSelector('.shot-preview', { timeout: 30000 });
await sleep(300);
await shot(page, '08-gif-preview');
const gif = await savePreview(page, 'clip.gif');
const frames = decompressFrames(parseGIF(gif.bytes.buffer.slice(gif.bytes.byteOffset, gif.bytes.byteOffset + gif.bytes.length)), false);
log('gif frames', frames.length, 'delay', frames[0]?.delay);
if (gif.bytes.toString('ascii', 0, 6) !== 'GIF89a') fail('not a GIF');
const playMs = frames.reduce((t, f) => t + f.delay, 0);
log('gif plays', playMs, 'ms');
if (frames.length < 10 || frames.length > 32) fail(`expected up to ~28 frames for 2 s, got ${frames.length}`);
if (Math.abs(playMs - 2000) > 200) fail(`GIF plays ${playMs} ms, recorded 2000`);

// ── phone ──────────────────────────────────────────────────
const phone = await enterRoom('&touch');
await phone.setViewport({ width: 844, height: 390 });
await sleep(800);
await clickText(phone, 'Меню');
await clickText(phone, 'Скрыть интерфейс', '.menu-pop button');
if (await count(phone, '.hud-br')) fail('phone: interface still shown');
if (!(await count(phone, '.ui-reveal'))) fail('phone: no eye button');
if (!(await count(phone, '.touch-controls, .joystick, .touch-jump'))) fail('phone: controls gone');
await shot(phone, '09-phone-hidden');
await phone.click('.ui-reveal');
await sleep(500);
if (!(await count(phone, '.hud-br'))) fail('phone: eye button did not bring it back');
await shot(phone, '10-phone-back');

if (errors.length) fail(`page errors:\n${errors.join('\n')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

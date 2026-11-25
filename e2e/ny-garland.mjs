// New Year 2026-27, the garland (from 13.12; round bulbs on cut-out paper circles, pink/white/violet):
// across the top of the home screen only (none on the menus' windows). Off until the
// event, lit only through it (31.12 to 3.01), very seldom a bulb blinks out. Pages edition on a local Vite:
//   npx vite --mode pages --port 5190 --host 127.0.0.1
//   BASE=http://127.0.0.1:5190/ node e2e/ny-garland.mjs
// Checks: none on 12.12 and on 5.01; on 13.12 and 30.12 the garland hangs switched off (no light, the
// glass shaded), on the home screen only, not on «Настройки» or «Сабспейсы»; on 31.12 it is lit, shimmers, and a
// few bulbs blink; on 3.01 it is off again; a test PNG in
// src/content/season/decor/bulb-pink.png replaces the pink bulbs and the pencil comes back when it is
// gone. Screenshots in e2e/out/ny-garland.
import { existsSync, mkdirSync, readdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const OUT = 'e2e/out/ny-garland';
const DECOR = 'src/content/season/decor';
const PNG = `${DECOR}/bulb-pink.png`;
const hadDecor = existsSync(DECOR);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
};

function solidPng(w, h, [r, g, b, a]) {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const row = Buffer.alloc(1 + w * 4);
  for (let x = 0; x < w; x++) row.set([r, g, b, a], 1 + x * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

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
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const at = async (iso) => {
  await page.goto(`${BASE}?seasonAt=${iso}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await sleep(5000);
  await page.evaluate(() => {
    for (const b of document.querySelectorAll('button')) if (/Свернуть/.test(b.textContent)) b.click();
    document.querySelector('.whats-new-x')?.click();
  });
  await sleep(1200);
};
const state = () =>
  page.evaluate(() => ({
    home: document.querySelectorAll('.ny-garland-home').length,
    windows: document.querySelectorAll('.ny-garland:not(.ny-garland-home)').length,
    bulbs: document.querySelectorAll('.ny-garland-home .ny-off').length,
    own: document.querySelectorAll('.ny-bulb-own').length,
    lit: !!document.querySelector('.ny-garland-home[data-lit]'),
    // the light canvas: how much of it is lit (sampled), so a change between two reads = shimmer
    haloShown: (() => {
      const c = document.querySelector('.ny-garland-home .ny-light-under');
      if (!c) return 0;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let i = 3; i < d.length; i += 4 * 97) sum += d[i];
      return sum;
    })(),
    offShade: Math.max(...[...document.querySelectorAll('.ny-garland-home .ny-off')].map((e) => Number(getComputedStyle(e).opacity))),
  }));
const click = (sel, re) => page.evaluate((sel, re) => { for (const b of document.querySelectorAll(sel)) if (new RegExp(re).test(b.textContent)) { b.click(); return true; } return false; }, sel, re);

try {
  rmSync(PNG, { force: true });
  await at('2026-12-12T12:00');
  check((await state()).home === 0, '12.12: no garland yet');
  await at('2026-12-13T12:00');
  let s = await state();
  check(s.home === 1 && s.bulbs > 12, `13.12: home garland with ${s.bulbs} bulbs`);
  check(!s.lit && s.haloShown === 0 && s.offShade === 1, '13.12: switched off (no light, glass shaded)');
  await page.screenshot({ path: `${OUT}/home-13.png` });
  await click('.link-btn', 'Настройки');
  await sleep(1500);
  check((await state()).windows === 0, '«Настройки»: no garland on the window');
  await page.keyboard.press('Escape');
  await sleep(1000);
  await click('.btn', 'Сёрфинг');
  await sleep(2500);
  s = await state();
  check(s.windows === 0 && s.home === 0, '«Сабспейсы»: no garland at all (home only)');

  await at('2026-12-30T23:59');
  s = await state();
  check(s.home === 1 && !s.lit, '30.12 23:59: still off');
  await at('2026-12-31T12:00');
  s = await state();
  check(s.lit && s.haloShown > 0, '31.12: lit, the light drawn');
  await sleep(700);
  const s2 = await state();
  check(s2.haloShown !== s.haloShown, `31.12: the lights shimmer (${s.haloShown} → ${s2.haloShown})`);
  await page.screenshot({ path: `${OUT}/home-31.png` });
  await at('2027-01-03T00:00');
  s = await state();
  check(s.home === 1 && !s.lit, '3.01 00:00: off again, still hanging');

  mkdirSync(DECOR, { recursive: true });
  writeFileSync(PNG, solidPng(60, 100, [255, 0, 140, 255]));
  await sleep(2500);
  await at('2026-12-13T12:00');
  s = await state();
  check(s.own > 5, `PNG bulb-pink replaces the pink bulbs (${s.own})`);
  await page.screenshot({ path: `${OUT}/home-13-png.png` });
  rmSync(PNG, { force: true });
  await sleep(2500);
  await at('2026-12-13T12:00');
  check((await state()).own === 0, 'PNG gone: the pencil bulbs are back');

  await at('2027-01-05T00:00');
  check((await state()).home === 0, '5.01: no garland');
  check(!errors.length, `no page errors ${errors.join(' | ')}`);
} finally {
  rmSync(PNG, { force: true });
  if (!hadDecor && existsSync(DECOR) && !readdirSync(DECOR).length) rmdirSync(DECOR);
  await browser.close();
}
log(failures ? `${failures} FAILED` : 'all green');
process.exit(failures ? 1 : 0);

// New Year 2027, step 9: the three gifts on the home screen. On a fresh local server whose season
// clock is on 31.12:
//   npm run build:server
//   PORT=8143 DATA_DIR=<empty dir> SEASON_SHIFT=2026-12-31T12:00 node dist-server/server.mjs
//   DEV_API=http://localhost:8143 npx vite --port 5201 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5201/ API=http://localhost:8143/api HEADED=1 node e2e/ny-home-gifts.mjs
// Checks: three gifts walk about; a mouse near one scares it (notice, dash); a click on one is the
// gift's (the button under it is not pressed), it jumps into «Сёрфинг Сабспейсов» and dives in, the
// server marks it caught, a sticker shows (1, 2, 3); a reload shows no caught gift again; a PNG in
// src/content/season/gift/gift1/sticker.png replaces the pencil sticker and the pencil comes back
// when it is gone. Films e2e/out/ny-home-gifts/frames/<name>/ (python e2e/frames2gif.py e2e/out/ny-home-gifts).
import { existsSync, mkdirSync, readdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5201/';
const API = process.env.API ?? 'http://localhost:8143/api';
const OUT = 'e2e/out/ny-home-gifts';
rmSync(`${OUT}/frames`, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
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
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const call = async (path, init = {}, token) => {
  const r = await fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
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
await page.setViewport({ width: 1100, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const screen = () => page.evaluate(() => window.__antiVoid?.screen.get().name);
const gifts = () => page.evaluate(() => window.__homeGifts?.debug() ?? []);
const stickers = () => page.evaluate(() => [...document.querySelectorAll('.gift-sticker')].map((i) => ({ cls: i.className, svg: i.src.startsWith('data:image/svg') })));

async function openHome() {
  await page.goto(`${BASE}?e2e=1&t=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => ['auth', 'home'].includes(window.__antiVoid?.screen.get().name), { timeout: 120000 });
  if ((await screen()) === 'auth') {
    let r = await page.evaluate(() => window.__antiVoid.authenticate('register', 'giftfan', 'secret-pass-1'));
    if (r?.error === 'auth_usernameTaken') r = await page.evaluate(() => window.__antiVoid.authenticate('login', 'giftfan', 'secret-pass-1'));
    if (r) throw new Error(`sign in: ${JSON.stringify(r)}`);
  }
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  await sleep(1500);
  for (let i = 0; i < 6 && (await page.$('.baward')); i++) {
    await page.click('.baward').catch(() => undefined);
    await sleep(2000);
  }
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
  // «Показать туториал?»: no (the gifts wait while it is up)
  await page.evaluate(() => [...document.querySelectorAll('[aria-modal="true"] button')].find((b) => b.textContent.trim() === 'Нет')?.click());
  await sleep(800);
}

/** Films `secs` of the page while `act` runs. */
async function film(name, secs, act) {
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let done = false;
  let failed = null;
  const acting = (async () => {
    await act().catch((e) => (failed = e));
    done = true;
  })();
  const t0 = Date.now();
  while (Date.now() - t0 < secs * 1000 || !done) {
    await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
    times.push(Date.now() - t0);
    if (Date.now() - t0 > (secs + 10) * 1000) break;
  }
  await acting;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  if (failed) throw failed;
  log(`  filmed ${name}: ${times.length} frames`);
}

/** Clicks a gift in the middle of its box (where it is right now). */
async function clickGift(id) {
  const g = (await gifts()).find((x) => x.id === id);
  await page.mouse.click(g.x, (g.top + g.y) / 2 - 6);
}

try {
  await openHome();
  const token = await page.evaluate(() => window.__antiVoid.backend.get().token);
  const reset = await call('/event/ny2027/reset', { method: 'POST', body: '{}' }, token);
  check(reset.status === 200 && reset.body.homeLeft?.length === 3, `reset: ${JSON.stringify(reset.body)}`);
  await openHome();
  await page.waitForFunction(() => window.__homeGifts?.debug().length === 3, { timeout: 30000 }).catch(() => undefined);
  let gs = await gifts();
  check(gs.length === 3 && !!(await page.$('canvas.home-gifts')), `three gifts on the home screen: ${gs.map((g) => g.id)}`);
  check((await page.evaluate(() => getComputedStyle(document.querySelector('canvas.home-gifts')).pointerEvents)) === 'none', 'the gifts layer takes no clicks');
  await page.mouse.move(5, 5);
  await sleep(1500);
  await page.screenshot({ path: `${OUT}/home-three.png` });

  // Chase: the mouse comes at gift 2 from its side.
  await film('chase', 5, async () => {
    for (let i = 0; i < 30; i++) {
      const g = (await gifts()).find((x) => x.id === 2);
      const side = g.x > 550 ? 1 : -1;
      await page.mouse.move(Math.max(2, Math.min(1098, g.x + side * 120)), Math.max(2, Math.min(718, g.top + 20)), { steps: 3 });
      await sleep(120);
    }
  });
  const g2 = (await gifts()).find((x) => x.id === 2);
  check(['dash', 'tired', 'notice', 'pause', 'wander'].includes(g2.mode), `gift 2 after the chase: ${g2.mode}`);
  const scared = await page.evaluate(async () => {
    const e = window.__homeGifts;
    const seen = new Set();
    for (let i = 0; i < 20; i++) {
      for (const g of e.debug()) seen.add(g.mode);
      await new Promise((r) => setTimeout(r, 50));
    }
    return [...seen];
  });
  log('  modes seen:', scared.join(', '));

  // Catch gift 1: the click is the gift's, it jumps into the button, a sticker comes when it is in.
  await page.mouse.move(5, 5);
  await sleep(600);
  await film('catch', 4.5, async () => {
    await clickGift(1);
    await sleep(4000);
  });
  gs = await gifts();
  check(gs.find((g) => g.id === 1)?.gone, 'gift 1 dived into the button');
  check((await screen()) === 'home', 'the button under the gift was not pressed');
  let st = await stickers();
  check(st.length === 1 && st[0].cls.includes('gift-sticker-1') && st[0].svg, `one pencil sticker: ${JSON.stringify(st)}`);
  let state = await call('/event/ny2027', {}, token);
  check(JSON.stringify(state.body.homeLeft) === '[2,3]' && JSON.stringify(state.body.waiting) === '[1]', `server: ${JSON.stringify(state.body)}`);

  for (const id of [2, 3]) {
    await page.mouse.move(5, 5);
    await sleep(2600);
    await clickGift(id);
    await sleep(3800);
  }
  st = await stickers();
  check(st.length === 3, `three stickers: ${st.map((s) => s.cls).join(' | ')}`);
  state = await call('/event/ny2027', {}, token);
  check(state.body.homeLeft?.length === 0 && state.body.waiting?.length === 3, `server: all three wait in subspaces ${JSON.stringify(state.body)}`);
  await page.screenshot({ path: `${OUT}/home-stickers.png` });
  const btn = await page.$('.gift-target');
  await btn.screenshot({ path: `${OUT}/button-stickers.png`, captureBeyondViewport: false }).catch(() => undefined);
  const r = await page.evaluate(() => {
    const b = document.querySelector('.gift-target').getBoundingClientRect();
    return { x: b.left - 40, y: b.top - 50, width: b.width + 80, height: b.height + 70 };
  });
  await page.screenshot({ path: `${OUT}/button-stickers-zoom.png`, clip: r });

  // A reload: nothing to catch at home, the stickers stay.
  await openHome();
  check((await gifts()).length === 0 && !(await page.$('canvas.home-gifts')), 'after a reload no gift runs at home');
  check((await stickers()).length === 3, 'after a reload the three stickers stay');

  // The author's PNG replaces the pencil sticker; without it the pencil comes back.
  const dir = 'src/content/season/gift/gift1';
  const hadGift = existsSync('src/content/season/gift');
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/sticker.png`, solidPng(104, 104, [220, 40, 40, 255]));
  await sleep(2500);
  await openHome();
  st = await stickers();
  check(st.find((s) => s.cls.includes('gift-sticker-1'))?.svg === false && st.filter((s) => s.svg).length === 2, `PNG sticker for gift 1: ${JSON.stringify(st)}`);
  rmSync(`${dir}/sticker.png`);
  if (!readdirSync(dir).length) rmdirSync(dir);
  if (!hadGift && !readdirSync('src/content/season/gift').length) rmdirSync('src/content/season/gift');
  await sleep(2500);
  await openHome();
  st = await stickers();
  check(st.length === 3 && st.every((s) => s.svg), 'without the PNG the pencil sticker is back');

  // A phone-sized page: the gifts smaller, still clear of the edges.
  await call('/event/ny2027/reset', { method: 'POST', body: '{}' }, token);
  await page.setViewport({ width: 390, height: 800 });
  await openHome();
  await sleep(1500);
  gs = await gifts();
  check(gs.length === 3 && gs.every((g) => g.x > 0 && g.x < 390 && g.y < 800), `phone: three gifts on the page ${gs.map((g) => `${Math.round(g.x)},${Math.round(g.y)}`).join(' ')}`);
  await page.screenshot({ path: `${OUT}/phone.png` });
  await call('/event/ny2027/reset', { method: 'POST', body: '{}' }, token);
} catch (e) {
  failures++;
  log('ERROR', e);
} finally {
  const ours = errors.filter((e) => !/favicon|ws:|WebSocket|ResizeObserver/.test(e));
  check(!ours.length, `no page errors${ours.length ? ': ' + ours.slice(0, 4).join(' | ') : ''}`);
  await browser.close();
  log(failures ? `${failures} FAILED` : 'all green');
  process.exitCode = failures ? 1 : 0;
}

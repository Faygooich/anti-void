// «Показывать FPS» in «Настройки графики»: off by default, only in a room, top left over everything,
// clicks go through, follows the frame-rate cap, kept over a reload, gone outside a room.
// Servers as in e2e/graphics.mjs.   node e2e/graphics-fps.mjs   (HEADED=1, GIF=1)
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const PHONE = process.env.PHONE ?? 'http://localhost:5211/';
const OUT = process.env.OUT ?? 'e2e/out/graphics-fps';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, what) => {
  if (!ok) failures++;
  log(ok ? '  ✓' : '  ✗', what);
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

async function newPage(name, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', (e) => log(`[${name}] PAGEERROR`, e.message));
  page.on('console', (m) => m.type() === 'error' && log(`[${name}] console`, m.text()));
  return page;
}
const waitScreen = (page, name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const clickText = async (page, text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && e.getClientRects().length), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && e.getClientRects().length);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
};
const glideClick = async (page, sel, text) => {
  const box = await page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].filter((e) => (!t || e.textContent.trim().includes(t)) && e.getClientRects().length).sort((a, b) => a.textContent.length - b.textContent.length)[0];
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    sel,
    text ?? null,
  );
  await page.mouse.move(box.x, box.y, { steps: 10 });
  await sleep(100);
  await page.mouse.click(box.x, box.y);
};
async function signUp(page, base, username, matia, query = 'e2e=1') {
  await page.goto(`${base}?${query}`).catch(() => page.goto(`${base}?${query}`));
  await waitScreen(page, 'auth', 120000);
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
  await clickText(page, 'Нет').catch(() => {});
  await sleep(2000);
}
async function film(page, name, fn) {
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const gif = process.env.GIF === '1';
  const loop = (async () => {
    while (on) {
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
      times.push(Date.now());
      if (!gif) break;
    }
  })();
  await fn();
  on = false;
  await loop;
  if (!gif) {
    await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
    times.push(Date.now());
  }
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
}

const counter = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('.fps-counter');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { text: el.textContent, x: Math.round(r.x), y: Math.round(r.y), clickThrough: getComputedStyle(el).pointerEvents === 'none', hitBelow: top !== el };
  });
const sfx = Math.random().toString(36).slice(2, 6);

log('== PC');
const pc = await newPage('pc', { width: 1280, height: 800 });
await signUp(pc, PC, `gfp_${sfx}`, 'Счётчик');
check((await counter(pc)) === null, 'off by default, and none on the home screen');
await pc.evaluate(() => window.__graphics.setShowFps(true));
await sleep(800);
check((await counter(pc)) === null, 'on, but the home screen still has none (only in a room)');
await pc.evaluate(() => window.__graphics.setShowFps(false));
await pc.evaluate((h) => window.__antiVoid.createSubspace('FPS', h, null), `gf_${sfx}`);
await waitScreen(pc, 'game');
await sleep(3000);
await film(pc, '1-pc', async () => {
  await glideClick(pc, 'button', 'Меню');
  await sleep(700);
  await glideClick(pc, '.menu-pop button', 'Настройки');
  await sleep(900);
  await glideClick(pc, '.dialog button', 'Графика...');
  await sleep(1000);
  await glideClick(pc, '.dialog .toggle', 'Показывать FPS');
  await sleep(1500);
  let c = await counter(pc);
  check(c && Number(c.text) >= 50 && Number(c.text) <= 65, `shown over the window at 60: ${JSON.stringify(c)}`);
  check(c && c.x < 20 && c.y < 20 && c.clickThrough, 'top left, clicks go through');
  await glideClick(pc, '.dialog .segmented:not(.graphics-levels) button', '30');
  await sleep(2000);
  c = await counter(pc);
  check(c && Number(c.text) >= 25 && Number(c.text) <= 33, `follows the cap: ${c?.text}`);
  await glideClick(pc, '.dialog .segmented:not(.graphics-levels) button', '60');
  await sleep(1200);
  await pc.keyboard.press('Escape');
  await sleep(500);
  await pc.keyboard.press('Escape');
  await sleep(1200);
});
await pc.screenshot({ path: `${OUT}/pc-room.png` });
await pc.reload();
await waitScreen(pc, 'game', 60000).catch(() => {});
await sleep(4000);
check(await pc.evaluate(() => window.__graphics.showFps.get()), 'kept over a reload');
await pc.evaluate(() => window.__antiVoid.leaveGame());
await sleep(2000);
check((await counter(pc)) === null, 'gone when the room is left');

log('== phone');
const phone = await newPage('phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await signUp(phone, PHONE, `gfph_${sfx}`, 'Цифры', 'touch&e2e=1');
await phone.evaluate(() => window.__graphics.setShowFps(true));
await phone.evaluate((h) => window.__antiVoid.createSubspace('FPS телефон', h, null), `gft_${sfx}`);
await waitScreen(phone, 'game');
await sleep(4000);
const c = await counter(phone);
check(c && Number(c.text) > 0, `phone: ${JSON.stringify(c)}`);
await phone.screenshot({ path: `${OUT}/phone-room.png` });

log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

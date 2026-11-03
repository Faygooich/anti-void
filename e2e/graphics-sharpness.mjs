// «Настройки графики», step 2: «Чёткость» changes the room's buffer at once, «Сглаживание» turns on
// and off at once (no new WebGL context), «Авто-качество» lowers the sharpness under load and brings
// it back; the phone starts lighter (75%, no smoothing, auto on). Crops of an edge for each choice.
// Servers as in e2e/graphics.mjs.   node e2e/graphics-sharpness.mjs   (HEADED=1, GIF=1)
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const PHONE = process.env.PHONE ?? 'http://localhost:5211/';
const OUT = process.env.OUT ?? 'e2e/out/graphics-sharpness';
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

/** The room's canvas (the biggest one) and its buffer. */
const buffer = (page) =>
  page.evaluate(() => {
    const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    return { w: c.width, h: c.height, cssW: c.clientWidth, dpr: devicePixelRatio };
  });
// The game's own graphics module (graphics.ts puts it on window under ?e2e).
const setPref = (page, key, value) => page.evaluate((k, v) => window.__graphics.setGraphicsPref(k, v), key, value);
const setLevel = (page, level) => page.evaluate((l) => window.__graphics.setGraphicsLevel(l), level);
const prefs = (page) => page.evaluate(() => window.__graphics.graphics.get());
const autoScale = (page) => page.evaluate(() => window.__graphics.autoQualityScale.get());
const hint = (page) => page.evaluate(() => [...document.querySelectorAll('.dialog .tiny.muted')].map((e) => e.textContent.trim()).find((t) => t.includes('чёткость')) ?? null);

const sfx = Math.random().toString(36).slice(2, 6);

log('== PC: in a room');
const pc = await newPage('pc', { width: 1280, height: 800 });
await signUp(pc, PC, `gsp_${sfx}`, 'Резкость');
await pc.evaluate((h) => window.__antiVoid.createSubspace('Чёткость', h, null), `gs_${sfx}`);
await waitScreen(pc, 'game');
await sleep(3500);
let p = await prefs(pc);
check(p.level === 'medium' && p.prefs.sharpness === 1 && p.prefs.antialias && !p.prefs.autoQuality, `PC «Средне»: ${JSON.stringify(p)}`);
let b = await buffer(pc);
check(b.w === Math.round(b.cssW * Math.min(b.dpr, 2)), `100%: buffer ${b.w} for ${b.cssW} css px`);
// Crops of the Матия's edge (the middle of the screen) for each choice.
const crop = { x: 560, y: 300, width: 160, height: 200 };
const shot = (name) => pc.screenshot({ path: `${OUT}/${name}.png`, clip: crop });
await shot('pc-100-smooth');
await setPref(pc, 'antialias', false);
await sleep(400);
await shot('pc-100-rough');
await setPref(pc, 'sharpness', 0.5);
await sleep(400);
b = await buffer(pc);
check(b.w === Math.round(b.cssW * Math.min(b.dpr, 2) * 0.5), `50% at once: buffer ${b.w}`);
await shot('pc-50-rough');
await setPref(pc, 'antialias', true);
await sleep(400);
await shot('pc-50-smooth');
await setPref(pc, 'sharpness', 1.5);
await sleep(400);
b = await buffer(pc);
check(b.w === Math.round(b.cssW * Math.min(b.dpr, 2) * 1.5), `150% (PC only): buffer ${b.w}`);
await shot('pc-150-smooth');
p = await prefs(pc);
check(p.level === 'custom', `by hand = «Своё»: ${p.level}`);

log('== PC: the window, filmed');
await setLevel(pc, 'medium');
await film(pc, '1-pc-window', async () => {
  await glideClick(pc, 'button', 'Меню');
  await sleep(700);
  await glideClick(pc, '.menu-pop button', 'Настройки');
  await sleep(900);
  await glideClick(pc, '.dialog button', 'Графика...');
  await sleep(1000);
  await glideClick(pc, '.dialog .graphics-levels button', 'Низко');
  await sleep(1500);
  await glideClick(pc, '.dialog .graphics-levels button', 'Средне');
  await sleep(1200);
  await glideClick(pc, '.dialog .toggle', 'Сглаживание');
  await sleep(1200);
  await glideClick(pc, '.dialog .toggle', 'Сглаживание');
  await sleep(800);
});

log('== PC: «Авто-качество» under a load');
// The window is closed first: under a window the room is held at 15 fps on purpose and auto waits.
await pc.keyboard.press('Escape');
await sleep(300);
await pc.keyboard.press('Escape');
await sleep(500);
await setPref(pc, 'autoQuality', true);
// A busy main thread: each animation frame burns 45 ms, so ~20 frames/s under a 60 cap.
await pc.evaluate(() => {
  window.__burn = true;
  const burn = () => {
    if (!window.__burn) return;
    const end = performance.now() + 45;
    while (performance.now() < end);
    requestAnimationFrame(burn);
  };
  requestAnimationFrame(burn);
});
let lowered = null;
for (let i = 0; i < 30 && !lowered; i++) {
  await sleep(1000);
  const s = await autoScale(pc);
  if (s < 1) lowered = { s, at: i + 1 };
}
check(!!lowered, `auto lowered the sharpness under load: ${JSON.stringify(lowered)}`);
b = await buffer(pc);
check(lowered && b.w < b.cssW, `buffer follows: ${b.w} < ${b.cssW}`);
await pc.evaluate(() => (window.__burn = false));
// Opened over the room, the window shows how far auto went (and auto holds while it is open).
await glideClick(pc, 'button', 'Меню');
await sleep(600);
await glideClick(pc, '.menu-pop button', 'Настройки');
await sleep(800);
await glideClick(pc, '.dialog button', 'Графика...');
await sleep(1500);
check(((await hint(pc)) ?? '').includes('снижена'), `the window says so: ${await hint(pc)}`);
const held = await autoScale(pc);
await sleep(3500);
check((await autoScale(pc)) === held, `auto holds while the window is open: ${held}`);
await pc.keyboard.press('Escape');
await sleep(300);
await pc.keyboard.press('Escape');
await sleep(300);
await pc.screenshot({ path: `${OUT}/pc-auto-hint.png` });
await pc.evaluate(() => (window.__burn = false));
let back = false;
for (let i = 0; i < 40 && !back; i++) {
  await sleep(1000);
  back = (await autoScale(pc)) === 1;
}
check(back, 'after the load, back to 100%');

log('== PC: kept over a reload');
await setPref(pc, 'sharpness', 0.8);
await pc.reload();
await pc.waitForFunction(() => ['home', 'game', 'worlds'].includes(window.__antiVoid?.screen.get().name), { timeout: 60000 });
p = await prefs(pc);
check(p.prefs.sharpness === 0.8 && p.prefs.autoQuality, `after reload: ${JSON.stringify(p)}`);

log('== phone: lighter from the start');
const phone = await newPage('phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await signUp(phone, PHONE, `gsph_${sfx}`, 'Мягкая', 'touch&e2e=1');
p = await prefs(phone);
check(p.level === 'medium' && p.prefs.sharpness === 0.75 && !p.prefs.antialias && p.prefs.autoQuality, `phone «Средне»: ${JSON.stringify(p)}`);
await phone.screenshot({ path: `${OUT}/phone-home.png` });
const homeDark = await phone.evaluate(() => {
  // The see-through home layer must not paint the page black.
  const c = document.querySelector('.home-matia-layer canvas');
  return c ? getComputedStyle(document.body).backgroundColor : 'no layer';
});
log('  home layer:', homeDark);
await film(phone, '2-phone-window', async () => {
  await glideClick(phone, '.home .link-btn', 'Настройки');
  await sleep(900);
  await glideClick(phone, '.dialog button', 'Графика...');
  await sleep(1000);
  const max = await phone.evaluate(() => [...document.querySelectorAll('.dialog input[type=range]')].map((r) => r.max));
  check(max.includes('1'), `phone slider stops at 100%: ${max}`);
  await glideClick(phone, '.dialog .graphics-levels button', 'Высоко');
  await sleep(1500);
  await glideClick(phone, '.dialog .graphics-levels button', 'Средне');
  await sleep(1200);
});
await phone.keyboard.press('Escape');
await sleep(400);
await phone.keyboard.press('Escape');
await sleep(400);
await phone.evaluate((h) => window.__antiVoid.createSubspace('Телефон', h, null), `gt_${sfx}`);
await waitScreen(phone, 'game');
await sleep(3500);
b = await buffer(phone);
check(b.w === Math.round(b.cssW * 2 * 0.75), `phone 75%: buffer ${b.w} for ${b.cssW} css px`);
await phone.screenshot({ path: `${OUT}/phone-room-75.png` });
await setLevel(phone, 'high');
await sleep(500);
b = await buffer(phone);
check(b.w === Math.round(b.cssW * 2), `phone «Высоко» 100% at once: buffer ${b.w}`);
await phone.screenshot({ path: `${OUT}/phone-room-100.png` });

log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

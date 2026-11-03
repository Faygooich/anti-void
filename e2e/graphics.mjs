// «Настройки графики» («Настройки» → «Графика...»): the window on a PC and on a phone, the levels
// row, the frame rate moved in from «Настройки», the choice kept over a reload, and the cap really
// limiting the frames drawn in a room.
// Needs the local server and the dev server pointed at it:
//   PORT=8091 npm run server
//   DEV_API=http://localhost:8091 npx vite --port 5211 --host 0.0.0.0
//   node e2e/graphics.mjs          PC=... PHONE=... (two origins = two localStorages), HEADED=1 to watch
// GIF=1 also films; then: python e2e/frames2gif.py e2e/out/graphics
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const PHONE = process.env.PHONE ?? 'http://localhost:5211/';
const OUT = process.env.OUT ?? 'e2e/out/graphics';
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
/** The pointer glides to the element (so the film shows where it goes) and clicks it. */
const glideClick = async (page, sel, text) => {
  const box = await page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].filter((e) => (!t || e.textContent.trim() === t || e.textContent.trim().includes(t)) && e.getClientRects().length).sort((a, b) => a.textContent.length - b.textContent.length)[0];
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

/** GIF=1: films the viewport frame by frame while `fn` runs; otherwise a still before and after. */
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

/** What the window shows: the pressed level and frame rate, and the buttons of the frame-rate row. */
const state = (page) =>
  page.evaluate(() => {
    const d = [...document.querySelectorAll('.dialog')].find((x) => x.textContent.includes('Настройки графики'));
    if (!d) return null;
    const rows = [...d.querySelectorAll('.segmented')];
    const pressed = (r) => r?.querySelector('button[aria-pressed="true"]')?.textContent.trim() ?? null;
    return { level: pressed(rows[0]), fps: pressed(rows[1]), fpsButtons: [...(rows[1]?.querySelectorAll('button') ?? [])].map((b) => b.textContent.trim()), saved: localStorage.getItem('anti-void.graphics') };
  });

const openGraphics = async (page) => {
  await glideClick(page, '.home .link-btn', 'Настройки');
  await sleep(900);
  await glideClick(page, '.dialog button', 'Графика...');
  await sleep(900);
};

const sfx = Math.random().toString(36).slice(2, 6);

log('== PC: «Настройки» → «Графика...»');
const pc = await newPage('pc', { width: 1280, height: 800 });
await signUp(pc, PC, `gpc_${sfx}`, 'Пиксель');
// An old frame-rate choice moves in: 30 was set before this window existed.
await pc.evaluate(() => (localStorage.removeItem('anti-void.graphics'), localStorage.setItem('anti-void.frameRate', '30')));
await pc.reload();
await waitScreen(pc, 'home');
await sleep(2500);
await film(pc, '1-pc', async () => {
  await glideClick(pc, '.home .link-btn', 'Настройки');
  await sleep(900);
  const prefs = await pc.evaluate(() => {
    const d = document.querySelector('.dialog');
    return { fpsLeft: !d.textContent.includes('Частота кадров'), row: [...d.querySelectorAll('.row-wrap button')].map((b) => b.textContent.trim()) };
  });
  check(prefs.fpsLeft, 'the frame rate left «Настройки»');
  check(prefs.row[0] === 'Клавиши...' && prefs.row[1] === 'Графика...', `buttons: ${prefs.row.join(' | ')}`);
  await glideClick(pc, '.dialog button', 'Графика...');
  await sleep(1000);
  let s = await state(pc);
  check(s?.level === 'Своё' && s?.fps === '30', `the old 30 moved in as «Своё»: ${JSON.stringify(s)}`);
  check(s?.fpsButtons.join(',') === '30,60,120,144,Без лимита', `frame rates: ${s?.fpsButtons}`);
  await glideClick(pc, '.dialog .graphics-levels button', 'Средне');
  await sleep(800);
  s = await state(pc);
  check(s?.level === 'Средне' && s?.fps === '60' && s?.saved === '{"level":"medium"}', `«Средне»: ${JSON.stringify(s)}`);
  await glideClick(pc, '.dialog .graphics-levels button', 'Низко');
  await sleep(800);
  s = await state(pc);
  check(s?.level === 'Низко' && s?.fps === '30', `«Низко» sets 30: ${JSON.stringify(s)}`);
  await glideClick(pc, '.dialog .segmented:not(.graphics-levels) button', '144');
  await sleep(800);
  s = await state(pc);
  check(s?.level === 'Своё' && s?.fps === '144', `144 by hand shows «Своё»: ${JSON.stringify(s)}`);
  check(await pc.evaluate(() => localStorage.getItem('anti-void.frameRate') === null), 'the old key is gone');
  await pc.keyboard.press('Escape');
  await sleep(700);
  const afterEsc = await pc.evaluate(() => ({ dialogs: document.querySelectorAll('.dialog').length, title: document.querySelector('.dialog h2')?.textContent.trim() }));
  check(afterEsc.dialogs === 1 && afterEsc.title === 'Настройки', `Esc goes back to «Настройки», one window: ${JSON.stringify(afterEsc)}`);
  await glideClick(pc, '.dialog button', 'Графика...');
  await sleep(900);
  check((await pc.evaluate(() => document.querySelectorAll('.dialog').length)) === 1, '«Графика...» opens in the same window, not over it');
  await glideClick(pc, '.dialog .page-head button');
  await sleep(700);
  check(await pc.evaluate(() => document.querySelector('.dialog h2')?.textContent.trim() === 'Настройки'), 'the arrow goes back');
  await glideClick(pc, '.dialog button', 'Готово');
  await sleep(600);
});

log('== PC: kept over a reload');
await pc.reload();
await waitScreen(pc, 'home');
await sleep(2500);
await openGraphics(pc);
let s = await state(pc);
check(s?.level === 'Своё' && s?.fps === '144', `after reload: ${JSON.stringify(s)}`);
await glideClick(pc, '.dialog .segmented:not(.graphics-levels) button', '30');
await sleep(500);
await pc.keyboard.press('Escape');
await sleep(400);
await pc.keyboard.press('Escape');
await sleep(400);

log('== PC: the cap holds in a room (30, then 60)');
await pc.evaluate((h) => window.__antiVoid.createSubspace('Графика', h, null), `g_${sfx}`);
await waitScreen(pc, 'game');
await sleep(3000);
// Frames the room really drew (the Engine's own count, as «Показывать FPS» shows it).
const fpsIn = async (page, ms = 3000) => {
  await sleep(ms);
  return page.evaluate(() => window.__graphics.roomFps.get());
};
const at30 = await fpsIn(pc);
check(at30 > 20 && at30 < 34, `30 cap: ${at30} frames/s`);
await pc.evaluate(() => window.__graphics.setGraphicsLevel('medium'));
const at60 = await fpsIn(pc);
check(at60 > 45 && at60 < 66, `60 cap: ${at60} frames/s`);

log('== phone: one button, the window fits');
const phone = await newPage('phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
// `?touch` as well: Firefox emulation does not answer the (hover: none) query.
await signUp(phone, PHONE, `gph_${sfx}`, 'Капля', 'touch&e2e=1');
await film(phone, '2-phone', async () => {
  await glideClick(phone, '.home .link-btn', 'Настройки');
  await sleep(900);
  const row = await phone.evaluate(() => [...document.querySelectorAll('.dialog .row-wrap button')].map((b) => b.textContent.trim()));
  check(!row.includes('Клавиши...') && row.includes('Графика...'), `phone buttons: ${row.join(' | ')}`);
  await glideClick(phone, '.dialog button', 'Графика...');
  await sleep(1000);
  const st = await state(phone);
  check(st?.level === 'Средне' && st?.fps === '60', `phone starts at «Средне»: ${JSON.stringify(st)}`);
  const fit = await phone.evaluate(() => {
    const d = [...document.querySelectorAll('.dialog')].find((x) => x.textContent.includes('Настройки графики'));
    const rows = [...d.querySelectorAll('.segmented')].map((r) => {
      const b = [...r.querySelectorAll('button')].map((x) => x.getBoundingClientRect());
      return { right: Math.max(...b.map((x) => x.right)), lines: new Set(b.map((x) => Math.round(x.top))).size };
    });
    return { width: innerWidth, rows };
  });
  check(fit.rows.every((r) => r.right <= fit.width), `nothing sticks out of the screen: ${JSON.stringify(fit)}`);
  await glideClick(phone, '.dialog .graphics-levels button', 'Низко');
  await sleep(1200);
});

log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

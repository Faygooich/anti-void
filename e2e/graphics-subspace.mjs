// «Настройки графики» for one subspace («Сохранить для @...»), kept on this device only: saved in one
// room, back to the general ones on the home screen (an account has one subspace, so no second room), the room's own again on return,
// a change in such a room only for now, «Сбросить».
// Needs the local server and the dev server pointed at it (see e2e/graphics.mjs).
//   node e2e/graphics-subspace.mjs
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
  headless: false,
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
const pc = await newPage('pc', { width: 1280, height: 800 });
await pc.goto(`${PC}?e2e=1`, { timeout: 300000 });
await waitScreen(pc, 'auth', 120000);
const r = await pc.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), `gs_${sfx}`);
if (r) throw new Error(JSON.stringify(r));
await waitScreen(pc, 'home');
await pc.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Проба' }, { kind: 'home' });
});
await sleep(1500);
const gs = () => pc.evaluate(() => ({ level: window.__graphics.graphics.get().level, room: window.__graphics.roomGraphics.get(), general: localStorage.getItem('anti-void.graphics'), rooms: localStorage.getItem('anti-void.graphics.rooms') }));
const A = `gsa${sfx}`;
await pc.evaluate(() => window.__graphics.setGraphicsLevel('medium'));

log('== room A: save «Низко» for it');
await pc.evaluate((h) => window.__antiVoid.createSubspace('Комната А', h, null), A);
await waitScreen(pc, 'game');
await sleep(3000);
let s = await gs();
check(s.room.handle === A && !s.room.own, `in A, nothing saved yet: ${JSON.stringify(s.room)}`);
await glideClick(pc, 'button', 'Меню');
await sleep(600);
await glideClick(pc, '.menu-pop button', 'Настройки');
await sleep(900);
await glideClick(pc, '.dialog button', 'Графика...');
await sleep(900);
await pc.screenshot({ path: `${OUT}/1-not-saved.png` });
await glideClick(pc, '.dialog button', 'Низко');
await sleep(300);
await glideClick(pc, '.dialog button', `Сохранить для @${A}`);
await sleep(600);
await pc.screenshot({ path: `${OUT}/2-saved.png` });
s = await gs();
check(s.room.own && s.level === 'low', `saved for A: ${s.level}`);
check(JSON.parse(s.rooms)[A]?.level === 'low', `kept on the device: ${s.rooms}`);
check(JSON.parse(s.general).level === 'medium', `general untouched: ${s.general}`);

log('== a change in A is for now only');
await glideClick(pc, '.dialog button', 'Высоко');
await sleep(300);
s = await gs();
check(s.level === 'high' && JSON.parse(s.rooms)[A].level === 'low' && JSON.parse(s.general).level === 'medium', `now high, saved still low, general medium`);
await pc.keyboard.press('Escape');
await sleep(400);
await pc.keyboard.press('Escape');
await sleep(400);

log('== home screen: the general ones');
await pc.evaluate(() => window.__antiVoid.home());
await waitScreen(pc, 'home');
await sleep(1000);
s = await gs();
check(s.level === 'medium' && s.room.handle === null, `home: ${s.level}`);

log('== back to A: its own again');
await pc.evaluate((h) => window.__antiVoid.visit(`@${h}`), A);
await pc.waitForFunction((h) => window.__graphics.roomGraphics.get().handle === h, { timeout: 60000 }, A);
await sleep(1500);
s = await gs();
check(s.level === "low" && s.room.own, `in A again: ${s.level} ${JSON.stringify(s.room)} ${s.rooms} screen=${await pc.evaluate(() => window.__antiVoid.screen.get().name)}`);

log('== «Сбросить»');
await glideClick(pc, 'button', 'Меню');
await sleep(600);
await glideClick(pc, '.menu-pop button', 'Настройки');
await sleep(900);
await glideClick(pc, '.dialog button', 'Графика...');
await sleep(900);
await glideClick(pc, '.dialog button', 'Сбросить');
await sleep(600);
await pc.screenshot({ path: `${OUT}/3-reset.png` });
s = await gs();
check(s.level === 'medium' && !s.room.own && s.rooms === null, `reset: ${s.level}, rooms ${s.rooms}`);

log(failures ? `FAILED: ${failures}` : 'all good');
await browser.close();
process.exit(failures ? 1 : 0);

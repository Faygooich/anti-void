// Windows that blink as they open or fill: the nick menu, a profile, the game's Меню. Logs every time a
// window's outline masks are set while it opens (a pen restarted mid-way = the window blinked empty).
//   PORT=8191 DATA_DIR=<dir> node dist-server/server.mjs ; DEV_API=http://127.0.0.1:8191 npx vite --port 5197
//   BASE=http://localhost:5197/ API=http://127.0.0.1:8191/ node e2e/window-blink.mjs      HEADED=1 to watch
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5197/';
const API = process.env.API ?? 'http://127.0.0.1:8191/';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ok', what);
  else {
    failures++;
    log('  FAIL', what);
  }
};

const name = `blink${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = 'secret-pass-1';
await fetch(`${API}api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password: PASSWORD }) });

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

/** From now on: every mask set on a window, and every frame a window's plate shows nothing. */
const watch = () =>
  page.evaluate(() => {
    window.__sets = [];
    const t0 = performance.now();
    new MutationObserver((rs) => {
      for (const r of rs) {
        const el = r.target;
        if (!(el instanceof HTMLElement) || !el.matches('.menu-pop, .dialog')) continue;
        const m = el.style.getPropertyValue('--sk-fill-mask');
        if (m === (el.__lastMask ?? '')) continue;
        el.__lastMask = m;
        window.__sets.push({ t: Math.round(performance.now() - t0), cls: el.className.split(' ').slice(0, 3).join('.'), pen: m.split('), url(')[0].includes('animate'), layers: m.split('), url(').length, size: `${el.offsetWidth}x${el.offsetHeight}` });
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] });
  });
/** The masks set after the first one of each window: a pen drawn again from the start is a blink. */
const report = async (what) => {
  const sets = await page.evaluate(() => window.__sets);
  for (const s of sets) log('   ', s.t, s.cls, s.pen ? 'pen' : 'plain', s.size, `${s.layers} layer(s)`);
  const pens = sets.filter((s) => s.pen).length;
  check(pens <= 1, `${what}: the pen draws the window once (${pens} times)`);
};

const OUT = 'e2e/out/window-blink';
/** Clicks, then screenshots the window that came (`sel`) as fast as the browser lets for `ms`. */
async function film(label, sel, click, ms = 1600) {
  const dir = `${OUT}/${label}`;
  mkdirSync(dir, { recursive: true });
  // REC=<rec.py>: the real screen at 60 fps (a window blinking for one frame never shows in screenshots).
  if (process.env.REC) {
    const v = await page.evaluate(() => ({ x: window.mozInnerScreenX, y: window.mozInnerScreenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
    const k = Number(process.env.DPR ?? v.dpr);
    // RECBOX=x,y,w,h: only that part of the page, so the grab keeps up with 60 fps.
    const [bx, by, bw, bh] = process.env.RECBOX && label.startsWith('nick') ? process.env.RECBOX.split(',').map(Number) : [0, 0, v.w, v.h];
    await page.bringToFront();
    const rec = spawn('python', [process.env.REC, `${dir}/rec`, Math.round((v.x + bx) * k), Math.round((v.y + by) * k), Math.round(bw * k), Math.round(bh * k), String(ms / 1000)]);
    let out = '';
    await new Promise((res) => rec.stdout.on('data', (d) => ((out += d), out.includes('go') && res())));
    await click();
    await new Promise((res) => rec.on('exit', res));
    log(`  recorded ${label}: ${out.trim().split(/\s+/).at(-1)} frames`);
    return;
  }
  const t0 = Date.now();
  await click();
  await page.waitForSelector(sel);
  await sleep(30);
  const r = await page.evaluate((s) => {
    const b = [...document.querySelectorAll(s)].at(-1).getBoundingClientRect();
    return { x: Math.max(0, b.x - 12), y: Math.max(0, b.y - 12), width: Math.min(1280, b.width + 24), height: Math.min(800 - Math.max(0, b.y - 12), Math.max(b.height, 80) + 24) };
  }, sel);
  const times = [];
  while (Date.now() - t0 < ms) {
    await page.screenshot({ path: `${dir}/${String(times.length).padStart(3, '0')}.png`, clip: r });
    times.push(Date.now() - t0);
  }
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log(`  filmed ${label}: ${times.length} frames`);
}

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
  const r = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, PASSWORD);
  if (r) throw new Error(`login: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 40000 });
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Зонд' }, { kind: 'home' });
  });
  await sleep(1500);
  await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
  await sleep(1200);

  const plates = await page.evaluate(() => ({ all: document.querySelectorAll('[data-sk="1"]').length, waiting: document.querySelectorAll('[data-sk-wait]').length }));
  check(plates.all > 0 && plates.waiting === 0, `every plate of the home page is shown (${plates.all} plates, ${plates.waiting} still unseen)`);

  log('the nick menu');
  await watch();
  await film('nick', '.nick-menu-pop', () => page.evaluate((n) => [...document.querySelectorAll('.link-btn')].find((b) => b.textContent.trim() === `@${n}`)?.click(), name));
  await report('nick menu');
  // Opened again once it is gone for good (the author saw it blink then, not the first time).
  for (const k of [2, 3]) {
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 790);
    await sleep(1500);
    await watch();
    await film(`nick${k}`, '.nick-menu-pop', () => page.evaluate((n) => [...document.querySelectorAll('.link-btn')].find((b) => b.textContent.trim() === `@${n}`)?.click(), name));
    await report(`nick menu, opening ${k}`);
  }
  await page.mouse.click(5, 790);
  await sleep(1200);

  log('the profile');
  await page.evaluate((n) => [...document.querySelectorAll('.link-btn')].find((b) => b.textContent.trim() === `@${n}`)?.click(), name);
  await sleep(1200);
  await watch();
  await film('profile', '.card.dialog', () => page.evaluate(() => [...document.querySelectorAll('.nick-menu-pop [role=menuitem]')][0]?.click()), 2600);
  await report('profile');
  await page.keyboard.press('Escape');
  await sleep(800);

  log('a window that grows while the pen draws it');
  await watch();
  await film('grow', '#blink-grow', () =>
    page.evaluate(() => {
      const el = document.createElement('div');
      el.id = 'blink-grow';
      el.className = 'card dialog';
      el.style.cssText = 'position:fixed;left:190px;top:150px;width:900px;height:67px;z-index:99';
      el.textContent = 'Загрузка...';
      document.body.append(el);
      setTimeout(() => {
        el.style.height = '462px';
        el.textContent = 'Профиль';
      }, 250);
      setTimeout(() => el.remove(), 1500);
    }),
  );
  await report('growing window');

  log('the game Меню');
  await page.evaluate((h) => window.__antiVoid.createSubspace('Зонд', h, null), `r${name}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game', { timeout: 60000 }).catch(() => log('  (no game screen)'));
  await sleep(3000);
  await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => /Нет|Пропустить|Закрыть/.test(b.textContent.trim()))?.click());
  await sleep(800);
  await watch();
  await film('menu', '.menu-pop-wide', () =>
    page.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === 'Меню' || e.getAttribute('aria-label') === 'Меню' || e.title === 'Меню')?.click()),
  );
  await report('game menu');
} finally {
  if (errors.length) log('page errors:', errors.slice(0, 5));
  await browser.close();
  log(failures ? `${failures} FAILED` : 'all ok');
  process.exit(failures ? 1 : 0);
}

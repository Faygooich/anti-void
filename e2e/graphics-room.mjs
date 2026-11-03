// «Настройки графики», step 3: particles share, the vignette as a cheap overlay (no post pass), flashes
// and shaking off, lamp halos off, the room drawn at 15 fps under a window.
// Servers as in e2e/graphics.mjs.   node e2e/graphics-room.mjs   (HEADED=1, GIF=1)
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const PHONE = process.env.PHONE ?? 'http://localhost:5211/';
const OUT = process.env.OUT ?? 'e2e/out/graphics-room';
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

// The game's own graphics module (graphics.ts puts it on window under ?e2e).
const setPref = (page, key, value) => page.evaluate((k, v) => window.__graphics.setGraphicsPref(k, v), key, value);
const sfx = Math.random().toString(36).slice(2, 6);
const pc = await newPage('pc', { width: 1280, height: 800 });
await signUp(pc, PC, `grm_${sfx}`, 'Комната');
await pc.evaluate((h) => window.__antiVoid.createSubspace('Комната', h, null), `rm_${sfx}`);
await waitScreen(pc, 'game');
await sleep(2500);
// Snow, a dim light with a vignette, and a lamp with a halo.
const lampId = await pc.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const a = client.state.subspace.ambience;
  client.setAmbience({ ...a, light: { ...a.light, brightness: 0.35, vignette: 0.6 }, particles: { ...a.particles, kind: 'snow', density: 1 } });
  const o = m.createSpatialObject('Лампа', 2, -1);
  o.glow = { on: true, color: '#ffd27a', radius: 4, intensity: 1.5, flicker: 'none', unlit: true, halo: true };
  client.createObject(o);
  return o.id;
});
await sleep(5000);
const game = (fn, ...a) => pc.evaluate(fn, ...a);

log('== particles');
const counts = {};
for (const p of ['all', 'less', 'min', 'off']) {
  await setPref(pc, 'particles', p);
  await sleep(400);
  counts[p] = await game(() => window.__antiVoid.game.ambience.fields.reduce((n, f) => n + (f.points.visible ? f.points.geometry.drawRange.count : 0), 0));
}
check(counts.all > 0 && Math.abs(counts.less - counts.all / 2) <= 1 && Math.abs(counts.min - counts.all / 4) <= 1 && counts.off === 0, `drawn: ${JSON.stringify(counts)}`);

log('== vignette: an overlay, no second pass');
await sleep(3500);
check(await game(() => window.__antiVoid.game.engine.post === null), 'no post pass for the vignette');
check(await game(() => !!document.querySelector('.vignette-overlay')?.style.background.includes('radial-gradient')), 'the overlay draws it');
// The overlay against the shader's own vignette (a capture still draws it), at points clear of the HUD.
const diff = await game(async () => {
  const engine = window.__antiVoid.game.engine;
  const shot = engine.capture(innerWidth, innerHeight);
  const g = shot.getContext('2d');
  const pts = [[260, 260], [1040, 260], [200, 520], [1080, 560], [640, 180]];
  return pts.map(([x, y]) => Array.from(g.getImageData(x, y, 1, 1).data).slice(0, 3));
});
await pc.screenshot({ path: `${OUT}/vignette-overlay.png` });
log('  shader (capture) colours at 5 points:', JSON.stringify(diff));

log('== flashes and shaking');
await setPref(pc, 'flashes', false);
const offFlash = await game(async () => {
  const g = window.__antiVoid.game;
  g.ambience.screen.flash('#ffffff', 1, 1);
  await new Promise((r) => setTimeout(r, 150));
  return g.engine.flash;
});
await setPref(pc, 'flashes', true);
const onFlash = await game(async () => {
  const g = window.__antiVoid.game;
  g.ambience.screen.flash('#ffffff', 1, 1);
  await new Promise((r) => setTimeout(r, 150));
  return g.engine.flash;
});
check(offFlash === 0 && onFlash > 0.1, `flash off ${offFlash}, on ${onFlash.toFixed(2)}`);

log('== lamp halos');
const halo = () => game((id) => window.__antiVoid.game.ambience.lamps.halos.get(id)?.sprite.visible ?? null, lampId);
const haloOn = await halo();
await setPref(pc, 'halos', false);
await sleep(300);
const haloOff = await halo();
await setPref(pc, 'halos', true);
check(haloOn === true && !haloOff, `halo shown ${haloOn}, hidden ${haloOff}`);

log('== battery: a window over the room');
await setPref(pc, 'particles', 'all');
await film(pc, '1-pc-window', async () => {
  await glideClick(pc, 'button', 'Меню');
  await sleep(700);
  await glideClick(pc, '.menu-pop button', 'Настройки');
  await sleep(2500);
  const covered = await game(() => window.__graphics.roomFps.get());
  check(covered >= 12 && covered <= 17, `under «Настройки»: ${covered} frames/s`);
  await glideClick(pc, '.dialog button', 'Графика...');
  await sleep(1200);
  await glideClick(pc, '.dialog .segmented button', 'Минимум');
  await sleep(1200);
  await glideClick(pc, '.dialog .segmented button', 'Все');
  await sleep(800);
  await pc.keyboard.press('Escape');
  await sleep(400);
  await pc.keyboard.press('Escape');
  await sleep(2500);
});
const open = await game(() => window.__graphics.roomFps.get());
check(open >= 50, `closed again: ${open} frames/s`);
check(await game(() => window.__graphics.screenCovered.get() === 0), 'nothing counted as covering');
await pc.screenshot({ path: `${OUT}/room.png` });

log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

// «Настройки графики», step 4: the home Матия still, interface animations off, frame sheets held on the first
// frame, «Качество текстур» from the next room, the window's new rows.
// Servers as in e2e/graphics.mjs.   node e2e/graphics-pictures.mjs   (HEADED=1, GIF=1)
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const PHONE = process.env.PHONE ?? 'http://localhost:5211/';
const OUT = process.env.OUT ?? 'e2e/out/graphics-pictures';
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

const setPref = (page, key, value) => page.evaluate((k, v) => window.__graphics.setGraphicsPref(k, v), key, value);
const sfx = Math.random().toString(36).slice(2, 6);
const pc = await newPage('pc', { width: 1280, height: 800 });
await signUp(pc, PC, `gpi_${sfx}`, 'Кадры');

log('== home: the Матия stands still when «Живая Матия на главной» is off');
// Draws of the home layer = clears of its canvas (with smoothing two per frame: target and screen).
const homeDraws = (ms = 3000) =>
  pc.evaluate(async (t) => {
    const canvas = document.querySelector('.home-matia-layer canvas');
    const proto = WebGL2RenderingContext.prototype;
    const clear = proto.clear;
    let n = 0;
    proto.clear = function (bits) {
      if (this.canvas === canvas) n++;
      return clear.call(this, bits);
    };
    await new Promise((r) => setTimeout(r, t));
    proto.clear = clear;
    return (n * 1000) / t;
  }, ms);
const liveRate = await homeDraws();
await pc.evaluate(() => window.__graphics.setHomeMatiaLive(false));
await sleep(500);
const stillRate = await homeDraws();
check(liveRate > 40 && stillRate <= 5, `home draws per second: live ${liveRate.toFixed(1)}, still ${stillRate.toFixed(1)}`);
await pc.screenshot({ path: `${OUT}/home-still.png` });
await pc.evaluate(() => window.__graphics.setHomeMatiaLive(true));

log('== interface animations off');
await pc.evaluate(() => window.__uiMotion.setUiMotion(false));
const calm = await pc.evaluate(() => {
  const el = document.querySelector('.home .link-btn') ?? document.body;
  return { cls: document.documentElement.classList.contains('calm'), transition: getComputedStyle(el).transitionDuration, saved: localStorage.getItem('anti-void.uiMotion') };
});
check(calm.cls && calm.saved === 'off' && /^(1e-05s|0\.00001s|0s)/.test(calm.transition), `calm: ${JSON.stringify(calm)}`);
await pc.evaluate(() => window.__uiMotion.setUiMotion(true));
check(await pc.evaluate(() => !document.documentElement.classList.contains('calm')), 'on again: moves again');

log('== a room: a 4-frame sheet on an object and on the floor, and a big picture');
await pc.evaluate((h) => window.__antiVoid.createSubspace('Кадры', h, null), `pi_${sfx}`);
await waitScreen(pc, 'game');
await sleep(2500);
const ids = await pc.evaluate(async () => {
  const make = async (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'));
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'p.png', { type: 'image/png' }), 'p.png', 'image')).id;
  };
  const colours = ['#d1495b', '#edae49', '#00798c', '#30638e'];
  const sheet = await make(256, 64, (g) => colours.forEach((c, i) => ((g.fillStyle = c), g.fillRect(i * 64, 0, 64, 64))));
  const big = await make(3000, 3000, (g) => {
    g.fillStyle = '#7a9e7e';
    g.fillRect(0, 0, 3000, 3000);
    g.fillStyle = '#2c2a27';
    g.font = 'bold 900px sans-serif';
    g.fillText('3000', 300, 1800);
  });
  return { sheet, big };
});
const objIds = await pc.evaluate(async (ids) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, floor: { ...s.floor, texture: ids.sheet, repeat: 3, frames: 4, fps: 4 } });
  const a = m.createSpatialObject('Кадры', 1.5, 0.5);
  a.sprite = { ...a.sprite, assetId: ids.sheet, frameWidth: 64, frameHeight: 64, frameCount: 4, fps: 4 };
  a.animation = { playing: true, loop: true };
  client.createObject(a);
  const b = m.createSpatialObject('Большая', -1.5, 0.5);
  b.sprite = { ...b.sprite, assetId: ids.big, frameWidth: 3000, frameHeight: 3000 };
  client.createObject(b);
  return { sheet: a.id, big: b.id };
}, ids);
await sleep(4000);
const frames = () =>
  pc.evaluate(async (id) => {
    const g = window.__antiVoid.game;
    const seen = { obj: new Set(), floor: new Set() };
    for (let i = 0; i < 8; i++) {
      seen.obj.add(g.objects.views.get(id).shownFrame);
      seen.floor.add(g.roomView.surfaces.get('floor').shownFrame);
      await new Promise((r) => setTimeout(r, 160));
    }
    return { obj: [...seen.obj], floor: [...seen.floor] };
  }, objIds.sheet);
const playing = await frames();
await setPref(pc, 'animSheets', false);
await sleep(400);
const held = await frames();
check(playing.obj.length > 1 && playing.floor.length > 1, `playing: ${JSON.stringify(playing)}`);
check(held.obj.join() === '0' && held.floor.join() === '0', `«Анимировать картинки» off, first frame: ${JSON.stringify(held)}`);
await setPref(pc, 'animSheets', true);
const bigSide = () => pc.evaluate((id) => {
  const img = window.__antiVoid.game.objects.meshOf(id)?.material.map?.image;
  return img ? Math.max(img.width, img.height) : null;
}, objIds.big);
const before = await bigSide();
await setPref(pc, 'textures', 'low');
await sleep(800);
const sameRoom = await bigSide();
await pc.evaluate(() => window.__antiVoid.leaveGame());
await sleep(2000);
await pc.evaluate((h) => window.__antiVoid.requestEnter(`@${h}`, null), `pi_${sfx}`);
await waitScreen(pc, 'game');
await sleep(5000);
const after = await bigSide();
check(before === 3000 && sameRoom === 3000 && after === 1024, `big picture side: before ${before}, same room ${sameRoom}, after re-entering ${after}`);
await pc.screenshot({ path: `${OUT}/room-low.png` });

log('== the window, filmed');
await film(pc, '1-window', async () => {
  await glideClick(pc, 'button', 'Меню');
  await sleep(700);
  await glideClick(pc, '.menu-pop button', 'Настройки');
  await sleep(900);
  await glideClick(pc, '.dialog button', 'Графика...');
  await sleep(1000);
  for (let i = 0; i < 6; i++) {
    await pc.mouse.move(640, 500);
    await pc.mouse.wheel({ deltaY: 220 });
    await sleep(350);
  }
  await sleep(800);
});
await pc.screenshot({ path: `${OUT}/window-bottom.png` });

log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

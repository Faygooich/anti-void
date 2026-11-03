// «Сглаживание» on pixel art: a 16×16 floor tile and a 16×16 sprite, smoothing off and on.
// Servers as in e2e/graphics.mjs.   node e2e/graphics-pixel.mjs   (HEADED=1)
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const PHONE = process.env.PHONE ?? 'http://localhost:5211/';
const OUT = process.env.OUT ?? 'e2e/out/graphics-pixel';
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

const errors = [];
const sfx = Math.random().toString(36).slice(2, 6);
const pc = await newPage('pc', { width: 1280, height: 800 });
pc.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await signUp(pc, PC, `gpx_${sfx}`, 'Пиксель');
await pc.evaluate((h) => window.__antiVoid.createSubspace('Пиксели', h, null), `px_${sfx}`);
await waitScreen(pc, 'game');
await sleep(2500);
// A 16×16 pixel-art floor tile (diagonal stripes) and a 16×16 round sprite with see-through corners.
const ids = await pc.evaluate(async () => {
  const make = async (draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d');
    draw(g);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'p.png', { type: 'image/png' }), 'p.png', 'image')).id;
  };
  const floor = await make((g) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      g.fillStyle = (x + y) % 8 < 4 ? '#3d6e8f' : '#e9d8a6';
      g.fillRect(x, y, 1, 1);
    }
  });
  const ball = await make((g) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d > 7.6) continue;
      g.fillStyle = d > 6 ? '#202020' : (x + y) % 4 < 2 ? '#d1495b' : '#edae49';
      g.fillRect(x, y, 1, 1);
    }
  });
  return { floor, ball };
});
await pc.evaluate(async (ids) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, floor: { ...s.floor, texture: ids.floor, repeat: 4, pixelArt: true } });
  const o = m.createSpatialObject('Шар', 1.6, 0.8);
  o.sprite = { ...o.sprite, assetId: ids.ball, frameWidth: 16, frameHeight: 16, pixelArt: true };
  client.createObject(o);
  // The same picture, smooth: its soft edges must look the same with smoothing on and off.
  const q = m.createSpatialObject('Мягкий шар', -1.6, 0.8);
  q.sprite = { ...q.sprite, assetId: ids.ball, frameWidth: 16, frameHeight: 16, pixelArt: false };
  client.createObject(q);
}, ids);
await sleep(3500);
const set = (v) => pc.evaluate((on) => window.__graphics.setGraphicsPref('antialias', on), v);
for (const on of [false, true]) {
  await set(on);
  await sleep(700);
  await pc.screenshot({ path: `${OUT}/full-${on ? 'on' : 'off'}.png` });
}
log('console errors:', errors.length ? errors.slice(0, 3) : 'none');
check(!errors.some((e) => /shader|program|GLSL|WebGL/i.test(e)), 'no shader errors');
log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

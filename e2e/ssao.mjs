// «Затенение в щелях» (SSAO) and «Затенение углов» in a plain white room: a 16×16 pixel-art sprite,
// a thin 2-pixel stick and a smooth one standing near the back wall. Shots with each shading off and
// on, so the light rim round flat things, the dark outline behind them and the grainy pattern on a
// white wall can be seen (and compared before and after a change).
// Servers as in e2e/graphics.mjs.   node e2e/ssao.mjs   (HEADED=1, TAG=before|after)
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const TAG = process.env.TAG ?? 'now';
const OUT = process.env.OUT ?? `e2e/out/ssao/${TAG}`;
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

const errors = [];
// The tab Firefox opened with: a new one's viewport sometimes fails here with "no such frame".
const page = (await browser.pages())[0] ?? (await browser.newPage());
for (let i = 0; ; i++) {
  try {
    await page.setViewport({ width: 1280, height: 800 });
    break;
  } catch (e) {
    if (i >= 4) throw e;
    await sleep(2000);
  }
}
page.on('pageerror', (e) => (errors.push(e.message), log('PAGEERROR', e.message)));
page.on('console', (m) => {
  const text = m.text();
  if (m.type() === 'error' || /GL_INVALID|WebGL warning|feedback/i.test(text)) (errors.push(text), log('console', text));
});
const waitScreen = (name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);

const sfx = Math.random().toString(36).slice(2, 6);
await page.goto(`${PC}?e2e=1`).catch(() => page.goto(`${PC}?e2e=1`));
await waitScreen('auth', 120000);
const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), `ssao_${sfx}`);
if (r) throw new Error(`register: ${JSON.stringify(r)}`);
await waitScreen('home');
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Щели' }, { kind: 'home' });
});
await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
await sleep(1500);
await page.evaluate((h) => window.__antiVoid.createSubspace('Щели', h, null), `ss_${sfx}`);
await waitScreen('game');
await sleep(2500);

const ids = await page.evaluate(async () => {
  const make = async (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'));
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'p.png', { type: 'image/png' }), 'p.png', 'image')).id;
  };
  const ball = await make(16, 16, (g) => {
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x - 7.5, y - 7.5);
        if (d > 7.6) continue;
        g.fillStyle = d > 6 ? '#202020' : (x + y) % 4 < 2 ? '#d1495b' : '#edae49';
        g.fillRect(x, y, 1, 1);
      }
  });
  const stick = await make(2, 48, (g) => {
    g.fillStyle = '#303030';
    g.fillRect(0, 0, 2, 48);
  });
  return { ball, stick };
});

// Everything white, full light, no particles; the Матия's own spot and the objects' blots off, so only the two shadings darken anything.
await page.evaluate(async (ids) => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const st = client.state.subspace;
  const white = { color: '#ffffff', texture: null, repeat: 1, pixelArt: false };
  const s = st.surfaces;
  client.setSurfaces({ ...s, floor: { ...s.floor, ...white }, ceiling: { ...s.ceiling, ...white }, north: { ...s.north, ...white }, south: { ...s.south, ...white }, east: { ...s.east, ...white }, west: { ...s.west, ...white } });
  const a = st.ambience;
  client.setAmbience({ ...a, particles: { ...a.particles, density: 0 } });
  const put = (name, x, z, asset, w, h, pixelArt) => {
    const o = m.createSpatialObject(name, x, z);
    o.sprite = { ...o.sprite, assetId: asset, frameWidth: w, frameHeight: h, pixelArt };
    o.billboard = 'none';
    if (o.shadow) o.shadow = { ...o.shadow, on: false };
    client.createObject(o);
  };
  // Back wall is behind the spawn as the camera looks: put them a little in front of it, and one far from it.
  put('Шар у стены', -1.2, -5.2, ids.ball, 16, 16, true);
  put('Палка у стены', 0.2, -5.4, ids.stick, 2, 48, true);
  put('Шар в метре', 1.6, -4.2, ids.ball, 16, 16, true);
  put('Мягкий шар', 3.2, -5.2, ids.ball, 16, 16, false);
}, ids);
await sleep(4000);

const set = (k, v) => page.evaluate((k, v) => window.__graphics.setGraphicsPref(k, v), k, v);
for (const k of ['bloom', 'rays', 'softParticles']) await set(k, false);
await set('shadows', 'off');
await set('antialias', true);

const shoot = async (name) => {
  await sleep(900);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  // The engine's own picture too (no interface over it), the same size as the window.
  const url = await page.evaluate(() => window.__antiVoid.game.engine.capture(1280, 800).toDataURL('image/png'));
  writeFileSync(`${OUT}/${name}-capture.png`, Buffer.from(url.split(',')[1], 'base64'));
  log('shot', name);
};
for (const [corners, ssao, name] of [
  [false, false, 'none'],
  [false, true, 'ssao'],
  [true, false, 'corners'],
  [true, true, 'both'],
]) {
  await set('corners', corners);
  await set('ssao', ssao);
  await shoot(name);
}
await set('antialias', false);
await set('ssao', true);
await shoot('both-noaa');

log('fps with both on:', await page.evaluate(() => window.__graphics.roomFps.get()));
check(!errors.some((e) => /shader|program|GLSL|WebGL/i.test(e)), `no shader errors (${errors.length} errors)`);
log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();
process.exit(failures ? 1 : 0);

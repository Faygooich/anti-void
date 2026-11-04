// «Настройки графики», step 5 («Красота»): corner shading, lamp shadows, soft particles.
// Servers as in e2e/graphics.mjs.   node e2e/graphics-beauty.mjs   (HEADED=1, GIF=1)
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const PC = process.env.PC ?? 'http://127.0.0.1:5211/';
const OUT = process.env.OUT ?? 'e2e/out/graphics-beauty';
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
async function newPage(name, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', (e) => (errors.push(e.message), log(`[${name}] PAGEERROR`, e.message)));
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() === 'error' || /GL_INVALID|WebGL warning|feedback/i.test(text)) (errors.push(text), log(`[${name}] console`, text));
  });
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
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
}

const setPref = (page, key, value) => page.evaluate((k, v) => window.__graphics.setGraphicsPref(k, v), key, value);
const sfx = Math.random().toString(36).slice(2, 6);
const pc = await newPage('pc', { width: 1280, height: 800 });
await signUp(pc, PC, `gbt_${sfx}`, 'Красота');
await pc.evaluate((h) => window.__antiVoid.createSubspace('Красота', h, null), `bt_${sfx}`);
await waitScreen(pc, 'game');
await sleep(2500);
// A dim room, snow, and a warm lamp a little way off the Матия.
await pc.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const a = client.state.subspace.ambience;
  client.setAmbience({ ...a, light: { ...a.light, brightness: 0.3 }, particles: { ...a.particles, kind: 'snow', density: 1 } });
  const o = m.createSpatialObject('Лампа', 1.6, -0.8);
  o.glow = { on: true, color: '#ffd27a', radius: 5, intensity: 1.6, flicker: 'none', unlit: true, halo: true };
  client.createObject(o);
});
await sleep(5000);
const game = (fn, ...a) => pc.evaluate(fn, ...a);
const mean = () =>
  game(() => {
    const c = window.__antiVoid.game.engine.capture(640, 400);
    const d = c.getContext('2d').getImageData(0, 0, 640, 400).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 4) / 3;
  });

log('== level «Высоко» turns all three on, «Средне» off');
await game(() => window.__graphics.setGraphicsLevel('medium'));
const mid = await game(() => window.__graphics.graphics.get().prefs);
await game(() => window.__graphics.setGraphicsLevel('high'));
const high = await game(() => window.__graphics.graphics.get().prefs);
check(!mid.corners && mid.shadows === 'off' && !mid.softParticles && high.corners && high.shadows === 'real' && high.softParticles, `medium ${mid.corners}/${mid.shadows}/${mid.softParticles}, high ${high.corners}/${high.shadows}/${high.softParticles}`);

log('== corner shading');
for (const k of ['ssao', 'bloom', 'rays']) await setPref(pc, k, false);
await setPref(pc, 'shadows', 'off');
await setPref(pc, 'particles', 'off');
await setPref(pc, 'corners', false);
await sleep(600);
const cornersOff = await mean();
await pc.screenshot({ path: `${OUT}/corners-off.png` });
await setPref(pc, 'corners', true);
await sleep(600);
const cornersOn = await mean();
await pc.screenshot({ path: `${OUT}/corners-on.png` });
check(cornersOn < cornersOff - 0.3, `picture darker with it: ${cornersOff.toFixed(2)} → ${cornersOn.toFixed(2)}`);

log('== lamp shadow');
const shadowParts = () => game(() => window.__antiVoid.game.avatar.lampShadow?.parts.filter((p) => p.mesh.visible).length ?? -1);
const offParts = await shadowParts();
const shadowOff = await mean();
await pc.screenshot({ path: `${OUT}/shadow-off.png` });
await setPref(pc, 'shadows', 'fast');
await sleep(600);
const onParts = await shadowParts();
const shadowOn = await mean();
check(shadowOn < shadowOff - 0.1, `the shadow darkens the picture: ${shadowOff.toFixed(2)} → ${shadowOn.toFixed(2)}`);
const strength = await game(() => window.__antiVoid.game.avatar.lampShadow.strength);
await pc.screenshot({ path: `${OUT}/shadow-on.png` });
check(offParts === 0 && onParts > 3, `shadow parts drawn: off ${offParts}, on ${onParts} (strength ${strength.toFixed(2)})`);

log('== soft particles');
await setPref(pc, 'particles', 'all');
await setPref(pc, 'softParticles', false);
await sleep(600);
const softOff = await game(async () => (await import('/src/game/ambience/softParticles.ts')).softDepth.avSoftOn.value);
await setPref(pc, 'softParticles', true);
await sleep(600);
// A dev module may be a second copy after a hot update: the engine's own field says what it drew from.
const softOn = await game(() => !!window.__antiVoid.game.engine.softFrom?.depthTexture);
await pc.screenshot({ path: `${OUT}/soft-on.png` });
check(softOn, `the room is drawn with a depth picture for the particles (module copy said ${softOff})`);
const fps = await game(() => window.__graphics.roomFps.get());
check(fps >= 45, `still ${fps} frames/s with everything on`);
const shot = await game(() => window.__antiVoid.game.engine.capture(800, 500).toDataURL('image/png'));
writeFileSync(`${OUT}/capture-soft.png`, Buffer.from(shot.split(',')[1], 'base64'));
check(true, 'a screenshot with soft particles was taken');

log('== a walk round the lamp');
await film(pc, '1-walk', async () => {
  for (const [key, ms] of [
    ['d', 900],
    ['w', 700],
    ['a', 1500],
    ['s', 1200],
    ['d', 900],
  ]) {
    await pc.keyboard.down(key);
    await sleep(ms);
    await pc.keyboard.up(key);
    await sleep(200);
  }
});

log('== the window');
await glideClick(pc, 'button', 'Меню');
await sleep(700);
await glideClick(pc, '.menu-pop button', 'Настройки');
await sleep(1000);
await glideClick(pc, '.dialog button', 'Графика...');
await sleep(1500);
await pc.evaluate(() => {
  const h = [...document.querySelectorAll('.dialog .h3')].find((e) => e.textContent.includes('Красота'));
  h?.scrollIntoView({ block: 'start' });
});
await sleep(600);
await pc.screenshot({ path: `${OUT}/window.png` });
check(await pc.evaluate(() => ['Затенение углов', 'Тени', 'Мягкие частицы', 'Затенение в щелях', 'Свечение ламп', 'Лучи от ламп'].every((t) => document.querySelector('.dialog').textContent.includes(t))), 'all rows under «Красота»');

check(errors.length === 0, `no errors (${errors.length})`);
log(failures ? `FAILED (${failures})` : 'OK');
await browser.close();

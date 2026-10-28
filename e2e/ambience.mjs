// Ambience: fog, light and tint, lamps, particles, and interactions that change them (for
// everyone or for oneself), plus flashes, lightning and shake.
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/ambience.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/ambience';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Туман', `amb${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};

// Two lamps, a poster, a switch with rules.
const ids = await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const { lampSprite, LAMP_SPRITE } = await import('/src/editor/object/lampSprite.ts');
  const store = window.__antiVoid.persistence.assets;
  const client = window.__antiVoid.screen.get().session.client;
  const asset = await lampSprite(store);
  const warm = m.createLampObject('лампа', -2.5, -2.5, { assetId: asset, ...LAMP_SPRITE });
  const cold = m.createLampObject('лампа 2', 3, -1, { assetId: asset, ...LAMP_SPRITE });
  cold.glow = { ...cold.glow, color: '#7fb8ff', radius: 3.5, flicker: 'candle' };
  const poster = m.createWallObject('постер', 'north', 1, 2);
  const sw = m.createSpatialObject('выключатель', 1.5, 1.5);
  sw.rules = [];
  for (const o of [warm, cold, poster, sw]) client.createObject(o);
  await new Promise((r) => setTimeout(r, 1500));
  return { warm: warm.id, cold: cold.id, sw: sw.id };
});

// Moods to look at, spelled out (the game itself has no ready-made ones).
const P = (kind, density, extra = {}) => ({ kind, density, color: null, speed: 1, wind: 0, texture: null, size: 1, ...extra });
const L = (brightness, tint, vignette) => ({ brightness, tint, vignette, sky: true });
const F = (mode, color, near, density) => ({ mode, color, near, density });
const DAY = { fog: F('off', null, 4, 0.4), light: L(1, '#ffffff', 0), particles: P('none', 0.5) };
const MOODS = {
  day: DAY,
  night: { ...DAY, light: L(0.28, '#8ea2ff', 0.35), particles: P('fireflies', 0.6) },
  basement: { fog: F('linear', '#0b0a09', 3, 0.5), light: L(0.12, '#c9b79a', 0.6), particles: P('dust', 0.45) },
  foggyMorning: { ...DAY, fog: F('dense', null, 0, 0.55), light: L(0.92, '#e6eeff', 0.1) },
  blizzard: { fog: F('dense', null, 0, 0.7), light: L(0.8, '#d8e6ff', 0.2), particles: P('snow', 1, { speed: 2.2, wind: 0.7 }) },
  rain: { ...DAY, light: L(0.6, '#c8d4ff', 0.3), particles: P('rain', 0.8, { wind: 0.2 }) },
  dusk: { fog: F('linear', '#f3b58a', 8, 0.3), light: L(0.85, '#ffc9a0', 0.25), particles: P('dust', 0.3) },
  alarm: { ...DAY, light: L(0.45, '#ff5a4f', 0.55) },
};

const setAmbience = (mood) =>
  page.evaluate(async (next) => {
    window.__antiVoid.screen.get().session.client.setAmbience(next);
    await new Promise((r) => setTimeout(r, 1200));
  }, MOODS[mood]);

const rule = (actions) =>
  page.evaluate(
    async (id, actions) => {
      const client = window.__antiVoid.screen.get().session.client;
      const o = client.state.getObject(id);
      client.updateObject({ ...o, rules: [{ id: 'r' + Math.random(), enabled: true, trigger: { type: 'click' }, conditions: [], actions, cooldown: 0 }] });
      await new Promise((r) => setTimeout(r, 500));
      client.interact(id, 'click');
    },
    ids.sw,
    actions,
  );

await shot('01-day-unchanged');

await setAmbience('night');
await sleep(1500);
await shot('02-night-lamps-fireflies');

await setAmbience('basement');
await shot('03-basement');

await setAmbience('foggyMorning');
await shot('04-foggy-morning');

await setAmbience('blizzard');
await sleep(1000);
await shot('05-blizzard');

await setAmbience('rain');
await sleep(1000);
await shot('06-rain');

await setAmbience('dusk');
await shot('07-dusk');

await setAmbience('alarm');
await shot('08-alarm');

// Back to day, then an interaction glides into night for everyone over 3 s.
await setAmbience('day');
await rule([
  { type: 'setLight', brightness: 0.28, tint: '#8ea2ff', vignette: 0.35, fade: 3, audience: 'all' },
  { type: 'setParticles', kind: 'fireflies', density: 0.6, color: null, speed: 1, wind: 0, texture: null, size: 1, fade: 3, audience: 'all' },
]);
await sleep(700);
await shot('09-fade-a-0.7s');
await sleep(800);
await shot('09-fade-b-1.5s');
await sleep(2200);
await shot('09-fade-c-done');

// Switch the warm lamp off for everyone.
await page.evaluate(async (id) => {
  const client = window.__antiVoid.screen.get().session.client;
  client.interact(id, 'click');
  await new Promise((r) => setTimeout(r, 800));
}, ids.warm);
await shot('10-warm-lamp-off');

// Personal fog.
await rule([{ type: 'setFog', mode: 'dense', color: '#101018', density: 0.8, near: 0.5, fade: 1, audience: 'self' }]);
await sleep(1500);
await shot('11-personal-fog');
const shared = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.ambience.fog.mode);
log('room fog after a personal one:', shared);

await rule([{ type: 'resetAmbience', fade: 0.5 }]);
await sleep(900);
await shot('12-personal-dropped');

// Lightning: a few frames through the storm.
await rule([{ type: 'lightning', strikes: 3, audience: 'all' }]);
for (let i = 0; i < 6; i++) {
  await sleep(70);
  await shot(`13-lightning-${i}`);
}
await sleep(1200);
await rule([{ type: 'flash', color: '#ff3b30', seconds: 0.8, strength: 0.7, audience: 'all' }]);
await sleep(120);
await shot('14-red-flash');
await sleep(1000);

// The editor: room tab with the ambience section, the lamp's glow section, a new action.
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(600);
};
await clickText('Редактор');
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Новый объект'))?.click());
await sleep(250);
await sleep(1200);
await shot('15-editor-choose-lamp');
await clickText('Назад');
await clickText('Комната').catch(() => log('no room tab'));
await page.evaluate(() => document.querySelector('.object-panel .scroll')?.scrollTo(0, 99999));
await sleep(600);
await shot('16-editor-room-ambience');
await clickText('Объекты').catch(() => log('no objects tab'));
await page.evaluate((id) => window.__antiVoid.game.select(id), ids.cold);
await sleep(1200);
await clickText('Свечение', '.section > button').catch(() => log('no glow section'));
await sleep(600);
await shot('17-editor-lamp-glow');
await clickText('Взаимодейств', '.section > button').catch(() => log('no interaction section'));
await sleep(600);
await page.evaluate(() => {
  const s = document.querySelector('.object-panel .scroll');
  s?.scrollTo(0, 99999);
});
await sleep(500);
await shot('18-editor-lamp-rules');

log('errors', errors.length ? errors : 'none');
await browser.close();

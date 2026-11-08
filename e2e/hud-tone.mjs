// The contrast test of the HUD's bare words (game/hudTone.ts): in a bright room they keep their ink, in a
// dark one they turn paper-coloured (data-tone="dark"), by the picture behind each of them.
// Uses the Pages edition: npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/hud-tone.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/hud-tone';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const fail = (m) => (console.error('FAIL', m), (failed = true));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}?e2e=1`);
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Тон', `tone${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
await sleep(2000);

const tones = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.hud-tl > .tiny, .hud-tr > .tiny, .hud-br .btn-ghost:not(.menu-pop *), .chat-open')].map((e) => ({
      text: e.textContent.trim().slice(0, 24),
      tone: e.dataset.tone ?? 'ink',
    })),
  );
const L = (brightness, vignette) => ({ brightness, tint: '#ffffff', vignette, sky: true });
const set = (light) =>
  page.evaluate(async (l) => {
    window.__antiVoid.screen.get().session.client.setAmbience({ fog: { mode: 'off', color: null, near: 4, density: 0.4 }, light: l, particles: { kind: 'none', density: 0.5, color: null, speed: 1, wind: 0, texture: null, size: 1 } });
    await new Promise((r) => setTimeout(r, 2500));
  }, light);

await set(L(1, 0));
const day = await tones();
log('day', JSON.stringify(day));
await page.screenshot({ path: `${OUT}/day.png` });
await set(L(0.05, 0.6));
const night = await tones();
log('night', JSON.stringify(night));
await page.screenshot({ path: `${OUT}/night.png` });
if (!day.length) fail('no targets found');
if (night.every((t) => t.tone === 'ink')) fail('nothing turned to paper in a dark room');
if (day.some((t) => t.tone === 'dark')) log('note: some words are dark-toned in the bright room (its picture is dark there?)');
if (errors.length) fail('page errors: ' + errors.join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);

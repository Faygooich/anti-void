// The HUD's bare words (room and role, players count, Эмоции / Музыка, the chat hint) must stay
// readable in a dark room: a basement and a night, the whole screen and the HUD's corners.
// Uses the Pages edition: node node_modules/vite/bin/vite.js --mode pages --host 127.0.0.1 --port 5243
//   BASE=http://127.0.0.1:5243/ OUT=e2e/out/hud-dark node e2e/hud-dark.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5243/';
const OUT = process.env.OUT ?? 'e2e/out/hud-dark';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};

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

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Подвал', `dark${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

const P = (kind, density) => ({ kind, density, color: null, speed: 1, wind: 0, texture: null, size: 1 });
const L = (brightness, tint, vignette) => ({ brightness, tint, vignette, sky: true });
const F = (mode, color, near, density) => ({ mode, color, near, density });
const MOODS = {
  day: { fog: F('off', null, 4, 0.4), light: L(1, '#ffffff', 0), particles: P('none', 0.5) },
  basement: { fog: F('linear', '#0b0a09', 3, 0.5), light: L(0.12, '#c9b79a', 0.6), particles: P('dust', 0.45) },
  night: { fog: F('off', null, 4, 0.4), light: L(0.28, '#8ea2ff', 0.35), particles: P('fireflies', 0.6) },
};
const corner = async (name, sel) => {
  const clip = await page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r && { x: Math.max(0, r.x - 12), y: Math.max(0, r.y - 12), width: r.width + 24, height: r.height + 24 };
  }, sel);
  if (clip) await page.screenshot({ path: `${OUT}/${name}.png`, clip });
};
for (const mood of Object.keys(MOODS)) {
  await page.evaluate(async (next) => {
    window.__antiVoid.screen.get().session.client.setAmbience(next);
    await new Promise((r) => setTimeout(r, 1500));
  }, MOODS[mood]);
  await page.mouse.move(640, 400);
  await sleep(300);
  const seen = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.hud-br .btn-ghost')].find((x) => x.textContent.includes('Эмоции'));
    return { dark: document.querySelector('.hud')?.hasAttribute('data-dark'), emotes: b && getComputedStyle(b).color };
  });
  log(mood, JSON.stringify(seen));
  // Light words on dark (paper rgb(244, 243, 240)), ink on light.
  const want = mood !== 'day';
  if (seen.dark !== want) fail(`${mood}: data-dark is ${seen.dark}`);
  if (want !== (seen.emotes === 'rgb(244, 243, 240)')) fail(`${mood}: «Эмоции» are ${seen.emotes}`);
  await page.screenshot({ path: `${OUT}/${mood}.png` });
  await corner(`${mood}-tl`, '.hud-tl');
  await corner(`${mood}-br`, '.hud-br');
  log('shot', mood);
}
if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'ALL OK');
await browser.close();

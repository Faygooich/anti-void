// New Year 2027, step 13: what the season costs in frames. The same subspace (rain, a fir, a poster)
// on 30.12 (no event) and on 31.12 (snow falling and lying on the floor, walls and pictures), on a
// PC (1280×800, «Средне») and at a phone's size (390×844, «Низко»), the frame cap off so the frame
// time shows. Also the home screen on 30.12 against 31.12 (garland lit, snow 90, gifts out of view).
// The criterion from testing-plan.md §6: the event takes off at most 10% on a PC, 15% on «Низко».
// Headless Firefox draws on the CPU here, so the numbers are relative, not a real phone's.
//   BASE=http://127.0.0.1:5190/ node e2e/ny-fps.mjs
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;

const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });

/** Frames a second over `ms`, by requestAnimationFrame. */
const fps = (page, ms = 8000) =>
  page.evaluate(
    (ms) =>
      new Promise((res) => {
        let n = 0;
        const t0 = performance.now();
        const tick = () => {
          n++;
          if (performance.now() - t0 < ms) requestAnimationFrame(tick);
          else res((n * 1000) / (performance.now() - t0));
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );
const clock = (page, label) =>
  page.evaluate(async (label) => {
    document.querySelector('.season-dev-pill')?.click();
    await new Promise((r) => setTimeout(r, 400));
    const b = [...document.querySelectorAll('.season-dev button')].find((x) => x.textContent.trim() === label);
    if (!b) throw new Error(`no clock button ${label}`);
    b.click();
    // the clock stands still at the edge, so midnight comes only when we say so
    await new Promise((r) => setTimeout(r, 300));
    [...document.querySelectorAll('.season-dev button')].find((x) => x.textContent.trim() === 'Стоп')?.click();
    await new Promise((r) => setTimeout(r, 2700));
    // fold the panel away, it is not part of the game
    for (const x of document.querySelectorAll('.season-dev button')) if (x.getAttribute('aria-label') === 'Свернуть') x.click();
  }, label);

async function run(label, vw, vh, level) {
  const page = await browser.newPage();
  await page.setViewport({ width: vw, height: vh });
  await page.goto(`${BASE}?e2e=1&seasonAt=2026-12-30T12:00`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
  // the level's own settings with the frame cap off
  await page.evaluate(async (level) => {
    const g = await import('/src/game/graphics.ts');
    g.setGraphicsLevel(level);
    g.setGraphicsPref('fps', 'unlimited');
  }, level);
  await sleep(3000);
  const home30 = await fps(page);
  await clock(page, '31.12 00:00');
  await sleep(2000);
  const home31 = await fps(page);
  await clock(page, '30.12 23:59:50');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((r) => setTimeout(r, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Замер' }, { kind: 'home' });
    await a.createSubspace('Замер', `fps${Math.random().toString(36).slice(2, 7)}`, null);
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await page.evaluate(async () => {
    const amb = await import('/src/model/ambience.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const a = amb.createAmbience();
    client.setAmbience({ ...a, particles: { ...a.particles, kind: 'rain', density: 0.8 } });
  });
  // 30.12 (the clock stands at 23:59:50), then the event
  await page.evaluate(async () => {
    const c = window.__antiVoid.game;
    c.cameraCtl && (c.cameraCtl.yaw.target = 0.6);
  });
  await sleep(1500);
  const room30 = await fps(page, 6000);
  await clock(page, '31.12 00:00');
  await sleep(3000);
  const room31 = await fps(page, 6000);
  await page.close();
  const drop = (a, b) => Math.round((1 - b / a) * 100);
  log(`${label}: home ${home30.toFixed(1)} → ${home31.toFixed(1)} fps (${drop(home30, home31)}%), room ${room30.toFixed(1)} → ${room31.toFixed(1)} fps (${drop(room30, room31)}%)`);
  return { home: drop(home30, home31), room: drop(room30, room31) };
}

try {
  const pc = await run('PC 1280×800 «Средне»', 1280, 800, 'medium');
  const phone = await run('phone 390×844 «Низко»', 390, 844, 'low');
  if (pc.room > 10) failures++;
  if (phone.room > 15) failures++;
  log(`room drop: PC ${pc.room}% (≤10), phone ${phone.room}% (≤15)`);
} finally {
  await browser.close();
}
log(failures ? 'OVER THE LIMIT' : 'within the limits');
process.exit(failures ? 1 : 0);

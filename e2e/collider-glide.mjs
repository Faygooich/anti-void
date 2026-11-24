// An object a rule glides or turns into a Матия pushes her along smoothly, frame by frame, instead of
// throwing her out at once from where the object will only end up (its solids used to jump straight
// to the glide's end). A box slides 3 m over 3 s onto the Матия; a plank turns 90° over 2 s through her.
// Her x/z is sampled every frame: no step may be much bigger than the object's own step.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5194
//   BASE=http://127.0.0.1:5194/ node e2e/collider-glide.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5194/';
const OUT = 'e2e/out/collider-glide';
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
  protocolTimeout: 300000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 700 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Толчок', `push${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const box = m.createSpatialObject('Ящик', -4, 0);
  box.id = 'o_box';
  box.billboard = 'none';
  box.size = { w: 1, h: 1 };
  box.collision = { ...box.collision, enabled: true, width: 1, depth: 1 };
  box.rules = [{ id: 'go', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'moveObject', relative: true, x: 3, y: 0, z: 0, seconds: 3, ease: 'linear' }], cooldown: 0.5 }];
  const plank = m.createSpatialObject('Доска', 0, 3);
  plank.id = 'o_plank';
  plank.billboard = 'none';
  plank.size = { w: 3, h: 1 };
  plank.collision = { ...plank.collision, enabled: true, width: 3, depth: 0.3 };
  plank.rules = [{ id: 'turn', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'turnObject', relative: true, degrees: 180, seconds: 2, ease: 'linear' }], cooldown: 0.5 }];
  for (const o of [box, plank]) client.createObject(o);
  await new Promise((r) => setTimeout(r, 900));
});

/** Clicks the object, then samples the Матия's x/z every frame for `ms`. */
const track = (id, ms) =>
  page.evaluate(
    (id, ms) =>
      new Promise((res) => {
        const g = window.__antiVoid.game;
        const out = [];
        const t0 = performance.now();
        window.__antiVoid.screen.get().session.client.interact(id, 'click');
        const tick = () => {
          const c = g.objects?.colliders?.().find((b) => b.id === id);
          out.push({ t: performance.now() - t0, x: g.player.x, z: g.player.z, box: c ? `${c.minX.toFixed(3)}..${c.maxX.toFixed(3)}` : '' });
          if (performance.now() - t0 < ms) requestAnimationFrame(tick);
          else res(out);
        };
        requestAnimationFrame(tick);
      }),
    id,
    ms,
  );

const biggestStep = (s) => {
  let worst = { d: 0, t: 0 };
  // Speed over at least 50 ms: rAF samples and game frames don't line up one to one.
  for (let i = 1, j = 0; i < s.length; i++) {
    while (j < i - 1 && s[i].t - s[j + 1].t >= 50) j++;
    const d = Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z);
    const dt = (s[i].t - s[j].t) / 1000;
    const v = d / Math.max(dt, 0.05);
    if (v > worst.d) worst = { d: v, t: s[i].t, step: d };
  }
  return worst;
};

// 1) The box slides from x=-4 to x=-1 (1 m/s); the Матия stands at x=-1.5, where it ends up
// (the old solids jumped there at once and threw her out on the click).
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-1.5, 0));
await sleep(800);
const slide = await track('o_box', 3600);
const ws = biggestStep(slide);
if (process.env.TRACE) for (const s of slide) if (Math.abs(s.t - ws.t) < 300) log(Math.round(s.t), s.x.toFixed(4), s.z.toFixed(4), s.box ?? '');
const endX = slide.at(-1).x;
log('slide: start', slide[0].x.toFixed(3), 'end', endX.toFixed(3), 'fastest', ws.d.toFixed(2), 'm/s at', Math.round(ws.t), 'ms');
await page.screenshot({ path: `${OUT}/01-slide-end.png` });
if (endX < -0.6) fail(`the box did not push her out at the end: x=${endX}`);
// The box moves 1 m/s; she may go a little faster settling, never a jump.
if (ws.d > 2.5) fail(`slide: a jump of ${ws.step.toFixed(3)} m (${ws.d.toFixed(2)} m/s) at ${Math.round(ws.t)} ms`);
// Half a second in, the box (x≈-3.5, right edge -3.0) does not touch her yet: she must still be where she was.
const early = slide.find((s) => s.t > 400);
if (Math.abs(early.x + 1.5) > 0.02) fail(`slide: pushed before the box got to her: x=${early.x} at ${Math.round(early.t)} ms`);

// 2) The plank (3 m along x at z=3) turns 90° about its middle; the Матия stands on its sweep at (1, 3.6).
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(1, 3.6));
await sleep(800);
const turn = await track('o_plank', 2600);
const wt = biggestStep(turn);
log('turn: start', turn[0].x.toFixed(3), turn[0].z.toFixed(3), 'end', turn.at(-1).x.toFixed(3), turn.at(-1).z.toFixed(3), 'fastest', wt.d.toFixed(2), 'm/s at', Math.round(wt.t), 'ms');
await page.screenshot({ path: `${OUT}/02-turn-end.png` });
// Half a turn: one half or the other sweeps through her.
const moved = Math.hypot(turn.at(-1).x - turn[0].x, turn.at(-1).z - turn[0].z);
if (moved < 0.15) fail(`turn: the plank did not push her (${moved.toFixed(3)} m)`);
// The plank's end at 1.5 m from the middle goes about 2.4 m/s.
if (wt.d > 4.5) fail(`turn: a jump of ${wt.step.toFixed(3)} m (${wt.d.toFixed(2)} m/s) at ${Math.round(wt.t)} ms`);

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

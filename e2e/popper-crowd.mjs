// «Хлопушка» in the real game, the gating and the crowd:
//   1. a player without the emote: key 5 does nothing;
//   2. the emote given in the database (as the second gift does), page reloaded: key 5 plays it;
//   3. 24 players' shots in one spot within 2 s (24 nicks, so 24 palettes): what is alive, draw calls,
//      the fx's own time per frame and the frame times, against the room before;
//   4. a short film of four nicks firing side by side (their colours), GIF from it.
//   PORT=8177 DATA_DIR=<dir> npm run server ; DEV_API=http://localhost:8177 npx vite --port 5277 --strictPort --host 127.0.0.1
//   DATA_DIR=<dir> HEADED=1 node e2e/popper-crowd.mjs ; python e2e/frames2gif.py e2e/out/popper-crowd 0.6
import { mkdirSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5277/';
const OUT = process.env.OUT ?? 'e2e/out/popper-crowd';
const DATA_DIR = process.env.DATA_DIR;
if (!DATA_DIR) throw new Error('DATA_DIR: the test server\'s data folder (the emote is given in its database)');
rmSync(`${OUT}/frames`, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};

const dbFile = readdirSync(DATA_DIR).find((f) => /\.(db|sqlite3?)$/.test(f));
if (!dbFile) throw new Error(`no database in ${DATA_DIR}`);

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
await page.setViewport({ width: 720, height: 720 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => {
  errors.push(e.message);
  log('PAGEERROR', e.message);
});
page.on('console', (m) => m.type() === 'error' && log('console', m.text()));

// The game clock can be slowed for filming (frames carry game time); 1 = normal.
await page.evaluateOnNewDocument(() => {
  const realNow = performance.now.bind(performance);
  const realRaf = window.requestAnimationFrame.bind(window);
  let base = realNow();
  let virt = base;
  window.__warp = 1;
  const now = () => {
    const r = realNow();
    virt += (r - base) * window.__warp;
    base = r;
    return virt;
  };
  performance.now = now;
  window.__vt = now;
  window.requestAnimationFrame = (cb) => realRaf(() => cb(now()));
});

const waitScreen = (name, timeout = 60000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const emoteNow = () => page.evaluate(() => window.__antiVoid.game.avatar.animator.clock.emote ?? null);
const pressKey = async (key) => {
  await page.mouse.click(360, 600);
  await page.keyboard.press(key);
  await sleep(300);
  return emoteNow();
};
const press5 = () => pressKey('Digit5');

async function enterRoom(handle, make) {
  if (make) await page.evaluate((h) => window.__antiVoid.createSubspace('Хлопушки', h, null), handle);
  else await page.evaluate((h) => window.__antiVoid.enterSubspace?.(h) ?? window.__antiVoid.enter?.(h), handle);
  await waitScreen('game', 120000);
  await sleep(3000);
  await page.addStyleTag({ content: '.hud, .chat, .toast, .hud-top, .hud-bottom, [class*="hud"], [class*="chat"] { display: none !important; }' });
}

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await waitScreen('auth', 240000);
  const sfx = Math.random().toString(36).slice(2, 6);
  const nick = `pop_${sfx}`;
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), nick);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await waitScreen('home');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Хлоп' }, { kind: 'home' });
  });
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
  await sleep(1500);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Нет')?.click());
  await sleep(800);

  // 1. Not earned: key 5 is nothing.
  await enterRoom(`room_${sfx}`, true);
  report.withoutEmote = await press5();
  log('key 5 without the emote:', report.withoutEmote);

  // 2. Given (what the second gift does on the server), page reloaded: key 5 plays it.
  const db = new DatabaseSync(`${DATA_DIR}/${dbFile}`);
  db.prepare("INSERT OR IGNORE INTO earned_emotes(user_id, emote, source, got_ms) SELECT id, 'popper', 'e2e', 0 FROM users WHERE username = ?").run(nick);
  db.close();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => ['home', 'game'].includes(window.__antiVoid?.screen.get().name), { timeout: 240000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'game') {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Нет')?.click());
    await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
    const made = await page.evaluate((h) => window.__antiVoid.createSubspace('Хлопушки 2', h, null), `room2_${sfx}`);
    log('second room', made);
    await waitScreen('game', 120000);
    await sleep(3000);
    await page.addStyleTag({ content: '.hud, .chat, .toast, .hud-top, .hud-bottom, [class*="hud"], [class*="chat"] { display: none !important; }' });
  }
  report.earnedOnClient = await page.evaluate(async () => (await import('/src/app/earnedEmotes.ts')).earnedEmotes.get());
  report.withEmote = await press5();
  log('key 5 with the emote:', report.withEmote, 'earned on the client:', report.earnedOnClient);
  await sleep(1400);
  await page.screenshot({ path: `${OUT}/emote-1s.png` });
  report.diag = await page.evaluate(() => {
    const scene = window.__antiVoid.game.engine.scene;
    const g = scene.getObjectByName('popper-fx');
    const prop = window.__antiVoid.game.avatar.popper;
    const fx = prop?.fx;
    return {
      inScene: !!g,
      sameAsProp: fx ? fx.group === g : null,
      counts: fx?.counts,
      meshes: g?.children.filter((c) => c.isInstancedMesh).map((m) => [m.count, m.visible, m.material.visible]),
      ribbons: g?.getObjectByName('popper-ribbons')?.geometry.drawRange,
      first: fx?.papers[0] ? fx.papers[0].pos.toArray().map((v) => +v.toFixed(2)) : null,
      feet: window.__antiVoid.game.avatar.root.position.toArray(),
      groupParent: g?.parent?.type,
    };
  });
  log('diag', JSON.stringify(report.diag));
  if (!report.withEmote) {
    await sleep(5000);
    report.key1 = await pressKey('Digit1');
    log('key 1 (a check that keys reach the game):', report.key1);
  }
  await sleep(5000);

  // The camera a little closer.
  await page.mouse.move(360, 360);
  for (let i = 0; i < 2; i++) {
    await page.mouse.wheel({ deltaY: -200 });
    await sleep(150);
  }
  await sleep(1200);

  // 3. The crowd. The fx's own time is measured round its update, the frames by rAF.
  const measure = (ms) =>
    page.evaluate(async (ms) => {
      const fx = window.__fx;
      let fxMs = 0;
      let fxMax = 0;
      if (fx && !fx.__timed) {
        const up = fx.update.bind(fx);
        fx.update = (dt, yaw) => {
          const t = performance.now();
          up(dt, yaw);
          const d = performance.now() - t;
          window.__fxMs = (window.__fxMs ?? 0) + d;
          window.__fxMax = Math.max(window.__fxMax ?? 0, d);
        };
        fx.__timed = true;
      }
      window.__fxMs = 0;
      window.__fxMax = 0;
      const renderer = window.__antiVoid.game.engine.renderer;
      const frames = [];
      let calls = 0;
      let alive = { paper: 0, ribbons: 0, flashes: 0 };
      await new Promise((res) => {
        let last = performance.now();
        const start = last;
        const step = (t) => {
          frames.push(t - last);
          last = t;
          calls = Math.max(calls, renderer.info.render.calls);
          if (window.__fx) {
            const c = window.__fx.counts;
            alive = { paper: Math.max(alive.paper, c.paper), ribbons: Math.max(alive.ribbons, c.ribbons), flashes: Math.max(alive.flashes, c.flashes) };
          }
          if (t - start < ms) requestAnimationFrame(step);
          else res();
        };
        requestAnimationFrame(step);
      });
      fxMs = window.__fxMs;
      fxMax = window.__fxMax;
      frames.shift();
      frames.sort((a, b) => a - b);
      const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
      return { frames: frames.length, avgMs: +avg.toFixed(2), p95Ms: +frames[Math.floor(frames.length * 0.95)].toFixed(2), worstMs: +frames.at(-1).toFixed(2), maxDrawCalls: calls, fxMsPerFrame: +(fxMs / frames.length).toFixed(3), fxWorstMs: +fxMax.toFixed(2), alive };
    }, ms);

  // The shared fx of the room (made by the emote above).
  // (The game's own one: a dynamic import here is another copy of the module, with its own fx.)
  await page.evaluate(() => {
    window.__fx = window.__antiVoid.game.avatar.popper.fx;
  });
  await sleep(11000); // the first shot's paper gone
  report.before = await measure(3000);
  log('before', report.before);

  const NICKS = 24;
  await page.evaluate(async (n) => {
    const { popperPalette } = await import('/src/game/character/popper/popperArt.ts');
    const av = window.__antiVoid.game.avatar;
    const feet = av.root.position;
    const V = feet.constructor;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const at = new V(feet.x + Math.cos(a) * 1.2, feet.y + 1.1, feet.z + Math.sin(a) * 1.2);
      const dir = new V(Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3).normalize();
      window.__fx.shoot(at, dir, feet.y, 1, undefined, popperPalette(`player_${i}`));
      await new Promise((res) => setTimeout(res, 2000 / n));
    }
  }, NICKS);
  const shots = (async () => {
    for (let i = 0; i < 4; i++) {
      await page.screenshot({ path: `${OUT}/crowd-${i}.png` });
      await sleep(700);
    }
  })();
  report.crowd = await measure(6000);
  await shots;
  log('crowd of', NICKS, report.crowd);

  if (process.env.EXPERIMENT) {
    // Same shot, the fx driven from its own rAF loop instead of onBeforeRender.
    await sleep(10000);
    await page.evaluate(async () => {
      const fx = window.__fx;
      fx.step = () => {};
      let last = performance.now();
      const loop = (t) => {
        fx.update((t - last) / 1000, 0);
        last = t;
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      const { popperPalette } = await import('/src/game/character/popper/popperArt.ts');
      const feet = window.__antiVoid.game.avatar.root.position;
      const V = feet.constructor;
      fx.shoot(new V(feet.x + 1, feet.y + 1.1, feet.z), new V(0, 1, 0.1).normalize(), feet.y, 1, undefined, popperPalette('faygooich'));
    });
    await sleep(500);
    await page.screenshot({ path: `${OUT}/experiment-raf.png` });
    report.experiment = await page.evaluate(() => window.__fx.counts);
  }

  // 4. Four nicks side by side, filmed slowed down.
  await sleep(10000);
  await page.evaluate(() => (window.__warp = 0.12));
  const dir = `${OUT}/frames/four`;
  mkdirSync(dir, { recursive: true });
  const t0 = await page.evaluate(() => window.__vt());
  await page.evaluate(async () => {
    const { popperPalette } = await import('/src/game/character/popper/popperArt.ts');
    const av = window.__antiVoid.game.avatar;
    const feet = av.root.position;
    const V = feet.constructor;
    ['faygooich', 'claude', 'snocube', 'garret'].forEach((nick, i) => {
      const at = new V(feet.x - 1.8 + i * 1.2, feet.y + 1.1, feet.z);
      window.__fx.shoot(at, new V(0, 1, 0.15).normalize(), feet.y, 1, undefined, popperPalette(nick));
    });
  });
  const times = [];
  for (;;) {
    const vt = await page.evaluate(() => window.__vt());
    if (vt - t0 > 4000) break;
    await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
    times.push(Math.round(vt - t0));
  }
  await page.evaluate(() => (window.__warp = 1));
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed four', times.length, 'frames');
} catch (e) {
  await page.screenshot({ path: `${OUT}/fail.png` }).catch(() => {});
  throw e;
} finally {
  report.errors = errors;
  writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2));
  log('report', JSON.stringify(report));
  await browser.close();
}

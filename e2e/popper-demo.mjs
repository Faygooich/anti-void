// «Хлопушка» demo: a room, the Матия plays the popper emote, filmed frame by frame with the game's
// clock slowed down (the frames carry game time, so the GIF plays at real speed and smoothly).
//   PORT=8177 DATA_DIR=<tmp> npm run server
//   DEV_API=http://localhost:8177 npx vite --port 5277 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5277/ HEADED=1 node e2e/popper-demo.mjs ; python e2e/frames2gif.py e2e/out/popper 0.6
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5277/';
const OUT = process.env.OUT ?? 'e2e/out/popper';
rmSync(`${OUT}/frames/${process.env.NAME ?? "popper"}`, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
await page.setViewport({ width: Number(process.env.W ?? 720), height: Number(process.env.H ?? 720) });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => {
  errors.push(e.message);
  log('PAGEERROR', e.message);
});
page.on('console', (m) => m.type() === 'error' && log('console', m.text()));

// A clock the page runs on: game time goes at `__warp` of real time (1 = normal).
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

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await waitScreen('auth', 240000);
  const sfx = Math.random().toString(36).slice(2, 6);
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), `pop_${sfx}`);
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
  // «Показать туториал?» - no.
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Нет')?.click());
  await sleep(800);
  const made = await page.evaluate((h) => window.__antiVoid.createSubspace("Хлопушка", h, null), `room_${sfx}`);
  log('createSubspace', made, await page.evaluate(() => window.__antiVoid.screen.get().name));
  await waitScreen('game');
  await sleep(3000);
  // No interface over the picture.
  await page.addStyleTag({ content: '.hud, .chat, .toast, .hud-top, .hud-bottom, [class*="hud"], [class*="chat"] { display: none !important; }' });

  // The camera a little closer (the wheel), so the paper reads.
  await page.mouse.move(360, 360);
  for (let i = 0; i < Number(process.env.ZOOM ?? 3); i++) {
    await page.mouse.wheel({ deltaY: -200 });
    await sleep(150);
  }
  await sleep(1500);

  async function film(name, seconds, warp = 0.12) {
    const dir = `${OUT}/frames/${name}`;
    mkdirSync(dir, { recursive: true });
    await page.evaluate((w) => (window.__warp = w), warp);
    const t0 = await page.evaluate(() => window.__vt());
    await page.evaluate(() => window.__antiVoid.game.emote('popper'));
    const times = [];
    for (;;) {
      const vt = await page.evaluate(() => window.__vt());
      if (vt - t0 > seconds * 1000) break;
      if (process.env.DEBUG && times.length % 60 === 0)
        log(
          Math.round(vt - t0),
          await page.evaluate(() => {
            const av = window.__antiVoid.game.avatar;
            const h = av.handles();
            const fx = av.popper?.fx;
            const head = fx?.papers.find((p) => p.head);
            return { root: av.root.getWorldPosition(h.headTop.clone()).y.toFixed(3), headTop: h.headTop.y.toFixed(3), height: av.height.toFixed(3), piece: head ? head.pos.y.toFixed(3) : null, parent: fx?.group.parent?.type };
          }),
        );
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
      times.push(Math.round(vt - t0));
    }
    await page.evaluate(() => (window.__warp = 1));
    writeFileSync(`${dir}/times.json`, JSON.stringify(times));
    log('filmed', name, times.length, 'frames');
  }

  await film(process.env.NAME ?? 'popper', Number(process.env.SECONDS ?? 9));
  if (process.env.HOLD) await sleep(Number(process.env.HOLD));
  await page.screenshot({ path: `${OUT}/after.png` });
} catch (e) {
  await page.screenshot({ path: `${OUT}/fail.png` }).catch(() => {});
  throw e;
} finally {
  log('errors:', errors.length);
  await browser.close();
}

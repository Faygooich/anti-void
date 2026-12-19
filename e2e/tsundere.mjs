// Цундере in the real game: the arms hang, now and then fold (rounded elbows), the stomping walk with
// the stiff arm swing, and her emotes «Хмф!», «Б-бака!», «Смущение» and the «Поправить чёлку» gag.
// Close-up films of the Матия (GIF=1, then python e2e/frames2gif.py e2e/out/tsundere).
// Uses the Pages edition (no account): node node_modules/vite/bin/vite.js --mode pages --port 5190 --host 127.0.0.1
//   BASE=http://127.0.0.1:5190/ GIF=1 node e2e/tsundere.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const OUT = process.env.OUT ?? 'e2e/out/tsundere';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => {
  console.log(ok ? 'ok' : 'FAIL', msg);
  if (!ok) process.exitCode = 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: false,
  protocol: 'webDriverBiDi',
  protocolTimeout: 400000,
  timeout: 400000,
  args: ['-remote-allow-system-access'],
});
log('browser up, pid', browser.process()?.pid);
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => !e.message.includes('downloadable font') && errors.push(e.message));
// (A worktree's node_modules is a junction outside Vite's allowed folders: its fonts fail to load.)
page.on('console', (m) => m.type() === 'error' && !m.text().includes('downloadable font') && errors.push(m.text()));
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`${BASE}?e2e=1`, { timeout: 300000 }).catch(() => page.goto(`${BASE}?e2e=1`, { timeout: 300000 }));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Цундере', profileId: 'tsundere' }, { kind: 'home' });
  await a.createSubspace('Цундере', `tsu${Math.random().toString(36).slice(2, 7)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
// (A private field in TypeScript, plain at run time.)
const profile = await page.evaluate(() => window.__antiVoid.game.avatar.character?.profileId ?? null);
log('in the room as', profile);

/** A close-up around the Матия (its feet and the top of the head projected to the screen). */
const box = () =>
  page.evaluate(() => {
    const g = window.__antiVoid.game;
    const cam = g.engine.camera;
    const root = g.avatar.root;
    const p = root.getWorldPosition(root.position.clone());
    const top = p.clone();
    top.y += g.avatar.height * 1.05;
    const s = (v) => {
      const q = v.clone().project(cam);
      return { x: (q.x * 0.5 + 0.5) * innerWidth, y: (-q.y * 0.5 + 0.5) * innerHeight };
    };
    const a = s(p);
    const b = s(top);
    const h = Math.max(120, a.y - b.y) * 1.25;
    const w = h * 1.1;
    return { x: Math.round(Math.max(0, a.x - w / 2)), y: Math.round(Math.max(0, b.y - h * 0.12)), width: Math.round(w), height: Math.round(h) };
  });

/** Screenshots of the close-up in a loop while fn runs (the box follows her). */
const film = async (name, fn, follow = false) => {
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  let clip = await box();
  const loop = (async () => {
    while (on) {
      if (follow) clip = await box();
      const t = Date.now();
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png`, clip });
      times.push(t);
    }
  })();
  await fn();
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
};
const emote = (id) => page.evaluate((x) => window.__antiVoid.game.emote(x), id);

// Standing: right after she comes in, the 15 s round folds her arms (0.5–4.5 s) and lets them drop.
await film('stand-fold', () => sleep(6500));
for (const [id, ms] of [['hmph', 2600], ['baka', 3300], ['flustered', 4200], ['fixBangs', 2900]]) {
  await film(id, async () => {
    await sleep(300);
    await emote(id);
    await sleep(ms);
  });
  const played = await page.evaluate(() => window.__antiVoid.game.avatar.emote ?? null);
  log(id, 'over, now', played);
}
// The stomping walk, a turn, and back.
await film(
  'walk',
  async () => {
    await page.keyboard.down('KeyD');
    await sleep(1600);
    await page.keyboard.up('KeyD');
    await page.keyboard.down('KeyA');
    await sleep(1600);
    await page.keyboard.up('KeyA');
    await sleep(900);
  },
  true,
);
check(profile === 'tsundere', `the Матия wears Цундере (${profile})`);
check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
await browser.close();

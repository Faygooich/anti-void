// «Перерисовка» follows the new Матия: her outline is traced from her real pictures (not the grey
// placeholders of pictures still loading) in her own pose, and keeps up with her while she walks.
// The second Матия has a star for a head and is put on for the first time (her pictures not loaded yet).
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5292
//   BASE=http://127.0.0.1:5292/ node e2e/matia-switch.mjs ; python e2e/frames2gif.py e2e/out/matia-switch
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5292/';
const OUT = 'e2e/out/redraw-pose';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 600 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
  log('home');

  // Two Матии with drawn parts: soft coloured shapes the size of each part.
  const ids = await page.evaluate(async () => {
    const a = window.__antiVoid;
    const shape = async (w, h, fill, round) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = fill;
      g.strokeStyle = '#6d6a66';
      g.lineWidth = 3;
      g.beginPath();
      if (round === 'star') {
        for (let i = 0; i < 10; i++) {
          const r = (i % 2 ? 0.22 : 0.5) * Math.min(w, h) - 3;
          const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
          g.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
        }
        g.closePath();
      } else if (round) g.ellipse(w / 2, h / 2, w / 2 - 3, h / 2 - 3, 0, 0, Math.PI * 2);
      else g.roundRect(3, 3, w - 6, h - 6, Math.min(w, h) / 2.4);
      g.fill();
      g.stroke();
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      return (await a.persistence.assets.importFile(blob, 'part.png', 'image')).id;
    };
    const make = async (name, fill, height, redraw, profileId) => {
      a.createMatia({ kind: 'home' });
      await new Promise((r) => setTimeout(r, 300));
      const c = structuredClone(a.screen.get().character);
      for (const id of ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']) {
        const s = c.parts[id].sprite;
        s.assetId = await shape(s.frameWidth, s.frameHeight, fill, id === 'head' && (name === 'Звезда' ? 'star' : true));
      }
      c.name = name;
      c.proportions.height *= height;
      if (redraw) c.redraw = redraw;
      if (profileId) c.profileId = profileId;
      await a.finishMatia(c, { kind: 'home' });
      return c.id;
    };
    const mint = await make('Мятная', '#cfe9dc', 1, null);
    const pink = await make('Звезда', '#f4d1a8', 1.25, { color: '#d06a8a', width: 1.8 }, 'fidget');
    await a.chooseMatia(mint);
    await a.createSubspace('Гардероб', `wardrobe${Math.random().toString(36).slice(2, 8)}`, null);
    return { mint, pink };
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  await page.evaluate(() => {
    const g = window.__antiVoid.game;
    g.player.teleportFree(0, 1.5);
    g.cameraCtl.zoom(-4);
  });
  await sleep(2500);
  log('in the room');

  const film = async (name, act, ms, after) => {
    const dir = `${OUT}/frames/${name}`;
    mkdirSync(dir, { recursive: true });
    const times = [];
    let on = true;
    const clip = { x: 250, y: 60, width: 400, height: 470 };
    const loop = (async () => {
      while (on) {
        const t = Date.now();
        await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png`, clip });
        times.push(t);
      }
    })();
    await sleep(300);
    await act();
    await sleep(ms);
    await after?.();
    on = false;
    await loop;
    writeFileSync(`${dir}/times.json`, JSON.stringify(times));
    log('filmed', name, times.length, 'frames');
  };

  await film('1-first-time-standing', () => page.evaluate((id) => window.__antiVoid.switchMatia(id), ids.pink), 2600);
  check(!(await page.evaluate(() => window.__antiVoid.game.avatar.redrawing)), 'the drawing is over');
  await sleep(1300);
  await film('2-back-walking', async () => { await page.keyboard.down('KeyD'); await page.evaluate((id) => window.__antiVoid.switchMatia(id), ids.mint); }, 2200, () => page.keyboard.up('KeyD'));
  await sleep(1300);
  await film('3-star-walking', async () => { await page.keyboard.down('KeyA'); await page.evaluate((id) => window.__antiVoid.switchMatia(id), ids.pink); }, 2200, () => page.keyboard.up('KeyA'));
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  failures++;
  log('FAILED', e);
} finally {
  await browser.close();
}
log(failures ? `${failures} failed` : 'all good');
process.exit(failures ? 1 : 0);

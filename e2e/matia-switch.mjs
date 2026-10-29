// «Перерисовка» in the real game: two Матии of the player's own (drawn parts, different heights),
// one put on in the middle of the game: the pen scribbles the old one out and sketches the new one's
// whole outline (the second one's pen is pink and thicker). Films both changes into GIFs.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5292
//   BASE=http://127.0.0.1:5292/ node e2e/matia-switch.mjs ; python e2e/frames2gif.py e2e/out/matia-switch
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5292/';
const OUT = 'e2e/out/matia-switch';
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
      if (round) g.ellipse(w / 2, h / 2, w / 2 - 3, h / 2 - 3, 0, 0, Math.PI * 2);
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
        s.assetId = await shape(s.frameWidth, s.frameHeight, fill, id === 'head');
      }
      c.name = name;
      c.proportions.height *= height;
      if (redraw) c.redraw = redraw;
      if (profileId) c.profileId = profileId;
      await a.finishMatia(c, { kind: 'home' });
      return c.id;
    };
    const mint = await make('Мятная', '#cfe9dc', 1, null);
    const pink = await make('Тыковка', '#f4d1a8', 1.25, { color: '#d06a8a', width: 1.8 }, 'fidget');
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

  const film = async (name, act, ms) => {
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
    on = false;
    await loop;
    writeFileSync(`${dir}/times.json`, JSON.stringify(times));
    log('filmed', name, times.length, 'frames');
  };

  await page.screenshot({ path: `${OUT}/0-before.png` });
  await film('1-to-tall-pink-pen', () => page.evaluate((id) => window.__antiVoid.switchMatia(id), ids.pink), 2400);
  const after = await page.evaluate(() => ({ name: window.__antiVoid.game.stores.players.get().find((p) => p.isSelf)?.name, active: window.__antiVoid.character.get()?.name }));
  check(after.name === 'Тыковка' && after.active === 'Тыковка', `she is «Тыковка» now (${JSON.stringify(after)})`);
  check(!(await page.evaluate(() => window.__antiVoid.game.avatar.redrawing)), 'the drawing is over');
  const temper = await page.evaluate(() => ({ animator: window.__antiVoid.game.avatar.animator.profile.id, game: window.__antiVoid.game.character.profileId }));
  check(temper.animator === 'fidget' && temper.game === 'fidget', `her temperament came with her (${JSON.stringify(temper)})`);
  await sleep(1200);
  await film('2-back-ink-pen', () => page.evaluate((id) => window.__antiVoid.switchMatia(id), ids.mint), 2400);
  await page.screenshot({ path: `${OUT}/3-after.png` });

  // The list under «Ваша Матия»: the chip, then M; a row puts her on.
  await sleep(1200);
  await page.click('.hud-your-matia');
  await page.waitForSelector('.matia-switch-row', { timeout: 5000 });
  await sleep(400);
  await page.screenshot({ path: `${OUT}/4-list.png` });
  const rows = await page.$$eval('.matia-switch-row', (r) => r.map((b) => [b.textContent, b.getAttribute('aria-pressed')]));
  check(rows.length === 2 && rows.some(([, cur]) => cur === 'true'), `two Матии listed, the current one marked (${JSON.stringify(rows)})`);
  await page.evaluate(() => [...document.querySelectorAll('.matia-switch-row')].find((b) => b.getAttribute('aria-pressed') !== 'true').click());
  await sleep(2600);
  check((await page.evaluate(() => window.__antiVoid.character.get()?.name)) === 'Тыковка', 'a row put «Тыковка» on');
  check(!(await page.$('.matia-switch-row')), 'the list closed');
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('KeyM');
  await sleep(500);
  check(!!(await page.$('.matia-switch-row')), 'M opens the list');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await sleep(2600);
  check((await page.evaluate(() => window.__antiVoid.character.get()?.name)) === 'Мятная', 'arrows and Enter put «Мятная» back on');
  await page.screenshot({ path: `${OUT}/5-chip.png`, clip: { x: 0, y: 0, width: 450, height: 120 } });

  // «Изменить...»: out to the editor of the Матия she is, «Контур при смене Матии» on its second
  // step (a colour, «Проиграть» on the preview), then saved: back in the same subspace.
  const handle = await page.evaluate(() => window.__antiVoid.screen.get().session.client.room.get().handle);
  await page.click('.hud-your-matia');
  await sleep(500);
  await page.evaluate(() => [...document.querySelectorAll('.matia-switch-pop .btn')].find((b) => b.textContent.startsWith('Изменить')).click());
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'editor', { timeout: 10000 });
  check(true, '«Изменить...» opens the editor');
  // Wide enough for the editor's two columns: the preview beside the settings.
  await page.setViewport({ width: 1400, height: 860 });
  const byText = (txt) => page.evaluate((txt) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(txt))?.click(), txt);
  await sleep(800);
  await byText('Дальше');
  await sleep(800);
  await page.evaluate(() => [...document.querySelectorAll('.h3')].find((h) => h.textContent === 'Контур при смене Матии')?.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await page.evaluate(() => document.querySelector('.swatch[aria-label="Цвет: #7482ee"]').click());
  await sleep(300);
  await page.screenshot({ path: `${OUT}/7-editor.png` });
  {
    const dir = `${OUT}/frames/3-editor-play`;
    mkdirSync(dir, { recursive: true });
    const times = [];
    let on = true;
    const stage = await page.evaluate(() => { const r = document.querySelector('.stage-canvas').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    const loop = (async () => { while (on) { const t = Date.now(); await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png`, clip: stage }); times.push(t); } })();
    await sleep(300);
    await byText('Проиграть');
    await sleep(2400);
    on = false;
    await loop;
    writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  }
  await page.setViewport({ width: 900, height: 600 });
  await byText('Сохранить Матию');
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  const back = await page.evaluate(() => ({ handle: window.__antiVoid.screen.get().session.client.room.get().handle, pen: window.__antiVoid.character.get()?.redraw }));
  check(back.handle === handle && back.pen?.color === '#7482ee', `saved and back in @${handle} with her new pen (${JSON.stringify(back)})`);

  // A phone: the chip is short (no «Ваша Матия:»), still opens the list.
  const phone = await browser.newPage();
  await phone.setViewport({ width: 740, height: 360 });
  await phone.goto(`${BASE}?e2e=1&touch`, { waitUntil: 'domcontentloaded' });
  await phone.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
  await phone.evaluate(async () => {
    await window.__antiVoid.refreshMatias();
    await window.__antiVoid.createSubspace('Телефон', `phone${Math.random().toString(36).slice(2, 8)}`, null);
  });
  await phone.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  await sleep(1500);
  await phone.screenshot({ path: `${OUT}/6-phone-closed.png` });
  await phone.click('.hud-your-matia');
  await sleep(600);
  await phone.screenshot({ path: `${OUT}/6-phone.png` });
  check(!!(await phone.$('.matia-switch-row')), 'on a phone the short chip opens the list');
  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
} catch (e) {
  failures++;
  log('FAIL', e);
} finally {
  await browser.close();
}
process.exitCode = failures ? 1 : 0;

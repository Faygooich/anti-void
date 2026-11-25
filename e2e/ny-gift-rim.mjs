// New Year 2027: no white rim round the gift in a subspace. A green picture lies on the floor (the
// author's grass); the gift is shot from several sides with its render order forced to the old 0
// (before: the rim shows where the floor picture draws after it) and as the game orders it now.
// Needs the event test server (see e2e/ny-room-gift.mjs):
//   BASE=http://127.0.0.1:5201/ API=http://localhost:8143/api node e2e/ny-gift-rim.mjs
// Crops in e2e/out/ny-gift-rim; also counts near-white pixels round the gift in each crop.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5201/';
const API = process.env.API ?? 'http://localhost:8143/api';
const OUT = 'e2e/out/ny-gift-rim';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const call = async (path, init = {}, token) => {
  const r = await fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 720 });
let failures = 0;
try {
  await page.goto(`${BASE}?e2e=1&t=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => ['auth', 'home'].includes(window.__antiVoid?.screen.get().name), { timeout: 120000 });
  const r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-1'), `rim${Date.now() % 100000}`);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  const token = await page.evaluate(() => window.__antiVoid.backend.get().token);
  await call('/event/ny2027/reset', { method: 'POST', body: '{}' }, token);
  for (const g of [1, 2, 3]) await call('/event/ny2027/home', { method: 'POST', body: JSON.stringify({ gift: g }) }, token);
  await page.evaluate(async (h) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Трава' }, { kind: 'home' });
    await a.createSubspace('Трава', h, null);
  }, `rim_${Date.now() % 100000}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game?.giftView, { timeout: 60000 });
  // the grass: a green picture lying over the whole floor
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#1f8a2c';
    g.fillRect(0, 0, 64, 64);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    const store = window.__antiVoid.persistence.assets;
    const id = (await store.importFile(new File([blob], 'grass.png', { type: 'image/png' }), 'grass.png', 'image')).id;
    const m = await import('/src/model/subspace.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const rug = m.createWallObject('трава', 'floor', 0, 0);
    rug.sprite = { ...rug.sprite, assetId: id, frameWidth: 64, frameHeight: 64, frameCount: 1 };
    rug.size = { w: 30, h: 30 };
    client.createObject(rug);
    // the event's snow off for this check (it lies on the grass's edge and falls through the crop)
    window.__antiVoid.game.ambience.setSeasonSnow(false, 0);
    window.__antiVoid.game.ambience.seasonSnow = false;
    window.__antiVoid.game.ambience.setSeasonSnow = () => undefined;
    await new Promise((res) => setTimeout(res, 3500));
  });
  const shoot = async (tag) => {
    let worst = 0;
    for (const yaw of [0.2, 0.9, 1.6, 2.4, 3.2, 4.0, 4.8, 5.6]) {
      await page.evaluate(async (yaw) => {
        window.__antiVoid.game.cameraCtl.yaw.target = yaw;
        await new Promise((res) => setTimeout(res, 1300));
      }, yaw);
      const box = await page.evaluate(() => {
        const game = window.__antiVoid.game;
        const v = game.giftView.mesh.position.clone();
        v.y += 0.35;
        v.project(game.engine.camera);
        const rc = game.engine.canvas.getBoundingClientRect();
        return { x: Math.round(rc.left + ((v.x + 1) / 2) * rc.width - 90), y: Math.round(rc.top + ((1 - v.y) / 2) * rc.height - 90) };
      });
      if (box.x < 0 || box.y < 0 || box.x > 920 || box.y > 540) continue;
      const path = `${OUT}/${tag}-yaw${yaw}.png`;
      await page.screenshot({ path, clip: { x: box.x, y: box.y, width: 180, height: 180 } });
      // near-white pixels in the crop: the rim (the counter's light outline isn't shown before a catch)
      const rim = await page.evaluate(async (p) => {
        const img = new Image();
        img.src = p;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        // the rim: a near-white pixel between the grass and the gift (grass and a gift colour both within 3 px)
        const W = c.width;
        const H = c.height;
        const at = (x, y) => (y * W + x) * 4;
        const white = (i) => d[i] > 215 && d[i + 1] > 215 && d[i + 2] > 215;
        const grass = (i) => d[i + 1] > 110 && d[i] < 90 && d[i + 2] < 90;
        // a gift's paper or ribbon: a real colour (the walls and the floor are greys)
        const giftish = (i) => !grass(i) && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 40;
        let n = 0;
        // only round the gift in the middle of the crop
        for (let y = Math.round(H * 0.25); y < Math.round(H * 0.8); y++)
          for (let x = Math.round(W * 0.2); x < Math.round(W * 0.8); x++) {
            if (!white(at(x, y))) continue;
            let g = false;
            let k = false;
            for (let dy = -3; dy <= 3; dy++)
              for (let dx = -3; dx <= 3; dx++) {
                const j = at(x + dx, y + dy);
                if (grass(j)) g = true;
                else if (giftish(j)) k = true;
              }
            if (g && k) n++;
          }
        return n;
      }, `data:image/png;base64,${(await page.screenshot({ clip: { x: box.x, y: box.y, width: 180, height: 180 }, encoding: 'base64' }))}`);
      worst = Math.max(worst, rim);
      log(`  ${tag} yaw ${yaw}: ${rim} rim px`);
    }
    return worst;
  };
  // before: the gift forced back to order 0
  await page.evaluate(() => {
    const m = window.__antiVoid.game.giftView.mesh;
    Object.defineProperty(m, 'renderOrder', { configurable: true, get: () => 0, set: () => undefined });
  });
  const before = await shoot('before');
  await page.evaluate(() => {
    const m = window.__antiVoid.game.giftView.mesh;
    delete m.renderOrder;
    m.renderOrder = 0;
  });
  await sleep(500);
  const after = await shoot('after');
  log(`worst rim px: before ${before}, after ${after}`);
  // the floor's own edge against the grass may touch a leg now and then: a few px, never a rim
  if (!(before > 100 && after < before / 5)) failures++;
} finally {
  await browser.close();
}
log(failures ? 'FAILED' : 'all green');
process.exit(failures ? 1 : 0);

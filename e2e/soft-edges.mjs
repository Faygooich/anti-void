// Smooth (not pixel-art) pictures keep clean edges: no light rim where a Матия or an object stands
// in front of something black. The test pictures are PNGs whose fully transparent pixels are white
// (as many editors save them), with an antialiased edge.
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/soft-edges.mjs          HEADED=1 to watch
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = process.env.OUT ?? 'e2e/out/soft-edges';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** An antialiased ellipse of `rgb`; outside it the pixels are transparent white. */
const blob = (w, h, rgb) =>
  png(w, h, (x, y) => {
    const dx = (x + 0.5 - w / 2) / (w / 2 - 3);
    const dy = (y + 0.5 - h / 2) / (h / 2 - 3);
    const d = (Math.sqrt(dx * dx + dy * dy) - 1) * (Math.min(w, h) / 2 - 3); // px from the edge
    const a = Math.max(0, Math.min(1, 0.5 - d / 1.5));
    return a > 0 ? [...rgb, Math.round(a * 255)] : [255, 255, 255, 0];
  }).toString('base64');
const pictures = {
  body: blob(256, 256, [236, 120, 60]),
  head: blob(256, 256, [90, 170, 240]),
  thing: blob(512, 512, [250, 250, 250]),
  black: png(64, 64, () => [8, 8, 8, 255]).toString('base64'),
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
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { timeout: 120000 }).catch(() => page.goto(`${BASE}?e2e=1`, { timeout: 120000 }));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async (pictures) => {
  const a = window.__antiVoid;
  const store = a.persistence.assets;
  const ids = {};
  for (const [name, b64] of Object.entries(pictures)) {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    ids[name] = (await store.importFile(new File([bytes], `${name}.png`, { type: 'image/png' }), `${name}.png`, 'image')).id;
  }
  window.__softIds = ids;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  const c = structuredClone(a.screen.get().character);
  for (const [part, pic] of [
    ['torso', 'body'],
    ['head', 'head'],
    ['leftArm', 'body'],
    ['rightArm', 'body'],
    ['leftLeg', 'head'],
    ['rightLeg', 'head'],
  ]) {
    const p = c.parts[part];
    p.sprite = { ...p.sprite, assetId: ids[pic], frameWidth: 256, frameHeight: 256, frameCount: 1, pixelArt: false };
  }
  await a.finishMatia({ ...c, name: 'Края' }, { kind: 'home' });
  await a.createSubspace('Края', `edges${Math.random().toString(36).slice(2, 8)}`, null);
}, pictures);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

await page.evaluate(async () => {
  const ids = window.__softIds;
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  for (const o of [...client.state.subspace.objects]) client.deleteObject?.(o.id);
  const g = window.__antiVoid.game;
  g.player.x = 0;
  g.player.z = 0;
  // The camera looks from +x +z: the black board stands behind the Матия and the white ball.
  const board = m.createSpatialObject('чёрное', -1.6, -1.6);
  board.sprite = { ...board.sprite, assetId: ids.black, frameWidth: 64, frameHeight: 64, frameCount: 1 };
  board.size = { w: 6, h: 4 };
  board.collision = { ...board.collision, enabled: false };
  const ball = m.createSpatialObject('шар', 0.9, -0.7);
  ball.sprite = { ...ball.sprite, assetId: ids.thing, frameWidth: 512, frameHeight: 512, frameCount: 1 };
  ball.size = { w: 1.2, h: 1.2 };
  ball.collision = { ...ball.collision, enabled: false };
  const poster = m.createWallObject('чёрный постер', 'north', 0, 1.8);
  poster.sprite = { ...poster.sprite, assetId: ids.black, frameWidth: 64, frameHeight: 64, frameCount: 1 };
  poster.size = { w: 3, h: 2 };
  client.createObject(board);
  client.createObject(ball);
  client.createObject(poster);
  g.cameraCtl.distance.target = 11;
  g.cameraCtl.pitch.target = 0.12;
  await new Promise((r) => setTimeout(r, 5000));
});

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
/** The middle of the screen, enlarged 6× so single pixels of the edges can be seen. */
const zoom = async (name, x = 590, y = 340, w = 110, h = 80, k = 6) => {
  const b64 = await page.screenshot({ encoding: 'base64' });
  const url = await page.evaluate(
    async (b64, x, y, w, h, k) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = w * k;
      c.height = h * k;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(img, x, y, w, h, 0, 0, w * k, h * k);
      return c.toDataURL('image/png');
    },
    b64, x, y, w, h, k,
  );
  writeFileSync(`${OUT}/${name}-zoom.png`, Buffer.from(url.split(',')[1], 'base64'));
  log('zoom', name);
};
await shot('1-near');
await zoom('1-near');
await page.evaluate(async () => {
  window.__antiVoid.game.cameraCtl.distance.target = 26;
  await new Promise((r) => setTimeout(r, 2500));
});
await shot('2-far');
await zoom('2-far');

log('errors', errors.length ? errors : 'none');
await browser.close();

// Room files come over HTTP, not over the room's link: a big file on the link held every PONG
// behind it, and on a slow line the 20 s watchdog dropped the link again and again (reconnect loop).
//  - a visitor entering a room gets its picture and music from /api/assets/<id>;
//  - its link asks the room for nothing (no ASSET_REQUEST), and the picture is drawn.
// Needs the local server and the dev server pointed at it:
//   PORT=8093 DATA_DIR=<empty dir> npm run server
//   DEV_API=http://127.0.0.1:8093 npx vite --port 5199 --host 127.0.0.1
//   BASE=http://127.0.0.1:5199/ node e2e/http-assets.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5199/';
const OUT = process.env.OUT ?? 'e2e/out/http-assets';
mkdirSync(OUT, { recursive: true });
const url = () => `${BASE}?e2e=1`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, what) => {
  if (!ok) failures++;
  log(ok ? '  ✓' : '  ✗', what);
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});

async function newPage(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => log(`[${name}] PAGEERROR`, e.message));
  page.on('console', (m) => m.type() === 'error' && log(`[${name}] console`, m.text()));
  return page;
}

const waitScreen = (page, name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const hasAsset = (page, id) => page.evaluate((i) => window.__antiVoid.persistence.assets.has(i), id);

async function signUp(page, username, matia) {
  await page.goto(url()).catch(() => page.goto(url()));
  await waitScreen(page, 'auth', 120000);
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
}

/** A big noisy picture (about 1-2 MB as PNG), so a fresh id the visitor can't have. */
const picture = (page) =>
  page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 720;
    const g = canvas.getContext('2d');
    const img = g.createImageData(720, 720);
    for (let i = 0; i < img.data.length; i += 4) {
      const y = Math.floor(i / 4 / 720);
      img.data[i] = 200 + Math.random() * 55;
      img.data[i + 1] = (y / 720) * 180 + Math.random() * 40;
      img.data[i + 2] = 40 + Math.random() * 40;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return (await window.__antiVoid.persistence.assets.importFile(blob, 'p.png', 'image')).id;
  });

/** A short tune as a WAV file in the AssetStore. */
const tune = (page) =>
  page.evaluate(async () => {
    const n = 8000;
    const buf = new ArrayBuffer(44 + n);
    const v = new DataView(buf);
    const str = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true);
    v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128 + Math.round(60 * Math.sin(i / 3 + Math.random())));
    const blob = new Blob([buf], { type: 'audio/wav' });
    return (await window.__antiVoid.persistence.assets.importFile(blob, 'tune.wav', 'audio')).id;
  });

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 6);
  const R = `files_${sfx}`;

  log('== the owner builds a room with a big picture and music, then leaves');
  const owner = await newPage('owner');
  await signUp(owner, `host_${sfx}`, 'Хозяйка');
  await owner.evaluate((h) => window.__antiVoid.createSubspace('Файлы', h, null), R);
  await waitScreen(owner, 'game');
  await sleep(1200);
  const pic = await picture(owner);
  const music = await tune(owner);
  await owner.evaluate(
    async (p, mus) => {
      const m = await import('/src/model/subspace.ts');
      const client = window.__antiVoid.screen.get().session.client;
      const o = m.createSpatialObject('Картина', 0, -1);
      o.sprite = { ...o.sprite, assetId: p, frameWidth: 720, frameHeight: 720 };
      o.scale = 2;
      client.createObject(o);
      client.configureMusic('one', 0.5, [{ id: 't1', name: 'tune', source: { kind: 'asset', assetId: mus } }]);
      await new Promise((r) => setTimeout(r, 3000));
    },
    pic,
    music,
  );
  await owner.evaluate(() => window.__antiVoid.leaveGame());
  await waitScreen(owner, 'worlds');
  const onServer = await owner.evaluate(async (ids) => Promise.all(ids.map(async (i) => (await fetch(`/api/assets/${i}`, { method: 'HEAD' })).ok)), [pic, music]);
  check(onServer.every(Boolean), 'the server holds both files');

  log('== a visitor enters: the files come over HTTP, the link asks for none');
  const visitor = await newPage('visitor');
  await signUp(visitor, `guest_${sfx}`, 'Гостья');
  check(!(await hasAsset(visitor, pic)), 'the visitor has no picture before');
  await visitor.evaluate(() => {
    window.__linkAsks = [];
    window.__httpAssets = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (d) {
      if (typeof d === 'string' && d.includes('"ASSET_REQUEST"')) window.__linkAsks.push(...JSON.parse(d).ids);
      return send.call(this, d);
    };
    const f = window.fetch;
    window.fetch = (input, init) => {
      const u = String(input instanceof Request ? input.url : input);
      if (u.includes('/api/assets/') && (init?.method ?? 'GET') === 'GET') window.__httpAssets.push(u.split('/').pop());
      return f(input, init);
    };
  });
  await visitor.evaluate((h) => window.__antiVoid.requestEnter(`@${h}`, null), R);
  await waitScreen(visitor, 'game');
  await visitor.waitForFunction((ids) => Promise.all(ids.map((i) => window.__antiVoid.persistence.assets.has(i))).then((r) => r.every(Boolean)), { timeout: 30000, polling: 300 }, [pic, music]).catch(() => undefined);
  check((await hasAsset(visitor, pic)) && (await hasAsset(visitor, music)), 'the visitor got the picture and the music');
  const asks = await visitor.evaluate(() => window.__linkAsks);
  const http = await visitor.evaluate(() => window.__httpAssets);
  check(!asks.includes(pic) && !asks.includes(music), `the link asked the room for none of them (asked: ${asks.length})`);
  check(http.includes(pic) && http.includes(music), 'both came from /api/assets over HTTP');
  await sleep(1500);
  await visitor.screenshot({ path: `${OUT}/visitor.png` });
  log('shot', `${OUT}/visitor.png`);
  const pending = await visitor.evaluate(() => window.__antiVoid.screen.get().session.client.pending?.size ?? 0);
  check(pending === 0, 'nothing is left waiting');
}

try {
  await scenario();
} catch (err) {
  failures++;
  log('ERROR', err);
} finally {
  await browser.close().catch(() => undefined);
}
log(failures ? `FAILED: ${failures}` : 'ALL OK');
process.exit(failures ? 1 : 0);

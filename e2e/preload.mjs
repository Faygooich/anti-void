// Background preloading and the loading bar of entering from a menu:
//  - in a room, the pictures of the subspace its Blinkie leads to land in the AssetStore before
//    anyone goes through (its music doesn't), and the profiles of the players in the room are
//    fetched ahead (open at once);
//  - entering from «Сабспейсы» and from an @id's card shows the tutorial's bar, «Загрузка @id».
// Needs the local server and the dev server pointed at it:
//   PORT=8093 DATA_DIR=<empty dir> npm run server
//   DEV_API=http://127.0.0.1:8093 npx vite --port 5199 --host 127.0.0.1
//   BASE=http://127.0.0.1:5199/ node e2e/preload.mjs          HEADED=1 to watch
// GIF=1 also films the bar; then: python e2e/frames2gif.py e2e/out/preload
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5199/';
const OUT = process.env.OUT ?? 'e2e/out/preload';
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
const roomHandle = (page) => page.evaluate(() => window.__antiVoid.screen.get().session?.client.room.get().handle ?? null);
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

/** A picture made in the page (a colour of its own, so a fresh id) put into the AssetStore. */
const picture = (page, color) =>
  page.evaluate(async (c) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const g = canvas.getContext('2d');
    g.fillStyle = c;
    g.fillRect(0, 0, 48, 48);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return (await window.__antiVoid.persistence.assets.importFile(blob, 'p.png', 'image')).id;
  }, color);

/** A short beep as a WAV file in the AssetStore. */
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

/**
 * GIF=1: films the screen while `fn` runs into OUT/frames/<name>/ (e2e/frames2gif.py makes the GIF);
 * otherwise a few stills. Returns what `fn` returned.
 */
async function film(page, name, fn, maxMs = 6000) {
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  let done = false;
  const run = fn().finally(() => (done = true));
  const t0 = Date.now();
  const times = [];
  const every = process.env.GIF === '1' ? 0 : 400;
  for (let i = 0; Date.now() - t0 < maxMs && (!done || i < 3); i++) {
    await page.screenshot({ path: `${dir}/${String(i).padStart(3, '0')}.png`, clip: { x: 340, y: 250, width: 600, height: 300 } });
    times.push(Date.now() - t0);
    if (every) await sleep(every);
  }
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  return run;
}

/** Watches the bar while entering: whether it showed, its caption, and that it went away. */
const watchBar = (page) =>
  page.evaluate(() => {
    window.__bar = { seen: false, caption: null, paper: false };
    const t = setInterval(() => {
      const c = document.querySelector('.load-caption');
      if (c) Object.assign(window.__bar, { seen: true, caption: c.textContent });
      if (document.querySelector('.enter-paper')) window.__bar.paper = true;
    }, 20);
    setTimeout(() => clearInterval(t), 20000);
  });

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 6);
  const A = `alpha_${sfx}`;
  const B = `beta_${sfx}`;
  const ownerName = `host_${sfx}`;

  log('== the owner builds B (a picture and music) and A (a Blinkie to B)');
  const owner = await newPage('owner');
  await signUp(owner, ownerName, 'Хозяйка');
  await owner.evaluate((h) => window.__antiVoid.createSubspace('Бета', h, null), B);
  await waitScreen(owner, 'game');
  await sleep(1200);
  const picB = await picture(owner, '#c0392b');
  const music = await tune(owner);
  await owner.evaluate(
    async (pic, mus) => {
      const m = await import('/src/model/subspace.ts');
      const client = window.__antiVoid.screen.get().session.client;
      const o = m.createSpatialObject('Картина', 1, 1);
      o.sprite = { ...o.sprite, assetId: pic, frameWidth: 48, frameHeight: 48 };
      client.createObject(o);
      client.configureMusic('one', 0.5, [{ id: 't1', name: 'tune', source: { kind: 'asset', assetId: mus } }]);
      await new Promise((r) => setTimeout(r, 1500));
    },
    picB,
    music,
  );
  await owner.evaluate(() => window.__antiVoid.leaveGame());
  await waitScreen(owner, 'worlds');
  await owner.evaluate((h) => window.__antiVoid.createSubspace('Альфа', h, null), A);
  await waitScreen(owner, 'game');
  await sleep(1200);
  await owner.evaluate(async (b) => {
    const m = await import('/src/model/subspace.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const o = m.createBlinkieObject('Блинк', 2, 0);
    o.rules[0].actions = [{ type: 'goToSubspace', handle: b, customArrival: false, x: 0, z: 0 }];
    client.createObject(o);
    await new Promise((r) => setTimeout(r, 1500));
  }, B);
  const exits = await owner.evaluate(async () => {
    const m = await import('/src/model/subspace.ts');
    const c = window.__antiVoid.screen.get().session.client;
    return m.subspaceExitHandles(c.state.subspace, c.room.get().handle);
  });
  check(exits.length === 1 && exits[0] === B, `A leads to @${B} (${JSON.stringify(exits)})`);

  log('== a visitor (empty cache) enters A from «Сабспейсы»: the loading bar');
  const visitor = await newPage('visitor');
  await signUp(visitor, `guest_${sfx}`, 'Гостья');
  check(!(await hasAsset(visitor, picB)), "the visitor's cache doesn't have B's picture yet");
  await visitor.evaluate(() => window.__antiVoid.openWorlds());
  await waitScreen(visitor, 'worlds');
  await watchBar(visitor);
  await film(visitor, 'menu', async () => {
    // What «Играть» on a row does (WorldsScreen's play), for a room by its id and @id.
    await visitor.evaluate((h) => window.__antiVoid.requestEnter(`@${h}`, null, `@${h}`), A);
    await waitScreen(visitor, 'game');
    await visitor.waitForFunction(() => !window.__antiVoid.entering.get(), { timeout: 20000 });
  });
  let bar = await visitor.evaluate(() => window.__bar);
  check(bar.seen && bar.paper, `the bar and its paper showed (${JSON.stringify(bar)})`);
  check(bar.caption === `Загрузка @${A}`, `caption «Загрузка @${A}» ("${bar.caption}")`);
  check((await roomHandle(visitor)) === A, 'the visitor is in A');
  check(!(await visitor.evaluate(() => !!document.querySelector('.load, .enter-paper'))), 'the bar and the paper are gone');

  log('== in A: B is fetched ahead, without its music; the owner\'s profile too');
  await visitor.waitForFunction((id) => window.__antiVoid.persistence.assets.has(id), { timeout: 20000, polling: 300 }, picB).catch(() => null);
  check(await hasAsset(visitor, picB), "B's picture is in the visitor's cache before going through the Blinkie");
  check(!(await hasAsset(visitor, music)), "B's music is not fetched ahead");
  await visitor.waitForFunction((n) => !!window.__antiVoid.cachedProfile(n), { timeout: 20000, polling: 300 }, ownerName).catch(() => null);
  check(await visitor.evaluate((n) => !!window.__antiVoid.cachedProfile(n), ownerName), `@${ownerName}'s profile (in the room) is fetched ahead`);
  const opened = await visitor.evaluate(async (n) => {
    const t0 = performance.now();
    window.__antiVoid.openProfile(n);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { ms: performance.now() - t0, shown: document.body.innerText.includes(`@${n}`) };
  }, ownerName);
  check(opened.shown, `the profile shows at once (${opened.ms.toFixed(0)} ms, no wait for the server)`);
  await visitor.screenshot({ path: `${OUT}/profile-at-once.png` });
  await visitor.evaluate(() => window.__antiVoid.closeProfile());

  log('== the preload endpoint: pictures without music, missing rooms skipped');
  const shut = await visitor.evaluate(async (h) => {
    const b = window.__antiVoid.backend.get();
    return b.preloadTargets([h, 'no_such_room_zz']);
  }, B);
  check(shut.length === 1 && shut[0].handle === B && !shut[0].assets.includes(music), `the server lists B's pictures, not its music, and skips a missing room (${JSON.stringify(shut).slice(0, 160)})`);

  log('== from inside A: an @id card («Зайти») into B, with the bar');
  await watchBar(visitor);
  await visitor.evaluate((h) => window.__antiVoid.openAt(`@${h}`), B);
  await visitor.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Зайти'), { timeout: 10000 });
  await visitor.screenshot({ path: `${OUT}/peek-card.png` });
  await film(visitor, 'peek', async () => {
    await visitor.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Зайти').click());
    await visitor.waitForFunction((h) => window.__antiVoid.screen.get().session?.client.room.get().handle === h, { timeout: 30000 }, B);
    await visitor.waitForFunction(() => !window.__antiVoid.entering.get(), { timeout: 20000 });
  });
  bar = await visitor.evaluate(() => window.__bar);
  check(bar.seen && bar.caption === `Загрузка @${B}`, `the bar showed with «Загрузка @${B}» (${JSON.stringify(bar)})`);
  await sleep(2500);
  check((await roomHandle(visitor)) === B && (await visitor.evaluate(() => window.__antiVoid.screen.get().name)) === 'game', 'still in B a while later (the old room\'s kick did not throw the game out)');
  await visitor.screenshot({ path: `${OUT}/in-b.png` });

  log('== other ways in (the Join screen, a typed @id) keep the plain spinner');
  await visitor.evaluate(() => window.__antiVoid.leaveGame());
  await waitScreen(visitor, 'worlds');
  await visitor.evaluate((h) => window.__antiVoid.requestEnter(`@${h}`, null), A);
  await waitScreen(visitor, 'game');
  check(!(await visitor.evaluate(() => window.__antiVoid.entering.get())), 'entering without `bar` sets no loading bar');
}

try {
  await scenario();
} catch (err) {
  failures++;
  log('ERROR', err);
} finally {
  await browser.close();
}
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);

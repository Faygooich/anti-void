// New Year 2026-27: the spider-legged gift's test stand (tools/gift-lab). A screenshot of its parts
// beside a plate with snow and the three colourways, then the states filmed frame by frame into
// e2e/out/ny-gift/frames/<name>/ (python e2e/frames2gif.py e2e/out/ny-gift makes the GIFs).
// With SWAP=1 it also checks that a PNG in src/content/season/gift/ replaces its part.
//   npx vite --mode pages --port 5197 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ HEADED=1 node e2e/ny-gift.mjs
import { existsSync, mkdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-gift';
rmSync(`${OUT}/frames`, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fail = (m) => {
  console.error('FAIL', m);
  process.exitCode = 1;
};

/** A plain PNG of one colour (the stand-in for an author's drawing). */
function solidPng(w, h, [r, g, b, a]) {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const row = Buffer.alloc(1 + w * 4);
  for (let x = 0; x < w; x++) row.set([r, g, b, a], 1 + x * 4);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.setViewport({ width: 1100, height: 1000 });

try {
  await page.goto(`${BASE}tools/gift-lab/index.html?manual&scale=1.5`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  for (let i = 0; i < 60 && !(await page.evaluate(() => !!window.__gift)); i++) await sleep(500);
  await sleep(1500);
  await page.screenshot({ path: `${OUT}/stand.png`, fullPage: true });
  log('stand.png');
  // the gift beside the snow at their real sizes, photographed 3x so the pencil can be compared
  await page.setViewport({ width: 1100, height: 1000, deviceScaleFactor: 3 });
  await page.goto(`${BASE}tools/gift-lab/index.html?manual&scale=1`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  for (let i = 0; i < 60 && !(await page.evaluate(() => !!window.__gift)); i++) await sleep(500);
  await sleep(1500);
  const row = await page.$('.row');
  await row.screenshot({ path: `${OUT}/beside-snow.png` });
  log('beside-snow.png');
  await page.setViewport({ width: 1100, height: 1000, deviceScaleFactor: 1 });
  await page.goto(`${BASE}tools/gift-lab/index.html?manual&scale=1.5`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  for (let i = 0; i < 60 && !(await page.evaluate(() => !!window.__gift)); i++) await sleep(500);
  await sleep(1000);

  // Films: each a scenario of steps at 30 fps.
  const films = {
    walk: [['move', 70], ['frames', 75], ['move', 0], ['frames', 25]],
    run: [['move', -170], ['frames', 50], ['move', 170], ['frames', 50], ['move', 0], ['frames', 25]],
    idle: [['frames', 180], ['move', 70], ['frames', 60]],
    spawn: [['play', 'spawn'], ['frames', 75]],
    notice: [['play', 'notice'], ['frames', 24], ['move', -170], ['frames', 30], ['move', 0], ['frames', 20]],
    tired: [['tired', true], ['frames', 80], ['tired', false]],
    // the home screen: clicked, it jumps into the button and dives in
    click: [['play', 'jump', { to: { x: 110, y: 0 } }], ['frames', 36], ['play', 'dive'], ['frames', 30]],
    open: [['play', 'open'], ['frames', 90]],
    finale: [['play', 'finale'], ['frames', 110]],
  };


  for (const [name, steps] of Object.entries(films)) {
    await page.evaluate(() => {
      window.__gift.move(0);
      window.__gift.tired(false);
      window.__gift.reset();
      for (let i = 0; i < 30; i++) window.__gift.step(1 / 30);
    });
    const dir = `${OUT}/frames/${name}`;
    mkdirSync(dir, { recursive: true });
    const times = [];
    let n = 0;
    const cv = (await page.$$('canvas')).pop();
    for (const [kind, a, b] of steps) {
      if (kind === 'move') await page.evaluate((v) => window.__gift.move(v), a);
      else if (kind === 'tired') await page.evaluate((v) => window.__gift.tired(v), a);
      else if (kind === 'play') await page.evaluate((s, o) => window.__gift.play(s, o ?? {}), a, b);
      else if (kind === 'frames') {
        for (let i = 0; i < a; i++) {
          await page.evaluate(() => {
            window.__gift.step(1 / 60);
            window.__gift.step(1 / 60);
          });
          await cv.screenshot({ path: `${dir}/${String(n).padStart(4, '0')}.png` });
          times.push(Math.round((n * 1000) / 30));
          n++;
        }
      }
    }
    writeFileSync(`${dir}/times.json`, JSON.stringify(times));
    log(name, n, 'frames');
  }
  // A drawing dropped into src/content/season/gift/ replaces its part, and taking it away brings
  // the pencil back. Parts tried: the body and a shin (any part goes the same way).
  if (process.env.SWAP === '1') {
    const probe = async () =>
      page.evaluate(() =>
        Object.fromEntries(
          [...document.querySelectorAll('.part')].filter((p) => p.querySelector('img')).map((p) => [p.textContent.replace(' (рисунок)', '').trim(), { own: p.textContent.includes('(рисунок)'), svg: p.querySelector('img').src.startsWith('data:image/svg') }]),
        ),
      );
    const open = async () => {
      await page.goto(`${BASE}tools/gift-lab/index.html?manual&scale=1.5&t=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      for (let i = 0; i < 60 && !(await page.evaluate(() => !!window.__gift)); i++) await sleep(500);
      await sleep(1000);
    };
    const files = ['src/content/season/gift/body.png', 'src/content/season/gift/leg-front-lower.png'];
    for (const f of files) if (existsSync(f)) throw new Error(`${f} exists: an author's drawing, not touching it`);
    mkdirSync('src/content/season/gift', { recursive: true });
    try {
      writeFileSync(files[0], solidPng(520, 400, [230, 30, 200, 255]));
      writeFileSync(files[1], solidPng(70, 400, [30, 200, 230, 255]));
      await sleep(2500);
      await open();
      const on = await probe();
      await page.screenshot({ path: `${OUT}/swap-on.png`, fullPage: true });
      for (const n of ['body', 'leg-front-lower']) if (!on[n]?.own || on[n]?.svg) fail(`${n}: the test PNG did not replace it`);
      if (!on.lid?.svg) fail('lid: should still be the pencil');
      log('swap on', JSON.stringify({ body: on.body, leg: on['leg-front-lower'], lid: on.lid }));
    } finally {
      for (const f of files) rmSync(f, { force: true });
      try {
        rmdirSync('src/content/season/gift'); // only if empty: the author's drawings stay
      } catch {
        /* not empty */
      }
    }
    await sleep(2500);
    await open();
    const off = await probe();
    for (const n of ['body', 'leg-front-lower']) if (off[n]?.own || !off[n]?.svg) fail(`${n}: the pencil did not come back`);
    log('swap off', JSON.stringify({ body: off.body, leg: off['leg-front-lower'] }));
  }
  if (errors.length) fail(`page errors: ${errors.slice(0, 5).join(' | ')}`);
} finally {
  await browser.close();
}

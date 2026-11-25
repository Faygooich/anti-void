// New Year 2026-27, the end (step 12): at 5.01 00:00 Moscow everything of the season comes off at
// once in an open tab, with no reload: the snow on the title and the plates, the falling snow, the
// frost, the garland, and the event's room snow (already gone on 3.01, rain back). Two tabs turn over
// together. Pages edition on a local Vite:
//   npx vite --mode pages --port 5190 --host 127.0.0.1
//   BASE=http://127.0.0.1:5190/ node e2e/ny-end.mjs
// Screenshots in e2e/out/ny-end.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const OUT = 'e2e/out/ny-end';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
};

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
const open = async () => {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}?seasonAt=2027-01-04T12:00`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await sleep(5000);
  return page;
};
/** The season's test clock panel (local build): its buttons jump to the event's edges. */
const clock = (page, label) =>
  page.evaluate(async (label) => {
    document.querySelector('.season-dev-pill')?.click();
    await new Promise((r) => setTimeout(r, 400));
    const b = [...document.querySelectorAll('.season-dev button')].find((x) => x.textContent.trim() === label);
    if (!b) throw new Error(`no clock button ${label}: ${[...document.querySelectorAll('.season-dev, .season-dev button')].map((x) => x.textContent.trim().slice(0, 40)).join(' | ')} screen ${location.href}`);
    b.click();
    await new Promise((r) => setTimeout(r, 1500));
  }, label);
const decor = (page) =>
  page.evaluate(() => ({
    garland: document.querySelectorAll('.ny-garland').length,
    snowfall: document.querySelectorAll('.season-snow').length,
    frost: document.querySelectorAll('.season-frost').length,
    titleSnow: document.querySelectorAll('.title-snow').length,
    caps: document.querySelectorAll('[data-cap]').length,
    pile: document.querySelectorAll('.ny-pile-gifts').length,
  }));
const any = (d) => d.garland + d.snowfall + d.frost + d.titleSnow + d.caps + d.pile;

try {
  const a = await open();
  const b = await open();
  for (const p of [a, b]) await clock(p, '4.01 23:59:50');
  const before = await decor(a);
  log('  4.01 23:59:50:', JSON.stringify(before));
  check(before.garland === 1 && before.snowfall === 1 && before.titleSnow === 1 && before.caps > 0, '4.01 23:59:50: the season is still on (garland, snow, title snow, caps)');
  check(before.pile === 0, '4.01: no gift pile (it went on 31.12)');
  await a.screenshot({ path: `${OUT}/1-before.png` });
  // the clock runs on: midnight comes by itself in both tabs
  await sleep(13000);
  for (const [name, p] of [['tab 1', a], ['tab 2', b]]) {
    const after = await decor(p);
    log(`  ${name} 5.01 00:00:03:`, JSON.stringify(after));
    check(any(after) === 0, `${name}: 5.01 00:00, all of the season came off without a reload`);
  }
  await a.screenshot({ path: `${OUT}/2-after.png` });
  // and back again (the clock jumped back, a second midnight): no leftovers, no doubling
  await clock(a, '4.01 23:59:50');
  const again = await decor(a);
  check(again.garland === 1 && again.snowfall === 1, 'back to 4.01: the season is on again, once');
  await sleep(13000);
  check(any(await decor(a)) === 0, 'and off again at the second midnight');
  check(!errors.length, `no page errors ${errors.join(' | ')}`);
} finally {
  await browser.close();
}
log(failures ? `${failures} FAILED` : 'all green');
process.exit(failures ? 1 : 0);

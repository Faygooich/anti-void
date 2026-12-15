// The profile editor's presets: the «Цвета» and «Плашки» pickers close up, and the profile in every
// panel style and a few palettes. Runs on the profile sandbox (no server):
//   node node_modules/vite/bin/vite.js --config tools/profile-sandbox/vite.config.ts --host 127.0.0.1 --port 5231
//   node e2e/profile-presets.mjs [pass]          shots in e2e/out/presets/<pass>-*.png
// With WATCH=<dir> the browser stays open: creating <dir>/go-<name> runs one more pass named <name>
// (the launch is slow on this machine and vite updates the page), <dir>/quit ends it.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/presets';
mkdirSync(OUT, { recursive: true });
const WATCH = process.env.WATCH;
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
await page.setViewport({ width: 1280, height: 860 });
page.on('pageerror', (e) => log('  PAGE ERROR', e.message));
page.on('console', (m) => ['error', 'warn'].includes(m.type()) && log('  console', m.type(), m.text().slice(0, 300)));

/** Clicks the first visible element matching `sel` whose text is `text`. */
const clickText = async (sel, text) => {
  const ok = await page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim() === t && e.offsetParent);
      el?.click();
      return !!el;
    },
    sel,
    text,
  );
  if (!ok) log('  ✗ no', sel, text);
  await sleep(450);
  return ok;
};
const shotOf = async (sel, file, pad = 8) => {
  const box = await page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
  }, sel);
  if (!box) return log('  ✗ nothing to shoot:', sel);
  await page.screenshot({ path: `${OUT}/${file}.png`, clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height: box.height + pad * 2 } });
};

async function pass(name) {
  log('pass', name);
  await page.goto(`${BASE}?e2e=1`);
  try {
    await page.waitForSelector('.pf-card', { timeout: 60000 });
  } catch (e) {
    await page.screenshot({ path: `${OUT}/${name}-fail.png` });
    log('  screen:', await page.evaluate(() => window.__antiVoid?.screen.get().name ?? 'no app'));
    throw e;
  }
  await sleep(1500);
  await page.screenshot({ path: `${OUT}/${name}-00-profile.png` });
  await clickText('button', 'Редактировать');
  await sleep(600);

  await clickText('.pf-bar-tab', 'Цвета');
  await shotOf('.pf-pop-bar', `${name}-01-colors`);
  await page.screenshot({ path: `${OUT}/${name}-01-colors-page.png` });
  const palettes = await page.evaluate(() => [...document.querySelectorAll('.pf-palette, [data-palette]')].map((e) => e.textContent.trim()));
  log('  palettes:', palettes.join(', '));
  for (const [i, p] of palettes.slice(0, 12).entries()) {
    await clickText('.pf-palette, [data-palette]', p);
    await sleep(300);
    await page.screenshot({ path: `${OUT}/${name}-02-palette-${String(i).padStart(2, '0')}.png` });
  }
  // Back to the light one, so the panel styles are seen on the game's own paper.
  if (palettes[0]) await clickText('.pf-palette, [data-palette]', palettes[0]);

  await clickText('.pf-bar-tab', 'Плашки');
  await shotOf('.pf-pop-bar', `${name}-03-panels`);
  const styles = await page.evaluate(() => [...document.querySelectorAll('.pf-panel-style')].map((e) => e.textContent.trim()));
  log('  styles:', styles.join(', '));
  for (const [i, s] of styles.entries()) {
    await clickText('.pf-panel-style', s);
    await sleep(300);
    await shotOf('.pf-panel-styles', `${name}-04-tiles-${String(i).padStart(2, '0')}`);
    // The profile with the popover folded away.
    await clickText('.pf-bar-tab', 'Плашки');
    await page.screenshot({ path: `${OUT}/${name}-05-style-${String(i).padStart(2, '0')}.png` });
    await clickText('.pf-bar-tab', 'Плашки');
  }
  // Hover look of one tile.
  const tile = await page.$('.pf-panel-style:not([aria-pressed="true"])');
  if (tile) {
    await tile.hover();
    await sleep(300);
    await shotOf('.pf-panel-styles', `${name}-06-tiles-hover`);
  }
  log('pass done', name);
}

const first = process.argv[2] ?? 'before';
try {
  await pass(first);
} catch (e) {
  log('  ✗ pass failed:', e.message);
}
if (WATCH) {
  mkdirSync(WATCH, { recursive: true });
  log('watching', WATCH);
  for (;;) {
    const files = readdirSync(WATCH);
    if (files.includes('quit')) break;
    const go = files.find((f) => f.startsWith('go-'));
    if (go) {
      rmSync(`${WATCH}/${go}`);
      try {
        await pass(go.slice(3));
      } catch (e) {
        log('  ✗ pass failed:', e.message);
      }
    }
    await sleep(500);
  }
  if (existsSync(`${WATCH}/quit`)) rmSync(`${WATCH}/quit`);
}
await browser.close();

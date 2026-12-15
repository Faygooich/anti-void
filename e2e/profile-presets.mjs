// The profile editor's presets: the «Цвета» and «Плашки» pickers close up, and the profile in every
// panel style and a few palettes. Runs on the profile sandbox (no server):
//   node node_modules/vite/bin/vite.js --config tools/profile-sandbox/vite.config.ts --host 127.0.0.1 --port 5231
//   node e2e/profile-presets.mjs [pass]          shots in e2e/out/presets/<pass>-*.png
// With WATCH=<dir> the browser stays open: creating <dir>/go-<name> runs one more pass named <name>
// (the launch is slow on this machine and vite updates the page), <dir>/quit ends it.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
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
// Where the game's sources are, for the sign check (vite serves them under /@fs/).
const SRC_ROOT = process.cwd().replace(/\\/g, '/');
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

/** The profile in drawn panels, each way they can be set (saved through the sandbox's pretend server). */
const VARIANTS = [
  ['sketch', {}],
  ['sketch-line2', { panels: { borderWidth: 2 } }],
  ['sketch-hard', { panels: { borderWidth: 2, shadow: 'hard' } }],
  ['sketch-soft', { panels: { shadow: 'soft' } }],
  ['sketch-night', { background: { kind: 'gradient', color: '#1b1d33', color2: '#3a2f5c', angle: 160 }, colors: { text: '#ecebff', accent: '#9aa6ff', panel: '#23253f', panelOpacity: 0.72 }, panels: { borderWidth: 1, shadow: 'hard' } }],
  ['sketch-glass', { colors: { panelOpacity: 0.45 }, panels: { borderWidth: 1 }, stripes: true }],
  ['modern', { panels: { style: 'modern' } }],
  ['pixel', { panels: { style: 'pixel' } }],
  ['pixel2', { panels: { style: 'pixel2' } }],
  ['pixel2-hard', { panels: { style: 'pixel2', shadow: 'hard' } }],
  ['pixel2-night', { background: { kind: 'gradient', color: '#1b1d33', color2: '#3a2f5c', angle: 160 }, colors: { text: '#ecebff', accent: '#9aa6ff', panel: '#23253f', panelOpacity: 0.72 }, panels: { style: 'pixel2', shadow: 'hard' } }],
  ['retro2', { panels: { style: 'retro2' } }],
  ['retro2-hard', { panels: { style: 'retro2', shadow: 'hard' } }],
  ['outline2', { panels: { style: 'outline2' } }],
  ['outline2-night', { background: { kind: 'gradient', color: '#1b1d33', color2: '#3a2f5c', angle: 160 }, colors: { text: '#ecebff', accent: '#9aa6ff', panel: '#23253f', panelOpacity: 0.72 }, panels: { style: 'outline2' } }],
];
// VARIANTS_ONLY=a,b limits the pass to those.
const ONLY = process.env.VARIANTS_ONLY?.split(',');

async function variants(name) {
  log('variants', name);
  for (const [v, patch] of VARIANTS.filter(([v]) => !ONLY || ONLY.includes(v))) {
    await page.goto(`${BASE}?e2e=1`);
    await page.waitForSelector('.pf-card', { timeout: 120000 });
    await page.evaluate(async (owner, patch) => {
      const view = await (await fetch(`/api/users/${owner}/profile`)).json();
      const base = window.__presetsBase ?? (window.__presetsBase = view.profile);
      const p = structuredClone(base);
      p.panels = { ...p.panels, style: 'sketch', radius: 14, borderWidth: 0, shadow: 'none', blur: true, ...(patch.panels ?? {}) };
      if (patch.background) p.background = { ...p.background, ...patch.background };
      if (patch.colors) p.colors = { ...p.colors, ...patch.colors };
      await fetch('/api/me/profile', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
    }, 'faygooich', patch);
    await page.goto(`${BASE}?e2e=1`);
    await page.waitForSelector('.pf-card .pf-panel', { timeout: 120000 });
    if (patch.stripes)
      await page.evaluate(() => {
        const bg = document.querySelector('.pf-bg');
        if (bg) bg.style.background = 'repeating-linear-gradient(45deg, #2c2a27 0 6px, #f4f3f0 6px 14px)';
      });
    await sleep(1800);
    await page.screenshot({ path: `${OUT}/${name}-v-${v}.png` });
    // The head panel's corner, close up (edges must end on the drawn line).
    const box = await page.evaluate(() => {
      const r = document.querySelector('.pf-card .pf-panel')?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    });
    if (box) await page.screenshot({ path: `${OUT}/${name}-v-${v}-corner.png`, clip: { x: Math.max(0, box.x + box.w - 90), y: Math.max(0, box.y + box.h - 60), width: 110, height: 80 } });
    log('  shot', v);
  }
  // A sign's plate on its canvas, in the drawn style: no line, a line, the stamp shadow, a soft one.
  await page.evaluate(async (src) => {
    const { paintPlate } = await import(`/@fs/${src}/src/game/objects/signTexture.ts`);
    const { plainSignLook } = await import(`/@fs/${src}/src/model/look.ts`);
    const wrap = document.createElement('div');
    wrap.id = 'sign-shots';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#9aa0a6;display:flex;flex-wrap:wrap;gap:16px;padding:16px;align-content:flex-start';
    document.body.append(wrap);
    const ways = [{}, { borderWidth: 3 }, { borderWidth: 2, shadow: 'hard' }, { shadow: 'soft' }, { style: 'modern' }, { style: 'pixel2' }, { style: 'pixel2', shadow: 'hard' }, { style: 'retro2' }, { style: 'retro2', shadow: 'hard' }, { style: 'outline2' }];
    for (const w of ways) {
      const look = plainSignLook();
      look.panels = { ...look.panels, ...w };
      const c = document.createElement('canvas');
      c.width = 360;
      c.height = 200;
      paintPlate(c.getContext('2d'), look, 360, 200, { image: () => null, family: 'sans-serif' });
      wrap.append(c);
    }
  }, SRC_ROOT);
  await sleep(500);
  await page.screenshot({ path: `${OUT}/${name}-v-signs.png` });
  log('variants done', name);
}

const first = process.argv[2] ?? 'before';
try {
  if (first === 'none') await page.goto(`${BASE}?e2e=1`);
  else await pass(first);
} catch (e) {
  log('  ✗ pass failed:', e.message);
}
if (WATCH) {
  mkdirSync(WATCH, { recursive: true });
  log('watching', WATCH);
  for (;;) {
    const files = readdirSync(WATCH);
    if (files.includes('quit')) break;
    // <dir>/eval-<name>.js: its code runs in the page (an async function body), the answer goes to the log.
    const ev = files.find((f) => f.startsWith('eval-') && f.endsWith('.js'));
    if (ev) {
      const code = readFileSync(`${WATCH}/${ev}`, 'utf8');
      rmSync(`${WATCH}/${ev}`);
      try {
        log('  eval', ev, JSON.stringify(await page.evaluate(`(async () => { ${code} })()`)));
      } catch (e) {
        log('  eval failed', ev, e.message);
      }
    }
    // <dir>/shot-<name>: a screenshot of the page as it is now, to <out>/<name>.png.
    const shot = files.find((f) => f.startsWith('shot-'));
    if (shot) {
      rmSync(`${WATCH}/${shot}`);
      await page.screenshot({ path: `${OUT}/${shot.slice(5)}.png` });
      log('  shot', shot.slice(5));
    }
    const go = files.find((f) => f.startsWith('go-'));
    if (go) {
      rmSync(`${WATCH}/${go}`);
      try {
        if (go.startsWith('go-v-')) await variants(go.slice(5));
        else await pass(go.slice(3));
      } catch (e) {
        log('  ✗ pass failed:', e.message);
      }
    }
    await sleep(500);
  }
  if (existsSync(`${WATCH}/quit`)) rmSync(`${WATCH}/quit`);
}
await browser.close();

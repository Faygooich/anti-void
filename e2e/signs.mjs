// Табличка: a sign's look set like a profile's (background, colours, plate style, font). Puts a row
// of signs in every plate style into a new room, one of them sent in the old format (a letter and a
// plate colour) to check it is read into a look, then shows the «Табличка» section's tabs.
// Needs the server edition: a server and `npm run dev` pointing at it.
//   BASE=http://127.0.0.1:5196/ node e2e/signs.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { placeRecipe } from './lib/recipes.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const OUT = 'e2e/out/signs';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};
const tag = Math.random().toString(36).slice(2, 7);
const NAME = `e2e_sign_${tag}`;

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

const shot = async (name, clip) => {
  await page.screenshot({ path: `${OUT}/${name}.png`, ...(clip ? { clip } : {}) });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(600);
};
async function typeInto(selector, value, index = 0) {
  const el = (await page.$$(selector))[index];
  await el.click();
  await el.evaluate((e) => e.select());
  await page.keyboard.press('Backspace');
  await el.type(value);
}
async function pressButton(label) {
  const handles = await page.$$('button');
  let target = null;
  for (const h of handles) if ((await h.evaluate((b) => b.textContent.trim())) === label) target = h;
  await target.click();
}
const C = 'window.__antiVoid.screen.get().session.client';
const objects = () => page.evaluate(`${C}.state.subspace.objects`);

// ── a new account, a Матия, a room ──
await page.goto(`${BASE}?e2e=1`);
await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'auth') {
  await page.evaluate(() => window.__antiVoid.logout());
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'auth', { timeout: 20000 });
}
// Registered with «Правила» and «Согласие» given (model/consent.ts), then signed in.
await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: NAME, password: 'secret-pass' }) });
const authError = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), NAME, 'secret-pass');
if (authError) throw new Error(authError);
await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'auth', { timeout: 20000 });
log('registered', NAME);
await page.evaluate(async (handle) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  await a.createSubspace('Таблички', handle, null);
}, `signs_${tag}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

// ── a plate from the café recipe is the template for the row ──
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await clickText('Полный', '.editor-mode button');
await placeRecipe(page, 'cafe');
await sleep(1500);
const template = (await objects()).find((o) => o.sign && !o.board);
if (!template) throw new Error('no sign in the café recipe');
log('template sign', JSON.stringify(template.sign));
if (!template.sign.look || 'color' in template.sign) fail('a new sign is not in the look format');

const base = template.sign.look;
const look = (patch) => ({
  background: { ...base.background, ...(patch.background ?? {}) },
  colors: { ...base.colors, ...(patch.colors ?? {}) },
  panels: { ...base.panels, ...(patch.panels ?? {}), image: { ...base.panels.image } },
  font: patch.font ?? 'default',
});
const VARIANTS = [
  { text: 'Открыто', sign: { align: 'center', size: 1, look: look({}) } },
  { text: 'Ночь', sign: { align: 'center', size: 0.8, look: look({ background: { kind: 'gradient', color: '#1b1d33', color2: '#3a2f5c', angle: 160 }, colors: { text: '#ecebff', accent: '#9aa6ff', panel: '#23253f', panelOpacity: 0.72 }, panels: { style: 'modern', radius: 24, shadow: 'soft', blur: true }, font: 'p:comfortaa' }) } },
  { text: 'PIXEL', sign: { align: 'center', size: 0.7, look: look({ colors: { text: '#1f3b31', panel: '#e3f6ee', panelOpacity: 1 }, panels: { style: 'pixel', borderWidth: 6, borderColor: '#2f9e76' }, font: 'p:press-start-2p' }) } },
  { text: 'Ретро', sign: { align: 'left', size: 0.9, look: look({ colors: { text: '#111111', panel: '#d4d0c8', panelOpacity: 1 }, panels: { style: 'retro', shadow: 'hard' }, font: 'p:tahoma' }) } },
  { text: 'в клеточку', sign: { align: 'center', size: 0.6, look: look({ colors: { text: '#2e1f4d', accent: '#7a4fd1', panel: '#ffffff', panelOpacity: 1 }, panels: { style: 'notebook' }, font: 'p:caveat' }) } },
  { text: 'Контур', sign: { align: 'center', size: 1, look: look({ background: { kind: 'none' }, colors: { text: '#d45a86' }, panels: { style: 'outline', borderWidth: 4, borderColor: '#d45a86', radius: 32 }, font: 'p:lobster' }) } },
  // The redrawn styles: «Пиксельные», «Ретро-окно», «Рамка».
  { text: 'PIXEL 2', sign: { align: 'center', size: 0.7, look: look({ colors: { text: '#1f3b31', panel: '#e3f6ee', panelOpacity: 1 }, panels: { style: 'pixel2', shadow: 'hard' }, font: 'p:press-start-2p' }) } },
  { text: 'Окно 98', sign: { align: 'left', size: 0.9, look: look({ panels: { style: 'retro2', shadow: 'hard' }, font: 'p:tahoma' }) } },
  { text: 'Рамка', sign: { align: 'center', size: 1, look: look({ background: { kind: 'none' }, panels: { style: 'outline2' } }) } },
];
const all = await objects();
const room = await page.evaluate(`${C}.state.subspace.room`);
log('room', JSON.stringify(room));
const z0 = -1;
const made = [];
await page.evaluate(`(() => { const c = ${C}; for (const o of c.state.subspace.objects) c.deleteObject(o.id); })()`);
await sleep(800);
for (const [i, v] of VARIANTS.entries()) {
  const o = structuredClone(template);
  o.id = `sign_${tag}_${i}`;
  o.name = v.text;
  o.rules = [];
  o.size = { w: 1.5, h: 0.8 };
  // Rows of three, the first one highest.
  o.position = { ...o.position, x: -4.5 + (i % 3) * 3, y: 0.5 + (Math.ceil(VARIANTS.length / 3) - 1 - Math.floor(i / 3)) * 1.1, z: z0 };
  o.sign = { text: v.text, ...v.sign };
  made.push(o);
}
// One in the old format: the server reads it into a look.
const old = structuredClone(template);
old.id = `sign_${tag}_old`;
old.name = 'old';
old.rules = [];
old.size = { w: 1.5, h: 0.6 };
old.position = { ...old.position, x: 0, y: 0.5 + Math.ceil(VARIANTS.length / 3) * 1.1, z: z0 };
old.sign = { text: 'Старая: без подложки', color: '#b9793c', background: null, align: 'center' };
made.push(old);

// Two more from pictures of the room's own: a picture background and a 9-slice frame.
const [photo, frame] = await page.evaluate(async () => {
  const store = window.__antiVoid.persistence.assets;
  const make = async (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'));
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await store.importFile(blob, 'e2e.png', 'image')).id;
  };
  const photo = await make(320, 200, (g) => {
    const grd = g.createLinearGradient(0, 0, 320, 200);
    grd.addColorStop(0, '#ff9a5a');
    grd.addColorStop(1, '#5a3cc8');
    g.fillStyle = grd;
    g.fillRect(0, 0, 320, 200);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 14; i++) {
      g.beginPath();
      g.arc((i * 53) % 320, (i * 37) % 200, 12 + (i % 4) * 9, 0, 7);
      g.fill();
    }
  });
  // 48×48 pixel frame: dark corners, a gold edge, a cream middle.
  const frame = await make(48, 48, (g) => {
    g.fillStyle = '#fff6dc';
    g.fillRect(0, 0, 48, 48);
    g.fillStyle = '#c8962a';
    g.fillRect(0, 0, 48, 6);
    g.fillRect(0, 42, 48, 6);
    g.fillRect(0, 0, 6, 48);
    g.fillRect(42, 0, 6, 48);
    g.fillStyle = '#5a3a10';
    for (const [x, y] of [[0, 0], [36, 0], [0, 36], [36, 36]]) g.fillRect(x, y, 12, 12);
  });
  return [photo, frame];
});
for (const [i, v] of [
  { text: 'Картинка', x: -4.5, look: look({ background: { kind: 'image', asset: photo, dim: 0.1 }, colors: { text: '#ffffff', panel: '#000000', panelOpacity: 0.15 }, panels: { style: 'modern', radius: 20, blur: false }, font: 'p:russo-one' }) },
  { text: '9-slice', x: 1.5, look: { ...look({ colors: { text: '#5a3a10' }, font: 'p:pixelify-sans' }), panels: { ...base.panels, image: { ...base.panels.image, asset: frame, slice: 12, width: 14, pixelated: true } } } },
].entries()) {
  const o = structuredClone(template);
  o.id = `sign_${tag}_pic${i}`;
  o.name = v.text;
  o.rules = [];
  o.size = { w: 1.5, h: 0.8 };
  o.position = { ...o.position, x: v.x, y: 2.7, z: z0 };
  o.sign = { text: v.text, align: 'center', size: 0.8, look: v.look };
  made.push(o);
}
await page.evaluate((list) => {
  const c = window.__antiVoid.screen.get().session.client;
  for (const o of list) c.createObject(o);
}, made);
await sleep(2000);
const back = (await objects()).find((o) => o.id === old.id);
log('old sign came back as', JSON.stringify(back?.sign));
if (!back?.sign?.look || back.sign.look.panels.style !== 'none' || back.sign.look.colors.text !== '#b9793c') fail('the old-format sign was not read into a look');
if ((await objects()).filter((o) => o.sign).length !== VARIANTS.length + 3) fail(`signs in the room: ${(await objects()).filter((o) => o.sign).length}`);

// The row as the editor's camera sees it, nothing selected.
await page.evaluate(() => window.__antiVoid.game.stores.editor.set({ ...window.__antiVoid.game.stores.editor.get(), selectedId: null }));
await sleep(2500);
await shot('01-row');
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
await sleep(2500);
await shot('01b-close', { x: 360, y: 60, width: 740, height: 440 });
await page.setViewport({ width: 1440, height: 900 });
await sleep(1500);

// ── the «Табличка» section of one sign: every tab ──
await page.evaluate((id) => window.__antiVoid.game.stores.editor.set({ ...window.__antiVoid.game.stores.editor.get(), selectedId: id }), made[1].id);
await sleep(1200);
await clickText('Табличка', '.section-head, summary, button');
await sleep(600);
const section = async () =>
  page.evaluate(() => {
    const h = [...document.querySelectorAll('.section, section, details')].find((s) => s.textContent.trim().startsWith('Табличка'));
    if (!h) return null;
    (h.querySelector('[role="radiogroup"], .segmented') ?? h).scrollIntoView({ block: 'start' });
    const r = h.getBoundingClientRect();
    return { x: Math.max(0, r.x - 4), y: Math.max(0, r.y - 4), width: r.width + 8, height: Math.min(900 - Math.max(0, r.y - 4), r.height + 8) };
  });
log('section', JSON.stringify(await section()));
await sleep(500);
await shot('02-tab-background');
for (const [tabName, file] of [['Цвета', '03-tab-colors'], ['Плашка', '04-tab-panel'], ['Шрифт', '05-tab-font']]) {
  await clickText(tabName, '.segmented button, [role="radiogroup"] button, button');
  await sleep(700);
  await section();
  await sleep(300);
  await shot(file);
}

// ── the profile still sets its look with the same controls ──
await page.evaluate((name) => window.__antiVoid.openProfile(name), NAME);
await sleep(2500);
await clickText('Редактировать');
await sleep(600);
for (const [tabName, file] of [['Фон', '06-profile-background'], ['Цвета', '07-profile-colors'], ['Плашки', '08-profile-panels']]) {
  await clickText(tabName, '.pf-bar-tab');
  await sleep(700);
  await shot(file);
}
await clickText('Цвета', '.pf-bar-tab');
await clickText('Ночь', '.pf-palette');
await sleep(500);
const tint = await page.evaluate(() => getComputedStyle(document.querySelector('.pf-theme')).getPropertyValue('--pf-text').trim());
log('profile text colour after «Ночь»:', tint);
if (tint !== '#ecebff') fail('the profile palette did not apply');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

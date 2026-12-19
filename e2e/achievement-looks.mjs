// Achievements in a look: the room's window look on one achievement's card, another with its own
// (set with the palette in «Достижения»), both earned, then both in the profile's «Достижения».
// Needs the server edition: a server and `npm run dev` pointing at it.
//   BASE=http://127.0.0.1:5196/ node e2e/achievement-looks.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { placeRecipe } from './lib/recipes.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const OUT = 'e2e/out/achievement-looks';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};
const tag = Math.random().toString(36).slice(2, 7);
const NAME = `e2e_ach_${tag}`;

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

const shot = async (name, selector) => {
  if (selector) {
    const el = await page.$(selector);
    if (el) {
      await el.screenshot({ path: `${OUT}/${name}.png` });
      return log('shot', name);
    }
  }
  await page.screenshot({ path: `${OUT}/${name}.png` });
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
const byName = async (name) => (await objects()).find((o) => o.name === name);
const closePrompt = async () => {
  await page.keyboard.press('Escape');
  await sleep(600);
};

// ── a new account, a Матия, a room with the café ──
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
  await a.createSubspace('Окна', handle, null);
}, `achlooks_${tag}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await clickText('Полный', '.editor-mode button');
await placeRecipe(page, 'cafe');
await sleep(1500);
const counter = await byName('Стойка');
await page.evaluate(`(() => { const c = ${C}; c.setVar('state', 'Открыто'); })()`).catch(() => undefined);


// ── the room's look: night, pixel panels, a Press Start title ──
const night = await page.evaluate(() => {
  const look = {
    background: { kind: 'gradient', color: '#1b1d33', color2: '#3a2f5c', angle: 160, asset: null, fit: 'cover', dim: 0, blur: 0, pixelated: false },
    colors: { text: '#ecebff', accent: '#9aa6ff', panel: '#23253f', panelOpacity: 0.72 },
    panels: { style: 'pixel2', radius: 14, borderWidth: 0, borderColor: null, shadow: 'none', blur: true, image: { asset: null, slice: 16, width: 16, repeat: 'stretch', fill: true, pixelated: false } },
    fonts: { title: 'p:press-start-2p', text: 'default', buttons: 'default' },
  };
  window.__antiVoid.screen.get().session.client.setWindowLook(look);
  return look;
});
await sleep(800);

// A second achievement that keeps the room's look, given by a plate of its own.
const list = await page.evaluate(`${C}.state.subspace.achievements`);
const coffee = list.find((a) => a.name === 'Выпил 10 капучино');
await page.evaluate((list) => window.__antiVoid.screen.get().session.client.setAchievements([...list, { id: 'a_guest', name: 'Первый визит', description: 'Зашёл в кафе', image: null }]), list);
await sleep(800);
const giver = structuredClone(counter);
giver.id = `giver_${tag}`;
giver.name = 'Входной';
giver.sign = { ...giver.sign, text: 'Входной' };
giver.position = { ...giver.position, x: giver.position.x + 2.5 };
giver.rules = [{ id: `r_give_${tag}`, enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'always' }], actions: [{ type: 'giveAchievement', achievement: 'a_guest' }], cooldown: 0.3 }];
await page.evaluate((o) => window.__antiVoid.screen.get().session.client.createObject(o), giver);
await sleep(1000);

// ── «Достижения»: the palette in the coffee row gives it its own look (sakura, retro, Lobster) ──
await page.click('.object-panel button[aria-label="Достижения"]');
await sleep(800);
await shot('01-achievements-window', '.dialog');
await page.evaluate((name) => {
  const row = [...document.querySelectorAll('.ach-row')].find((r) => r.querySelector('.ach-name')?.value === name);
  row.querySelector('button[aria-label="Вид карточки"]').click();
}, coffee.name);
await sleep(900);
await shot('02-card-look-room', '.wl-dialog');
await clickText('Свой вид', '.wl-dialog label, .wl-dialog .toggle, .wl-dialog button');
await sleep(500);
await clickText('Цвета', '.wl-dialog button');
await clickText('Сакура', '.pf-palette');
await clickText('Плашки', '.wl-dialog button');
await clickText('Ретро', '.pf-panel-style');
await clickText('Шрифты', '.wl-dialog button');
await clickText('Lobster', '.pf-font-item');
await sleep(800);
await shot('03-card-look-own', '.wl-dialog');
await clickText('Сохранить', '.wl-dialog button');
await sleep(1500);
const saved = (await page.evaluate(`${C}.state.subspace.achievements`)).find((a) => a.id === coffee.id);
log('coffee look', saved?.look?.panels.style, saved?.look?.fonts.title);
if (saved?.look?.panels.style !== 'retro2') fail('the achievement look was not saved');
await page.keyboard.press('Escape');
await sleep(600);

// ── earned: the coffee card in its own look, the guest card in the room's ──
await clickText('Готово');
await sleep(1000);
await page.evaluate(`(() => { const c = ${C}; c.setPlayerVar(c.selfId, 'cappuccinos', 9); })()`);
await sleep(500);
await page.evaluate((id) => window.__antiVoid.screen.get().session.client.interact(id, 'interact'), counter.id);
await page.waitForSelector('.prompt-card', { timeout: 10000 });
await sleep(600);
await page.keyboard.press('Enter');
await page.waitForSelector('.ach-card', { timeout: 15000 });
await sleep(900);
const coffeeCard = await page.evaluate(() => ({ style: document.querySelector('.ach-card')?.dataset.panelStyle, text: document.querySelector('.ach-card')?.textContent }));
log('coffee card', JSON.stringify(coffeeCard));
if (coffeeCard.style !== 'retro2') fail('the coffee card is not in its own look');
await shot('04-card-own', '.ach-card');
await page.waitForFunction(() => !document.querySelector('.ach-card'), { timeout: 15000 });
await page.evaluate((id) => window.__antiVoid.screen.get().session.client.interact(id, 'interact'), giver.id);
await page.waitForSelector('.ach-card', { timeout: 15000 });
await sleep(900);
const guestCard = await page.evaluate(() => document.querySelector('.ach-card')?.dataset.panelStyle);
if (guestCard !== 'pixel2') fail(`the guest card is not in the room look: ${guestCard}`);
await shot('05-card-room', '.ach-card');
await shot('05b-card-room-screen');

// ── the profile: each achievement a little card in its look ──
await page.evaluate((name) => window.__antiVoid.openProfile(name), NAME);
await sleep(2500);
await clickText('Редактировать');
await sleep(600);
await clickText('Блок', '.pf-add-block-btn');
await clickText('Достижения', '.pf-block-kind');
await sleep(800);
await clickText('Сохранить', '.pf-savebar button');
await sleep(2500);
await page.evaluate(() => document.querySelector('[data-block="achievements"]')?.scrollIntoView({ block: 'center' }));
await sleep(1500);
const rows = await page.evaluate(() => [...document.querySelectorAll('.pf-ach')].map((r) => ({ name: r.querySelector('.ach-card-name')?.textContent, style: r.querySelector('.ach-card')?.dataset.panelStyle ?? null })));
log('profile rows', JSON.stringify(rows));
if (rows.find((r) => r.name === 'Выпил 10 капучино')?.style !== 'retro2' || rows.find((r) => r.name === 'Первый визит')?.style !== 'pixel2') fail('the profile rows do not carry their looks');
await shot('06-profile-block', '[data-block="achievements"]');
void night;

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

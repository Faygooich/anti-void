// «Вид окон»: a room's menus and questions dressed like a profile. Sets the room's look in the
// editor window (palette, panel style, title font), opens the café menu with it, then a step with
// its own look and a question with the room's.
// Needs the server edition: a server and `npm run dev` pointing at it.
//   BASE=http://127.0.0.1:5196/ node e2e/windows.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { placeRecipe } from './lib/recipes.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const OUT = 'e2e/out/windows';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};
const tag = Math.random().toString(36).slice(2, 7);
const NAME = `e2e_win_${tag}`;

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
}, `windows_${tag}`);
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

// ── the room's look: the window, the game's look first ──
await page.click('.object-panel button[aria-label="Вид окон"]');
await sleep(800);
await shot('01-dialog-game-look', '.dialog');
await clickText('Настроить свой вид');
await sleep(600);
await clickText('Цвета', '.wl-dialog button');
await clickText('Ночь', '.pf-palette');
// The colour of the typed answer, its own (the look's text colour until set).
const answerSet = await page.evaluate(() => {
  const input = [...document.querySelectorAll('.wl-dialog .pf-color')].find((e) => e.textContent.includes('Текст ответа'))?.querySelector('input');
  if (!input) return false;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '#ff3355');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
});
if (!answerSet) fail('no «Текст ответа» colour in the colours tab');
await sleep(400);
await shot('02a-dialog-answer-colour', '.dialog');
await clickText('Плашки', '.wl-dialog button');
await clickText('Пиксельные', '.pf-panel-style');
await clickText('Шрифты', '.wl-dialog button');
await clickText('Press Start', '.pf-font-item');
await sleep(800);
await shot('02-dialog-night-pixel', '.dialog');
await clickText('Сохранить', '.wl-dialog button');
await sleep(1200);
const roomLook = await page.evaluate(`${C}.state.subspace.windowLook`);
log('room look', JSON.stringify(roomLook?.panels.style), JSON.stringify(roomLook?.fonts), roomLook?.answerColor);
if (roomLook?.answerColor !== '#ff3355') fail('the answer colour was not saved');
if (roomLook?.panels.style !== 'pixel2' || roomLook?.fonts.title !== 'p:press-start-2p') fail('the room look was not saved');

// ── the menu in the room wears it ──
await clickText('Готово');
await sleep(1000);
const openMenu = async () => {
  await page.evaluate((id) => window.__antiVoid.screen.get().session.client.interact(id, 'interact'), counter.id);
  await page.waitForSelector('.prompt-card', { timeout: 10000 });
  await sleep(1200);
};
await openMenu();
const themed = await page.evaluate(() => {
  const card = document.querySelector('.prompt-card');
  return { look: card.classList.contains('look-theme'), style: card.dataset.panelStyle, plates: card.querySelectorAll('.prompt-choice.lt-panel').length, title: getComputedStyle(card.querySelector('.prompt-title')).fontFamily };
});
log('menu', JSON.stringify(themed));
if (!themed.look || themed.style !== 'pixel2' || themed.plates < 2 || !themed.title.includes('Press Start')) fail('the menu does not wear the room look');
await shot('03-menu-room-look');
await shot('03b-menu-card', '.prompt-card');
await closePrompt();

// ── a step with its own look (retro on a sakura background, Caveat text) ──
const rule = counter.rules.find((r) => r.actions.some((a) => a.type === 'showMenu'));
const own = structuredClone(roomLook);
own.background = { ...own.background, kind: 'gradient', color: '#fde7ef', color2: '#f6c6d8', angle: 150 };
own.colors = { text: '#4a2233', accent: '#d45a86', panel: '#fff6f9', panelOpacity: 0.85 };
own.panels = { ...own.panels, style: 'retro2', shadow: 'hard' };
own.fonts = { title: 'p:lobster', text: 'p:caveat', buttons: 'default' };
const withOwn = structuredClone(await byName('Стойка'));
withOwn.rules = withOwn.rules.map((r) => (r.id === rule.id ? { ...r, actions: r.actions.map((a) => (a.type === 'showMenu' ? { ...a, look: own } : a)) } : r));
await page.evaluate((o) => window.__antiVoid.screen.get().session.client.updateObject(o), withOwn);
await sleep(1000);
await openMenu();
const stepStyle = await page.evaluate(() => document.querySelector('.prompt-card').dataset.panelStyle);
if (stepStyle !== 'retro2') fail(`the step's own look is not used: ${stepStyle}`);
await shot('04-menu-step-look', '.prompt-card');
await closePrompt();

// ── a question wears the room's look ──
const asker = structuredClone(await byName('Стойка'));
asker.id = `ask_${tag}`;
asker.name = 'Вопрос';
asker.sign = { ...asker.sign, text: 'Вопрос' };
asker.position = { ...asker.position, x: asker.position.x + 2.5 };
asker.rules = [{ id: `r_ask_${tag}`, enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'always' }], actions: [{ type: 'askPlayer', text: 'Как вас зовут?', scope: 'player', name: 'имя_гостя', signal: '' }], cooldown: 0.3 }];
await page.evaluate((o) => window.__antiVoid.screen.get().session.client.createObject(o), asker);
await sleep(1200);
await page.evaluate((id) => window.__antiVoid.screen.get().session.client.interact(id, 'interact'), asker.id);
await page.waitForSelector('.prompt-ask', { timeout: 10000 });
await sleep(1200);
const askThemed = await page.evaluate(() => !!document.querySelector('.prompt-card.look-theme .prompt-ask.lt-panel'));
if (!askThemed) fail('the question does not wear the room look');
await page.type('.prompt-ask .input', 'Фейга');
const answerColour = await page.evaluate(() => getComputedStyle(document.querySelector('.prompt-ask .input')).color);
log('answer colour', answerColour);
if (answerColour !== 'rgb(255, 51, 85)') fail(`the answer is not in its own colour: ${answerColour}`);
await shot('05-ask-room-look', '.prompt-card');
await closePrompt();

// ── the step's toggle in the editor opens the same window for that step ──
await clickText('Меню');
await clickText('Редактор');
await sleep(800);
await page.evaluate((id) => window.__antiVoid.game.select(id), counter.id);
await sleep(800);
await clickText('Открыть логику');
await page.waitForSelector('.logic-window', { timeout: 5000 });
await sleep(700);
await page.evaluate(() => {
  const wrap = [...document.querySelectorAll('.rule-wrap')].find((w) => w.querySelector('.rule-name')?.value === 'Меню');
  wrap?.querySelector('.rule-sentence')?.click();
});
await sleep(900);
await page.evaluate(() => {
  const label = [...document.querySelectorAll('label, span')].find((e) => e.textContent.trim() === 'Свой вид окна');
  label?.scrollIntoView({ block: 'center' });
});
await sleep(500);
await shot('05b-step-field');
const hasField = await page.evaluate(() => [...document.querySelectorAll('label, span')].some((e) => e.textContent.trim() === 'Свой вид окна'));
log('step field shown:', hasField);
if (!hasField) fail('no «Свой вид окна» in the step');
await clickText('Настроить...');
await sleep(1000);
await shot('06-dialog-step', '.dialog');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

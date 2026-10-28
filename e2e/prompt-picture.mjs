// «Картинка» of a menu, a question and an NPC's lines: it stands over the card as in a visual
// novel, changes with the line and goes away with the card (Esc, an answer, the talk's end).
// The Pages edition (PAGES=1), or the server edition: a server and `npm run dev`.
//   PAGES=1 BASE=http://127.0.0.1:5192/ node e2e/prompt-picture.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const SERVER = process.env.SERVER ? `&server=${encodeURIComponent(process.env.SERVER)}` : '';
const OUT = 'e2e/out/prompt-picture';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};
const tag = Math.random().toString(36).slice(2, 7);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  // Firefox here takes 45-140 s to start.
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const press = async (code) => {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.down(code);
  await sleep(80);
  await page.keyboard.up(code);
  await sleep(250);
};
/** The card and the picture over it: which asset it shows (by its blob url's asset) and where. */
const view = () =>
  page.evaluate(() => {
    const card = document.querySelector('.prompt-card');
    const pic = document.querySelector('.prompt-wrap .prompt-picture');
    const r = pic?.getBoundingClientRect();
    const c = card?.getBoundingClientRect();
    return {
      card: !!card,
      text: card?.querySelector('.prompt-text')?.textContent ?? '',
      picture: pic ? { src: pic.getAttribute('src'), w: Math.round(r.width), h: Math.round(r.height), above: r.bottom <= c.top + 1 } : null,
    };
  });

const clickText = async (text) => {
  await page.waitForFunction((t) => [...document.querySelectorAll('button')].some((e) => e.textContent.trim() === t), { timeout: 15000 }, text);
  await page.evaluate((t) => [...document.querySelectorAll('button')].filter((e) => e.textContent.trim() === t).pop().click(), text);
  await sleep(600);
};
const typeInto = async (selector, value, index = 0) => {
  const el = (await page.$$(selector))[index];
  await el.click();
  await el.evaluate((e) => e.select());
  await page.keyboard.press('Backspace');
  await el.type(value);
};
/** The server edition: a new account. */
async function signUp() {
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 120000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'auth') {
    await page.evaluate(() => window.__antiVoid.logout());
    await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'auth', { timeout: 20000 });
  }
  await clickText('Регистрация');
  await typeInto('input[autocomplete="username"]', `e2e_pic_${tag}`);
  await typeInto('input[type="password"]', 'secret-pass', 0);
  await typeInto('input[type="password"]', 'secret-pass', 1);
  await sleep(200);
  await clickText('Регистрация');
  await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'auth', { timeout: 20000 });
}

// ── an account (or the Pages edition's own home), a Матия, a room ──
const PAGES = process.env.PAGES === '1';
await page.goto(`${BASE}?e2e=1${SERVER}`, { waitUntil: 'domcontentloaded' });
if (PAGES) await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
else await signUp();
await page.evaluate(async (handle) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  await a.createSubspace('Картинки', handle, null);
}, `pics_${tag}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

// ── three pictures, a counter with a menu and a question, an NPC with two lines ──
const ids = await page.evaluate(async () => {
  const a = window.__antiVoid;
  const m = await import('/src/model/subspace.ts');
  const client = a.screen.get().session.client;
  const draw = async (color, label) => {
    const c = document.createElement('canvas');
    c.width = 300;
    c.height = 400;
    const g = c.getContext('2d');
    // A standing figure, as a novel's character would be.
    g.fillStyle = color;
    g.beginPath();
    g.arc(150, 90, 60, 0, Math.PI * 2);
    g.fill();
    g.fillRect(80, 160, 140, 240);
    g.fillStyle = '#fff';
    g.font = 'bold 40px sans-serif';
    g.fillText(label, 110, 300);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await a.persistence.assets.importFile(new File([blob], `${label}.png`, { type: 'image/png' }), `${label}.png`, 'image')).id;
  };
  const menuPic = await draw('#c0392b', 'M');
  const askPic = await draw('#2471a3', 'Q');
  const l1 = await draw('#1e8449', 'L1');
  const l2 = await draw('#7d3c98', 'L2');

  const counter = m.createSpatialObject('Стойка', -1.5, -1);
  counter.id = 'o_counter';
  counter.rules = [
    { id: 'menu', enabled: true, trigger: { type: 'interact' }, conditions: [], cooldown: 0, actions: [{ type: 'showMenu', title: 'Кофейня', text: 'Что будешь?', image: menuPic, buttons: [{ label: 'Кофе', price: '', image: null, signal: 'кофе' }, { label: 'Ничего', price: '', image: null, signal: '' }, { label: 'Ещё', price: '', image: null, signal: 'ещё' }] }] },
    // The same picture in the next menu: it must not blink between them.
    { id: 'more', enabled: true, trigger: { type: 'signal', name: 'ещё' }, conditions: [], cooldown: 0, actions: [{ type: 'showMenu', title: 'Кофейня', text: 'А ещё?', image: menuPic, buttons: [{ label: 'Хватит', price: '', image: null, signal: '' }] }] },
    { id: 'ask', enabled: true, trigger: { type: 'signal', name: 'кофе' }, conditions: [], cooldown: 0, actions: [{ type: 'askPlayer', text: 'Как тебя зовут?', scope: 'player', name: 'имя', signal: '', image: askPic }] },
  ];
  client.createObject(counter);

  const npc = m.createNpcObject({ ...a.matias.get()[0], name: 'Бариста' }, 1.5, -1);
  npc.id = 'o_npc';
  npc.npc.brain.dialogues = [
    {
      id: 'd1',
      name: 'Привет',
      start: 'l1',
      lines: [
        { id: 'l1', text: 'Привет!', emote: null, image: l1, answers: [{ id: 'a1', text: 'Привет', conditions: [], actions: [], next: 'l2', toState: null }], button: '', next: null },
        { id: 'l2', text: 'Пока-пока', emote: null, image: l2, answers: [], button: '', next: 'l3' },
        { id: 'l3', text: 'Без картинки', emote: null, answers: [], button: '', next: null },
      ],
    },
  ];
  npc.rules = [{ id: 'talk', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'startDialogue', dialogue: 'd1' }], cooldown: 0 }];
  client.createObject(npc);
  await new Promise((r) => setTimeout(r, 800));
  return { menuPic, askPic, l1, l2 };
});
log('assets', JSON.stringify(ids));

const interact = async (id) => {
  await page.evaluate((i) => window.__antiVoid.screen.get().session.client.interact(i, 'interact'), id);
  await page.waitForSelector('.prompt-card', { timeout: 10000 });
  await sleep(1200);
};
let pictureOf = null;

// Menu: the picture over the card; Esc takes both away.
await interact('o_counter');
let v = await view();
log('menu', JSON.stringify(v));
if (!v.picture) fail('no picture over the menu');
else if (!v.picture.above) fail('the picture is not above the card');
pictureOf = v.picture?.src;
await shot('01-menu');
await press('Escape');
await sleep(150);
v = await view();
if (v.card || v.picture) fail(`Esc left something: ${JSON.stringify(v)}`);
await shot('02-menu-closed');

// Menu → «Ещё» → a menu with the same picture: the very same picture element stays all along.
await interact('o_counter');
await page.evaluate(() => {
  const pic = document.querySelector('.prompt-picture');
  pic.dataset.mark = '1';
  window.__picGaps = 0;
  window.__picWatch = true;
  const tick = () => {
    const p = document.querySelector('.prompt-picture');
    if (!p || p.dataset.mark !== '1' || !p.getAttribute('src')) window.__picGaps++;
    if (window.__picWatch) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
await press('ArrowDown');
await press('ArrowDown');
await press('Enter');
await sleep(1500);
const chain = await page.evaluate(() => {
  window.__picWatch = false;
  return { gaps: window.__picGaps, text: document.querySelector('.prompt-text')?.textContent ?? '', same: document.querySelector('.prompt-picture')?.dataset.mark === '1' };
});
log('chain', JSON.stringify(chain));
if (chain.text !== 'А ещё?') fail('no second menu');
if (chain.gaps || !chain.same) fail('the picture blinked between two menus with it');
await shot('02b-next-menu');
// A button that leads nowhere: the picture waits a moment, then goes.
await press('Enter');
await sleep(1200);
v = await view();
if (v.card || v.picture) fail(`a dead-end button left something: ${JSON.stringify(v)}`);

// Menu → «Кофе» → the question with its own picture.
await interact('o_counter');
await press('Enter');
await sleep(1500);
v = await view();
log('ask', JSON.stringify(v));
if (!v.card || !v.text.includes('Как тебя зовут')) fail('no question');
if (!v.picture) fail('no picture over the question');
else if (v.picture.src === pictureOf) fail('the question shows the menu picture');
await shot('03-ask');
await page.keyboard.type('Фейга');
await page.keyboard.press('Enter');
await sleep(1200);
v = await view();
if (v.card || v.picture) fail(`the answer left something: ${JSON.stringify(v)}`);

// The NPC: each line its own picture, none on a line without one, none after the end.
await interact('o_npc');
v = await view();
log('line 1', JSON.stringify(v));
if (!v.picture) fail('no picture on line 1');
const first = v.picture?.src;
await shot('04-line1');
await press('Enter');
await sleep(1500);
v = await view();
log('line 2', JSON.stringify(v));
if (!v.picture) fail('no picture on line 2');
else if (v.picture.src === first) fail('line 2 shows line 1 picture');
await shot('05-line2');
await press('Enter');
await sleep(1500);
v = await view();
log('line 3', JSON.stringify(v));
if (!v.card) fail('no line 3');
if (v.picture) fail('a line without a picture shows one');
await shot('06-line3');
await press('Enter');
await sleep(800);
v = await view();
if (v.card || v.picture) fail(`the talk's end left something: ${JSON.stringify(v)}`);
await shot('07-end');

log('errors:', errors.length ? errors.join('\n') : 'none');
if (errors.length) fail('page errors');
await browser.close();

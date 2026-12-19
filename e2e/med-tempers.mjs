// «Темпераменты» (characters update, step 4d, board Н5): the «Темперамент» tab, a new own temperament,
// its rows, «Неусидчивость», the emotes panel, «Надеть на ...». Shots of each state.
// Needs the local server and the dev server pointed at it:
//   PORT=8093 DATA_DIR=<dir> npm run server
//   DEV_API=http://127.0.0.1:8093 npx vite --port 5233 --host 127.0.0.1
//   BASE=http://127.0.0.1:5233/ node e2e/med-tempers.mjs          HEADED=1 to watch
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5233/';
const OUT = process.env.OUT ?? 'e2e/out/med-tempers';
const USER = 'medtempers';
const PASS = 'secret-pass';
const W = Number(process.env.W ?? 1440);
const H = Number(process.env.H ?? 900);
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1' ? false : false,
  protocol: 'webDriverBiDi',
  protocolTimeout: 400000,
  timeout: 400000,
  args: ['-remote-allow-system-access'],
});
log('browser up, pid', browser.process()?.pid);
const errors = [];
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.setViewport({ width: W, height: H });
const app = (fn, ...a) => page.evaluate(fn, ...a);
const waitScreen = (n, timeout = 60000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);
const shot = async (n, wait = 1200) => {
  await sleep(wait);
  await page.screenshot({ path: `${OUT}/${n}.png` });
  log('shot', n);
};
const clickText = (sel, text) =>
  page.evaluate((s, x) => {
    const el = [...document.querySelectorAll(s)].find((e) => e.textContent.includes(x));
    if (!el) return false;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientY: 0 }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientY: 0 }));
    el.click();
    return true;
  }, sel, text);

await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: USER, password: PASS }) });
// A clean library each run.
{
  const login = await (await fetch(`${BASE}api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }) })).json();
  const auth = { Authorization: `Bearer ${login.token}` };
  for (const t of (await (await fetch(`${BASE}api/tempers`, { headers: auth })).json()).tempers ?? []) await fetch(`${BASE}api/tempers/${t.id}`, { method: 'DELETE', headers: auth });
}
await page.goto(`${BASE}?e2e=1`, { timeout: 300000 });
await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 200000 });
if ((await app(() => window.__antiVoid.screen.get().name)) !== 'auth') await app(() => window.__antiVoid.logout());
await sleep(500);
await sleep(1500);
await shot('0-auth', 300);
const err = await app((u, p) => window.__antiVoid.authenticate('login', u, p), USER, PASS);
if (err) throw new Error(JSON.stringify(err));
await waitScreen('home');
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('.tut-invite button')].at(-1)?.click());
await app(() => window.__antiVoid.createMatia({ kind: 'home' }));
await waitScreen('editor');
await shot('1-opened', 2500);

/** Opens the dropdown in the row named `row` and picks `option`. */
const pickIn = async (scope, row, option) => {
  await page.evaluate((s, r) => {
    const el = [...document.querySelectorAll(s)].find((e) => e.textContent.includes(r));
    // The dropdown is the row's last button (a help «i» may stand before it).
    [...el.querySelectorAll('button')].at(-1).click();
  }, scope, row);
  await sleep(450);
  const ok = await page.evaluate((o) => {
    const opt = [...document.querySelectorAll('[role="option"]')].find((e) => e.textContent.trim() === o);
    opt?.click();
    return !!opt;
  }, option);
  if (!ok) log('!! no option', option);
  await sleep(350);
};
const typeInto = async (sel, text) => {
  await page.evaluate((s) => {
    const f = document.querySelector(s);
    f.focus();
    f.select();
  }, sel);
  await page.keyboard.type(text);
};

await page.evaluate(() => document.querySelector('.med-anim').click());
await clickText('.med-right .part-pill', 'Темперамент');
await shot('1-tab', 1200);

await clickText('.med-right .sub-new', 'Новый');
await page.waitForSelector('.tp', { timeout: 20000 });
await shot('2-page-new', 2200);

await typeInto('.tp-right input', 'Задумчивый дворецкий');
await pickIn('.tp-row', 'Стойка', 'Дворецкий');
await pickIn('.tp-row', 'Шаг', 'Дед');
await pickIn('.tp-row', 'Бег', 'Мим');
await pickIn('.tp-row', 'Прыжок', 'Дива');
await pickIn('.tp-gestures', 'Неусидчивость', 'сильная');
await page.evaluate(() => [...document.querySelectorAll('.tp-extras .toggle, .tp-extras input[type=checkbox], .tp-extras [role=switch]')][0]?.click());
await shot('3-rows', 1500);
await clickText('.tp .med-drive button', 'Бежит');
await shot('3b-run', 1600);

// «Занятия»: each from its own temperament, tried with ▶ on the stage.
await pickIn('.tp-row', 'Печатает', 'Нервный');
await pickIn('.tp-row', 'Читает', 'Дед');
const tryRow = (name) => page.evaluate((n) => [...document.querySelectorAll('.tp-row')].find((r) => r.textContent.includes(n))?.querySelector('.tp-try')?.click(), name);
await tryRow('Печатает');
await shot('3c-try-type', 1800);
await tryRow('Читает');
await shot('3d-try-read', 1800);
await tryRow('Держит вещь');
await shot('3e-try-carry', 1800);
log('try pressed:', await page.evaluate(() => [...document.querySelectorAll('.tp-try[aria-pressed=true]')].map((b) => b.closest('.tp-row').textContent)));
await tryRow('Держит вещь');
if (process.env.GIF === '1') {
  mkdirSync(`${OUT}/frames/tp`, { recursive: true });
  const box = await page.evaluate(() => {
    const r = document.querySelector('.tp').getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
  let n = 0;
  for (const d of ['Стоит', 'Идёт', 'Бежит', 'Прыжок']) {
    await clickText('.tp .med-drive button', d);
    for (let i = 0; i < 14; i++) {
      await page.screenshot({ path: `${OUT}/frames/tp/${String(n++).padStart(3, '0')}.png`, clip: box });
      await sleep(60);
    }
  }
  log('gif frames', n);
}
await clickText('.tp .med-drive button', 'Идёт');

// The emotes panel
await page.evaluate(() => document.querySelector('.tp-emote-head .btn-icon')?.click());
await shot('4-emotes', 1200);
await typeInto('.tp-find input', 'пок');
await shot('4b-search', 900);
await page.evaluate(() => document.querySelector('.tp-emote .med-eye:not(:disabled)')?.click());
await typeInto('.tp-find input', '');
await page.keyboard.press('Backspace');
await pickIn('.tp-find', '', 'Дворецкий');
await shot('4c-butler-emotes', 900);
await page.evaluate(() => document.querySelector('.tp-emote .med-eye:not(:disabled)')?.click());
await page.evaluate(() => document.querySelector('.tp-emote .tp-try')?.click());
await shot('4d-playing', 900);
await page.evaluate(() => [...document.querySelectorAll('.tp-key .med-eye')][0]?.click());
await shot('4e-reordered', 600);
// A looping emote carries the «цикл» plate in the library and on its key.
await pickIn('.tp-find', '', 'Выжатый');
await sleep(400);
const libLoop = await page.evaluate(() => [...document.querySelectorAll('.tp-emote')].filter((r) => r.querySelector('.loop-tag')).map((r) => r.textContent));
log('library loops', JSON.stringify(libLoop));
await page.evaluate(() => [...document.querySelectorAll('.tp-emote')].find((r) => r.textContent.includes('Пятничный танец'))?.querySelector('.med-eye:not(:disabled)')?.click());
await sleep(400);
const keyLoop = await page.evaluate(() => [...document.querySelectorAll('.tp-key')].filter((r) => r.querySelector('.loop-tag')).length);
log('keys with цикл', keyLoop);
if (!libLoop.some((t) => t.includes('Пятничный танец')) || keyLoop !== 1) fail('«цикл» on Пятничный танец in the library and on its key');
await shot('4f-loop', 600);
await clickText('.tp-right .btn', 'Готово');
await page.evaluate(() => document.querySelector('.tp-emote-box')?.scrollIntoView({ block: 'end' }));
await sleep(300);
await page.evaluate(() => document.querySelector('.tp-emote-row .tp-try')?.click());
await shot('5b-emote-box', 900);
const boxLoop = await page.evaluate(() => [...document.querySelectorAll('.tp-emote-row')].filter((r) => r.querySelector('.loop-tag')).map((r) => r.textContent));
log('emote box loops', JSON.stringify(boxLoop));
if (boxLoop.length !== 1) fail('«цикл» on the emote plate');
await shot('5-back-to-rows', 900);

// A preset and «Сделать свой»
await clickText('.tp-presets .part-pill', 'Мим');
await shot('6-preset', 1500);

// Back to the own one, put it on
await clickText('.tp-own', 'Задумчивый');
await sleep(500);
await clickText('.tp-foot .btn', 'Надеть');
await waitScreen('editor');
await sleep(800);
await shot('7-worn-tab', 1200);
const st = await app(() => ({ library: window.__antiVoid.tempers?.get?.()?.map((t) => [t.id, t.name.ru, t.parts?.walk?.from, t.idleEmoteChance, t.leftHanded, t.emotes.length]) }));
log('library:', JSON.stringify(st));
const login = await (await fetch(`${BASE}api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }) })).json();
const kept = await fetch(`${BASE}api/tempers`, { headers: { Authorization: `Bearer ${login.token}` } });
const server = kept.status + ' ' + JSON.stringify(((await kept.json()).tempers ?? []).map((t) => [t.name.ru, t.parts?.idle?.from, t.parts?.walk?.from, t.parts?.type?.from, t.parts?.read?.from, t.emotes]));
log('server /api/tempers:', server);
// Step 5: her own temperament's name where a temperament was named before: «Мои Матии» and the profile's «Матии».
await clickText('.med-top .btn', 'Сохранить Матию');
await sleep(2500);
log('after save, screen:', await app(() => window.__antiVoid.screen.get().name));
if ((await app(() => window.__antiVoid.screen.get().name)) !== 'matias') await app(() => window.__antiVoid.openMatias?.());
await sleep(1500);
await shot('8-my-matias', 1200);
log('«Мои Матии» says:', await app(() => document.body.innerText.includes('Задумчивый дворецкий')));
// The profile's «Матии» block is one the player adds: put it there with her in it.
log('profile block:', await app(async (u) => {
  const av = window.__antiVoid;
  const view = await av.loadProfile(u);
  const id = av.matias.get()[0]?.id;
  if (!view || view === 'error' || !id) return 'no profile/matia';
  const p = view.profile;
  const saved = await av.saveProfile({ ...p, blocks: [{ id: 'b_matias1', type: 'matias', title: '', matias: [{ id, note: '' }] }, ...p.blocks.filter((x) => x.type !== 'matias')] });
  return saved ? 'saved' : 'failed';
}, USER));
await app((u) => window.__antiVoid.openProfile(u), USER);
await sleep(2500);
await page.evaluate(() => document.querySelector('.pf-stage-labels')?.scrollIntoView({ block: 'center' }));
await shot('9-profile-matias', 1200);
log('profile says:', await app(() => [...document.querySelectorAll('.pf-stage-label .pf-caption')].map((e) => e.textContent)));
log('errors:', errors.filter((e) => !/font|downloadable/i.test(e)).slice(0, 5));
await browser.close();

// Player profile and one @name space, in the real game with the server edition.
//   npm run build && DATA_DIR=<copy of server-data> PORT=8095 node dist-server/server.mjs
//   BASE=http://localhost:8095/ node e2e/profile.mjs          HEADED=1 to watch, STEP=1 to run one part
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8095/';
const OUT = process.env.OUT ?? 'e2e/out/profile';
const STEP = process.env.STEP ? Number(process.env.STEP) : null;
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = Math.random().toString(36).slice(2, 6);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
if (process.env.DEBUG) page.on('console', (m) => log('console', m.type(), m.text()));
if (process.env.DEBUG) page.on('requestfailed', (r) => log('failed', r.url(), r.failure()?.errorText));

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
const text = () => page.evaluate(() => document.body.innerText);
const screen = () => page.evaluate(() => window.__antiVoid.screen.get().name);

async function clickText(t, selector = 'button') {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 20000 }, t, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    t,
    selector,
  );
  await sleep(300);
}
/** Types into an input like a person: select what's there, type over it. */
async function typeInto(selector, value, index = 0) {
  const el = (await page.$$(selector))[index];
  await el.click({ count: 3 });
  await page.keyboard.press('Backspace');
  await el.type(value);
}
/** A real click on the last button whose whole text is `label`. */
async function pressButton(label) {
  const handles = await page.$$('button');
  let target = null;
  for (const h of handles) if ((await h.evaluate((b) => b.textContent.trim())) === label) target = h;
  await target.click();
}

async function openAuth() {
  await page.goto(`${BASE}?e2e=1`);
  // Past booting: the server is found and a saved session, if any, is signed in.
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  if ((await screen()) !== 'auth') {
    await page.evaluate(() => window.__antiVoid.logout());
    await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'auth', { timeout: 20000 });
  }
}
async function tryRegister(username) {
  await clickText('Регистрация');
  await typeInto('input[autocomplete="username"]', username);
  await typeInto('input[type="password"]', 'secret-pass', 0);
  await typeInto('input[type="password"]', 'secret-pass', 1);
  await sleep(200);
  await pressButton('Регистрация');
  await sleep(1200);
}

// ── step 1: one @name space ──
if (STEP === null || STEP === 1) {
  log('== step 1: rooms and players share one @name space');
  await openAuth();
  await tryRegister('admin');
  check((await text()).includes('Это имя уже занято.'), 'a reserved name (@admin) cannot be registered');
  await shot('1-01-register-reserved');

  const anna = `anna_${tag}`;
  await tryRegister(anna);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'auth', { timeout: 20000 });
  check(true, `registered @${anna}`);
  await page.evaluate(() => window.__antiVoid.openWorlds());
  await clickText('Создать');
  await typeInto('.dialog input.input', 'Сад Анны', 0);
  await typeInto('.dialog input.mono', 'faygooich');
  await sleep(1200);
  check((await text()).includes('Этот @id уже занят.'), 'a room cannot take a player\'s nick (@faygooich)');
  await shot('1-02-room-player-nick');
  await typeInto('.dialog input.mono', 'support');
  await sleep(1200);
  check((await text()).includes('Этот @id уже занят.'), 'a room cannot take a reserved name (@support)');
  await typeInto('.dialog input.mono', anna);
  await sleep(1200);
  check((await text()).includes('Этот @id уже занят.'), 'a room cannot take its own owner\'s nick');
  const garden = `garden_${tag}`;
  await typeInto('.dialog input.mono', garden);
  await sleep(1200);
  check((await text()).includes('Свободен'), `@${garden} is free`);
  await shot('1-03-room-free');
  await clickText('Создать и войти');
  // A new account has no Матия yet, so it is asked to make one before entering.
  await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'worlds', { timeout: 30000 });
  check(true, `created room @${garden}`);

  await openAuth();
  await tryRegister(garden);
  check((await text()).includes('Это имя уже занято.'), `a nick cannot be a room's @id (@${garden})`);
  await shot('1-04-register-room-id');
}

// ── step 2: subspaces that had a player's name moved to <name>_space ──
// Needs a data copy where a subspace @demo_owner belongs to the player @demo_owner (password secret-pass).
if (STEP === null || STEP === 2) {
  log('== step 2: old clashes are renamed, the owner is told once');
  await openAuth();
  await typeInto('input[autocomplete="username"]', 'demo_owner');
  await typeInto('input[type="password"]', 'secret-pass', 0);
  await sleep(200);
  await pressButton('Войти');
  await page.waitForFunction(() => document.body.innerText.includes('теперь называется @'), { timeout: 20000 }).catch(() => null);
  await page.evaluate(() => window.__antiVoid.openWorlds());
  await sleep(1500);
  const t = await text();
  check(t.includes('@demo_owner теперь называется @demo_owner_space'), 'the owner sees the rename notice');
  check((await text()).includes('@demo_owner_space'), 'the room list shows @demo_owner_space');
  await shot('2-01-rename-notice');
  await clickText('Публичные');
  await sleep(800);
  check((await text()).includes('@faygooich_space'), 'public rooms show @faygooich_space');
  await shot('2-02-public');
  await page.goto(`${BASE}?e2e=1`);
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
  await sleep(2500);
  check(!(await text()).includes('теперь называется @'), 'the notice is shown only once');
  await shot('2-03-next-visit');
}

async function signIn(username) {
  await openAuth();
  await typeInto('input[autocomplete="username"]', username);
  await typeInto('input[type="password"]', 'secret-pass', 0);
  await pressButton('Войти');
  await page.waitForFunction(() => !['auth', 'boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 20000 });
}
/** Opens an address and waits until the game has settled (signed in by the saved session). */
async function visit(path) {
  const url = new URL(path, BASE);
  url.searchParams.set('e2e', '1');
  await page.goto(url.toString());
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  await sleep(1500);
}
/** The address without the test's own ?e2e=1. */
const path = () => page.evaluate(() => location.pathname + location.search.replace(/[?&]e2e=1/, '').replace(/^&/, '?'));

// ── step 3: anti-void.ru/@name ──
if (STEP === null || STEP === 3) {
  log('== step 3: /@name opens a profile or a subspace');
  await signIn('demo_owner');
  if (!(await page.evaluate(() => window.__antiVoid.matias.get().length))) {
    await page.evaluate(async () => {
      const a = window.__antiVoid;
      a.createMatia({ kind: 'home' });
      await new Promise((res) => setTimeout(res, 400));
      await a.finishMatia({ ...a.screen.get().character, name: 'Демо' }, { kind: 'home' });
    });
  }

  await page.goto(new URL('/@nobody_here_x', BASE).toString());
  check((await text()).includes('Нет ни игрока, ни сабспейса @nobody_here_x'), '/@nobody_here_x is a 404 page naming it');
  await shot('3-01-404');

  await visit('/@FayGooich');
  check((await page.evaluate(() => window.__antiVoid.profile.get()?.username)) === 'faygooich', '/@FayGooich opens the profile of @faygooich');
  check((await path()) === '/@faygooich', 'the address is /@faygooich');
  await shot('3-02-profile-link');
  await page.keyboard.press('Escape');
  await sleep(600);
  check(!(await page.evaluate(() => window.__antiVoid.profile.get())) && (await path()) === '/', 'closing it leaves the main page at /');

  await visit('/@demo_owner_space');
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game', { timeout: 30000 });
  check((await path()) === '/@demo_owner_space', '/@demo_owner_space enters the room, address kept');
  await sleep(1500);
  await page.evaluate(() => window.__antiVoid.openProfile('faygooich'));
  await sleep(600);
  check((await path()) === '/@faygooich', 'a profile opened in the room shows /@faygooich');
  await shot('3-03-profile-over-room');
  await page.goBack();
  await sleep(800);
  check(!(await page.evaluate(() => window.__antiVoid.profile.get())), 'browser Back closes the profile');
  check((await screen()) === 'game' && (await path()) === '/@demo_owner_space', '…and the room is still there at /@demo_owner_space');
  await page.evaluate(() => window.__antiVoid.leaveGame());
  await sleep(500);
  check((await path()) === '/', 'leaving the room sets the address to /');

  await visit('/?join=@demo_owner_space');
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game', { timeout: 30000 });
  check((await path()) === '/@demo_owner_space', 'an old ?join= link becomes /@demo_owner_space');
  await page.evaluate(() => window.__antiVoid.leaveGame());

  const r = await fetch(new URL('/@demo_owner_space/', BASE), { redirect: 'manual' });
  check(r.status === 301 && r.headers.get('location') === '/@demo_owner_space', '/@name/ redirects to /@name');
}

check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);

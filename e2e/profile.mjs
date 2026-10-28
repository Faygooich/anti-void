// Player profile and one @name space, in the real game with the server edition.
//   npm run build && DATA_DIR=<copy of server-data> PORT=8095 node dist-server/server.mjs
//   BASE=http://localhost:8095/ node e2e/profile.mjs          HEADED=1 to watch, STEP=1 to run one part
import { mkdirSync, readFileSync } from 'node:fs';
import gifenc from 'gifenc';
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
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
// The fake font of step 7 is refused on purpose; Firefox says so on the console.
page.on('pageerror', (e) => !/downloadable font: .*"pf-probe"/.test(e.message) && errors.push(e.message));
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
/** Screens and menus fade in: a picture taken at once can be empty. */
const shot = async (name) => {
  // A second player's tab in front leaves this one unpainted.
  await page.bringToFront();
  await sleep(900);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};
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
  await el.click();
  await el.evaluate((e) => e.select());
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

/** Signs in as a test account of its own (made on first use), so runs never touch what a person tries on the demo. */
async function signInTest(username) {
  await openAuth();
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('login', u, 'secret-pass'), username);
  if (r) await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  await page.waitForFunction(() => !['auth', 'boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 20000 });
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

/** Makes a Матия for the signed-in account if it has none. */
async function ensureMatia(p, name) {
  if (await p.evaluate(() => window.__antiVoid.matias.get().length)) return;
  await p.evaluate(async (n) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: n }, { kind: 'home' });
  }, name);
}
const profileOf = (p = page) => p.evaluate(() => window.__antiVoid.profile.get()?.username ?? null);
const closeProfile = async () => {
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(500);
};

// ── step 4: share links and clickable nicks ──
if (STEP === null || STEP === 4) {
  log('== step 4: nicks open profiles, links are /@name');
  await signIn('demo_owner');
  await ensureMatia(page, 'Демо');

  const guestName = `guest_${tag}`;
  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), guestName);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await ensureMatia(guest, 'Гостья');
  await guest.evaluate(() => window.__antiVoid.postHomeGuestbook({ text: 'Привет из гостевой!', portrait: null, drawing: null, link: null }));

  await visit('/@demo_owner_space');
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game', { timeout: 30000 });
  await guest.evaluate(() => window.__antiVoid.requestEnter('@demo_owner_space', null));
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  await sleep(1500);
  await guest.evaluate(() => window.__antiVoid.game.sendChat('Привет! Нажми на моё имя'));
  await page.waitForFunction(() => document.querySelector('.chat-name'), { timeout: 15000 });
  await sleep(500);
  await shot('4-01-chat');
  await page.evaluate(() => [...document.querySelectorAll('.chat-name')].find((b) => b.textContent.includes('Гостья')).click());
  await sleep(500);
  check((await profileOf()) === guestName, 'clicking a Матия name in chat opens that player’s profile');
  await closeProfile();

  await clickText('Гостья', '.players button.chip');
  await sleep(400);
  await shot('4-02-player-menu');
  await clickText('Профиль', '.menu-pop button');
  check((await profileOf()) === guestName, 'the player menu has «Профиль» and it opens the profile');
  await closeProfile();
  await page.evaluate(() => [...document.querySelectorAll('.players button.chip')].find((b) => b.textContent.includes('вы')).click());
  await sleep(400);
  const selfMenu = await page.evaluate(() => [...document.querySelectorAll('.menu-pop button')].map((b) => b.textContent.trim()));
  check(selfMenu.includes('Профиль') && !selfMenu.some((x) => x.includes('чат')), 'your own chip opens a menu with just «Профиль»');
  await clickText('Профиль', '.menu-pop button');
  check((await profileOf()) === 'demo_owner', '…which opens your own profile');
  await closeProfile();

  await page.evaluate(() => window.__antiVoid.leaveGame());
  await guest.evaluate(() => window.__antiVoid.leaveGame());
  await sleep(800);
  await clickText('Публичные');
  await sleep(800);
  await shot('4-03-worlds-owner');
  await page.evaluate(() => [...document.querySelectorAll('span.at-link')].find((c) => c.textContent === '@faygooich').click());
  await sleep(400);
  check((await profileOf()) === 'faygooich', 'the owner chip in the public room list opens the owner’s profile');
  check((await screen()) === 'worlds', '…without entering the room');
  await closeProfile();

  await page.evaluate(() => window.__antiVoid.openGuestbook());
  await page.waitForFunction((g) => [...document.querySelectorAll('.at-link')].some((c) => c.textContent === `@${g}`), { timeout: 15000 }, guestName);
  await shot('4-04-guestbook');
  await page.evaluate((g) => [...document.querySelectorAll('.at-link')].find((c) => c.textContent === `@${g}`).click(), guestName);
  await sleep(400);
  check((await profileOf()) === guestName, 'a nick in the guestbook opens the profile');
  await closeProfile();

  await page.evaluate(() => window.__antiVoid.home());
  await sleep(600);
  await clickText('@demo_owner');
  await shot('4-05-home-nick-menu');
  const items = await page.evaluate(() => [...document.querySelectorAll('.nick-menu-pop button')].map((b) => b.textContent.trim()));
  check(items.join('|') === 'Мой профиль|Аккаунт', 'your @nick on the main page opens a menu: «Мой профиль» / «Аккаунт»');
  await clickText('Мой профиль', '.nick-menu-pop button');
  check((await profileOf()) === 'demo_owner', '«Мой профиль» opens your profile');
  await closeProfile();
  await clickText('@demo_owner');
  await clickText('Аккаунт', '.nick-menu-pop button');
  check((await screen()) === 'account', '«Аккаунт» opens the account settings');

  await guestCtx.close();
}

// ── step 5: the profile window, name / status / about, typed in place ──
if (STEP === null || STEP === 5) {
  log('== step 5: the profile window');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Демо');
  // Start from an empty profile each run.
  const reset = await page.evaluate(() => window.__antiVoid.saveProfile({}));
  if (!reset) log('  (could not reset the profile)');
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  const invites = await page.waitForFunction(() => document.querySelector('.pf-card') && document.body.innerText.includes('Расскажите о себе'), { timeout: 15000 }).then(() => true, () => false);
  if (!invites) await shot('5-xx-not-empty');
  check(invites, 'an empty own profile invites to tell about yourself');
  await shot('5-01-own-empty');

  await clickText('Редактировать');
  check(!(await page.$('.profile-editor')) && (await page.$('.pf-inline.profile-name')) !== null, 'editing happens in the profile itself, no side panel');
  await typeInto('.pf-inline.profile-name', 'Хозяйка сада 🌱');
  await typeInto('.pf-inline.profile-status', 'делаю сад из пикселей');
  await page.click('.pf-inline.profile-about');
  await page.keyboard.type('Привет! Я строю комнаты.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Заходите в @demo_owner_space.');
  await sleep(300);
  check((await page.$eval('.pf-inline.profile-name', (e) => e.value)) === 'Хозяйка сада 🌱', 'the name is typed where it shows');
  await shot('5-02-editing');
  await clickText('Сохранить', '.pf-savebar button');
  const saved5 = await page.waitForFunction(() => !document.querySelector('.pf-savebar') && document.body.innerText.includes('Профиль сохранён'), { timeout: 10000 }).then(() => true, () => false);
  check(saved5, 'the bar at the bottom saves');

  await visit('/@e2e_owner');
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  const t5 = await text();
  check(t5.includes('Хозяйка сада 🌱') && t5.includes('делаю сад из пикселей') && (await page.$eval('.profile-about', (e) => e.textContent)) === ['Привет! Я строю комнаты.', '', 'Заходите в @demo_owner_space.'].join(String.fromCharCode(10)), 'after a reload the profile is as saved, paragraphs kept');
  check(t5.includes('На Анти-пустоте с'), 'it tells since when the player is here');
  await shot('5-03-own-saved');

  // Entering editing moves nothing.
  const rects = () =>
    page.evaluate(() =>
      ['.profile-head', '.pf-avatar', '.profile-name', '.profile-status', '.profile-about', '.profile-section'].map((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return [sel, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
      }),
    );
  const before = await rects();
  await clickText('Редактировать');
  await sleep(300);
  const after = await rects();
  const moved = before.filter((b, i) => b.slice(1).some((v, k) => Math.abs(v - after[i][k + 1]) > 1)).map((b) => b[0]);
  if (moved.length) log(JSON.stringify(before), JSON.stringify(after));
  check(moved.length === 0, `entering editing moves nothing${moved.length ? ' (moved: ' + moved.join(', ') + ')' : ''}`);
  await shot('5-04-edit-same-place');

  // Closing with changes asks first.
  await typeInto('.pf-inline.profile-status', 'черновик, который не сохранится');
  await page.waitForFunction(() => document.querySelector('.pf-inline.profile-status')?.value.startsWith('черновик'), { timeout: 5000 });
  await page.click('.profile-close');
  const asked = await page.waitForFunction(() => document.body.innerText.includes('Сохранить изменения профиля?'), { timeout: 3000 }).then(() => true, () => false);
  check(asked && !!(await profileOf()), 'closing with changes asks first');
  await shot('5-04-ask-on-close');
  await clickText('Не сохранять', '.pf-savebar button');
  await sleep(400);
  check(!(await profileOf()), '«Не сохранять» closes it');
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  check((await text()).includes('делаю сад из пикселей'), '…and the old status stays');
  await closeProfile();

  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 390, height: 844 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `peek_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await guest.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await guest.waitForFunction(() => document.body.innerText.includes('делаю сад из пикселей'), { timeout: 15000 });
  const gt = await guest.evaluate(() => document.body.innerText);
  check(!gt.includes('Редактировать'), 'another player sees it without «Редактировать»');
  await guest.bringToFront();
  await sleep(900);
  await guest.screenshot({ path: `${OUT}/5-05-guest-phone.png` });
  const bad = await guest.evaluate(() => fetch('/api/me/profile', { method: 'PUT', body: '{}' }).then((r) => r.status));
  check(bad === 401, 'saving a profile needs an account');
  await guestCtx.close();
}

/** Small animated GIFs as bytes: 'dot' (an avatar), 'ring' (a frame, transparent middle), 'bg' (moving stripes). */
function testGif(kind) {
  const { GIFEncoder, quantize, applyPalette } = gifenc;
  const gif = GIFEncoder();
  const [w, h] = kind === 'bg' ? [320, 200] : kind === 'ring' ? [128, 128] : [96, 96];
  for (let f = 0; f < 8; f++) {
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (kind === 'dot') {
          const cx = w / 2 + Math.cos((f / 8) * Math.PI * 2) * 26;
          const cy = h / 2 + Math.sin((f / 8) * Math.PI * 2) * 26;
          rgba.set((x - cx) ** 2 + (y - cy) ** 2 < 14 ** 2 ? [255, 214, 90, 255] : [60 + x, 90, 160 + y / 2, 255], i);
        } else if (kind === 'ring') {
          const r = Math.hypot(x - w / 2, y - h / 2);
          const a = Math.atan2(y - h / 2, x - w / 2) + (f / 8) * Math.PI * 2;
          const inRing = r < w / 2 - 1 && r > w / 2 - 14;
          rgba.set(inRing ? (Math.sin(a * 6) > 0 ? [255, 150, 200, 255] : [150, 120, 255, 255]) : [0, 0, 0, 0], i);
        } else {
          const band = Math.floor((x + y + f * 10) / 20) % 2;
          rgba.set(band ? [40, 30, 80, 255] : [70, 40, 110, 255], i);
        }
      }
    const palette = quantize(rgba, 64, { format: kind === 'ring' ? 'rgba4444' : 'rgb565', oneBitAlpha: kind === 'ring' });
    const index = applyPalette(rgba, palette, kind === 'ring' ? 'rgba4444' : 'rgb565');
    const transparentIndex = kind === 'ring' ? palette.findIndex((c) => c[3] === 0) : -1;
    gif.writeFrame(index, w, h, { palette, delay: 90, transparent: transparentIndex >= 0, transparentIndex: Math.max(0, transparentIndex) });
  }
  gif.finish();
  return [...gif.bytes()];
}
/** The next file picker in the page gets this file instead of asking. */
async function nextFile(p, file) {
  await p.evaluate(async (f) => {
    if (!window.__filePatched) {
      window.__filePatched = true;
      const click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        if (this.type === 'file' && window.__nextFile) {
          const dt = new DataTransfer();
          dt.items.add(window.__nextFile);
          window.__nextFile = null;
          this.files = dt.files;
          this.dispatchEvent(new Event('change'));
          return;
        }
        return click.call(this);
      };
    }
    window.__nextFile = new File([new Blob([new Uint8Array(f.bytes)], { type: f.type })], f.name, { type: f.type });
  }, file);
}
/** Sets a slider of an edit popover (by its label). */
const setSlider = (label, value) =>
  page.evaluate(
    (l, v) => {
      const field = [...document.querySelectorAll('.pf-pop .slider')].find((x) => x.textContent.includes(l));
      const range = field?.querySelector('input[type="range"]');
      if (!range) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(range, String(v));
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    label,
    value,
  );
const setColor = (label, value) =>
  page.evaluate(
    (l, v) => {
      const input = [...document.querySelectorAll('.pf-pop .pf-color')].find((x) => x.textContent.includes(l)).querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    label,
    value,
  );
const center = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; });
/** Two screenshots of an element a moment apart differ: it animates. */
async function animates(p, sel) {
  const el = await p.$(sel);
  const a = Buffer.from(await el.screenshot({ encoding: 'base64' }), 'base64');
  for (const wait of [250, 330, 410]) {
    await sleep(wait);
    if (!a.equals(Buffer.from(await el.screenshot({ encoding: 'base64' }), 'base64'))) return true;
  }
  return false;
}

// ── step 6: avatar, frame, background, colours — edited in place ──
if (STEP === null || STEP === 6) {
  log('== step 6: the look of a profile');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Демо');
  // Start from the plain look each run (the text stays).
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    await a.saveProfile({ displayName: v.profile.displayName, status: v.profile.status, about: v.profile.about });
  });
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  await clickText('Редактировать');

  // A click on the avatar opens its panel.
  let c = await center('.pf-avatar');
  await page.mouse.click(c.x, c.y);
  await page.waitForFunction(() => document.querySelector('.pf-pop-avatar'), { timeout: 5000 });
  check(true, 'a click on the avatar opens its panel next to it');
  await nextFile(page, { name: 'dot.gif', type: 'image/gif', bytes: testGif('dot') });
  await clickText('Выбрать картинку', '.pf-pop-avatar button');
  await page.waitForFunction(() => document.querySelector('.pf-avatar-clip img'), { timeout: 10000 });
  check(true, 'an animated GIF becomes the avatar');
  check((await page.$eval('.pf-avatar-clip img', (e) => getComputedStyle(e).imageRendering)) === 'pixelated', 'a small (96 px) picture is shown with crisp pixels at once');
  await sleep(300);
  await clickText('Круг', '.pf-pop-avatar button');
  await page.waitForFunction(() => document.querySelector('.pf-avatar')?.dataset.shape === 'circle', { timeout: 3000 }).catch(() => null);

  // Drag and wheel right on the avatar.
  c = await center('.pf-avatar');
  await page.evaluate(() => document.querySelector('.pf-avatar').dispatchEvent(new WheelEvent('wheel', { deltaY: -250, bubbles: true, cancelable: true })));
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 30, c.y + 12, { steps: 6 });
  await page.mouse.up();
  await sleep(200);
  const img = await page.$eval('.pf-avatar-clip img', (e) => ({ t: e.style.transform, o: e.style.objectPosition }));
  const zoom = Number(/scale\(([\d.]+)\)/.exec(img.t)?.[1] ?? 1);
  check((await page.$eval('.pf-avatar', (e) => e.dataset.shape)) === 'circle', 'round');
  check(zoom > 1.3, `the wheel zooms in (${zoom.toFixed(2)}×)`);
  check(!img.o.startsWith('50% 50%'), `dragging moves the picture (${img.o})`);
  check(!!(await page.$('.pf-pop-avatar')), 'dragging does not close the panel');
  // Nothing covers the panel: the points along its bottom edge are the panel itself.
  const covered = await page.$eval('.pf-pop-avatar', (pop) => {
    const r = pop.getBoundingClientRect();
    return [0.2, 0.5, 0.8].some((f) => [8, r.height / 2, r.height - 8].some((dy) => !pop.contains(document.elementFromPoint(r.left + r.width * f, r.top + dy))));
  });
  check(!covered, 'nothing below covers the avatar panel');
  await shot('6-00-avatar-panel');

  // The frame: an animated GIF, resized by its corner.
  await nextFile(page, { name: 'ring.gif', type: 'image/gif', bytes: testGif('ring') });
  await clickText('Выбрать картинку', '.pf-pop-avatar button');
  await page.waitForFunction(() => document.querySelector('.pf-frame') && document.querySelector('.pf-frame-handle'), { timeout: 10000 });
  const h = await center('.pf-frame-handle');
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(h.x + 20, h.y + 20, { steps: 5 });
  await page.mouse.up();
  await sleep(200);
  check((await page.$eval('.pf-frame', (e) => getComputedStyle(e).imageRendering)) === 'pixelated', 'so is a small frame');
  await page.evaluate(() => [...document.querySelectorAll('.pf-pop-avatar .toggle')].at(-1).querySelector('input').click());
  await sleep(200);
  check((await page.$eval('.pf-frame', (e) => getComputedStyle(e).imageRendering)) !== 'pixelated', '«Пиксели без сглаживания» switches it off');
  await page.evaluate(() => [...document.querySelectorAll('.pf-pop-avatar .toggle')].at(-1).querySelector('input').click());
  // The illustrated guide to drawing a frame, over the panel; Esc closes the guide only.
  await clickText('Как нарисовать?', '.pf-pop-avatar button');
  await page.waitForFunction(() => document.querySelectorAll('.guide .guide-svg').length === 1, { timeout: 5000 });
  check(true, 'the frame guide opens with its pictures');
  await shot('6-05-frame-guide');
  await page.keyboard.press('Escape');
  await sleep(500);
  check(!(await page.$('.guide')) && !!(await page.$('.pf-pop-avatar')), 'Esc closes the guide, the panel stays');
  const fw = parseFloat(await page.$eval('.pf-frame', (e) => e.style.width));
  check(fw > 125, `dragging the frame's corner makes it bigger (${fw.toFixed(0)}%)`);
  const gap = await page.evaluate(() => document.querySelector('.profile-id').getBoundingClientRect().left - document.querySelector('.pf-frame').getBoundingClientRect().right);
  check(gap >= 0, `the name panel stays clear of the frame (${gap.toFixed(0)} px)`);
  await page.keyboard.press('Escape');
  await sleep(300);
  check(!(await page.$('.pf-pop-avatar')) && !!(await profileOf()), 'Esc closes the panel, not the profile');

  // A click on the background itself opens nothing.
  const tr = await page.$eval('.profile-head', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom + 7 }; });
  await page.mouse.click(tr.x, tr.y);
  await sleep(300);
  check(!(await page.$('.pf-pop')), 'a click on the background opens nothing');
  // Colours: a tab of the bottom bar.
  await clickText('Цвета', '.pf-bar-tab');
  await page.waitForFunction(() => document.querySelector('.pf-pop-bar'), { timeout: 5000 });
  await clickText('Ночь', '.pf-palettes button');
  await sleep(300);
  check((await page.$eval('.pf-theme', (e) => getComputedStyle(e).color)) === 'rgb(236, 235, 255)', 'the «Ночь» look recolours the text');
  check(!(await text()).includes('Текст плохо читается'), 'a ready-made look reads well');
  await shot('6-01-night');
  await clickText('Светлая', '.pf-palettes button');
  await setColor('Текст', '#eeeeee');
  await sleep(300);
  check((await text()).includes('Текст плохо читается'), 'pale text on a light panel is warned about');
  await shot('6-02-warning');
  await clickText('Фон', '.pf-bar-tab');
  await page.waitForFunction(() => document.querySelector('.pf-pop-bar')?.textContent.includes('Градиент'), { timeout: 5000 });
  check(true, '«Фон» switches the bar panel to the background');
  await clickText('Картинка', '.pf-pop-bar .segmented button');
  await nextFile(page, { name: 'bg.gif', type: 'image/gif', bytes: testGif('bg') });
  await clickText('Выбрать картинку', '.pf-pop-bar button');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.pf-bg') ?? document.body).backgroundImage.startsWith('url('), { timeout: 10000 });
  check((await page.$eval('.pf-bg', (e) => getComputedStyle(e).imageRendering)) !== 'pixelated', 'a big (320 px) background stays smooth');
  await setSlider('Затемнение', 0.2);
  await clickText('Цвета', '.pf-bar-tab');
  await page.waitForFunction(() => document.querySelector('.pf-pop-bar .pf-palettes'), { timeout: 5000 });
  await setColor('Текст', '#fff8ec');
  await setColor('Плашки', '#1d1a2e');
  await clickText('Плашки', '.pf-bar-tab');
  await page.waitForFunction(() => document.querySelector('.pf-pop-bar .pf-panel-styles'), { timeout: 5000 });
  await setSlider('Плотность плашек', 0.6);
  await sleep(400);
  await shot('6-03-editing-look');
  await page.keyboard.press('Escape');
  await clickText('Сохранить', '.pf-savebar button');
  const saved = await page.waitForFunction(() => !document.querySelector('.pf-savebar') && document.body.innerText.includes('Профиль сохранён'), { timeout: 20000 }).then(() => true, () => false);
  check(saved, 'saved with its pictures');

  // Another player on a fresh device: the pictures come from the server, and the GIFs move.
  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `look_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await guest.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await guest.waitForFunction(() => document.querySelector('.pf-avatar-clip img') && document.querySelector('.pf-frame') && getComputedStyle(document.querySelector('.pf-bg')).backgroundImage.startsWith('url('), { timeout: 20000 });
  check(true, 'another player sees the avatar, the frame and the picture background');
  await guest.bringToFront();
  await sleep(1200);
  check(await animates(guest, '.pf-frame'), 'the GIF frame moves');
  check(await animates(guest, '.pf-bg'), 'the GIF background moves');
  await guest.screenshot({ path: `${OUT}/6-04-guest-view.png` });
  await guestCtx.close();

  const bad = await page.evaluate(() => window.__antiVoid.saveProfile({ avatar: { asset: 'f'.repeat(64) } }));
  check(bad === null, 'a profile pointing at a picture nobody uploaded is refused');
}

// ── step 7: a font for every text ──
if (STEP === null || STEP === 7) {
  log('== step 7: fonts');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    await a.saveProfile({ ...v.profile, displayName: 'Шрифтовая', status: 'пишу пикселями и от руки', about: 'Этот текст — моим собственным шрифтом.', fonts: {} });
  });
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  await clickText('Редактировать');

  const pickFont = async (field, family) => {
    await page.$eval(`.pf-font-row[data-field="${field}"] .pf-font-chip`, (b) => b.click());
    await page.waitForFunction(() => document.querySelector('.pf-pop-font'), { timeout: 5000 });
    await clickText(family, '.pf-pop-font .pf-font-item');
    await sleep(200);
  };
  const family = (sel) => page.$eval(sel, (e) => getComputedStyle(e).fontFamily);
  const fontReady = (fam) => page.evaluate(async (f) => { await document.fonts.ready; return document.fonts.check(`16px "${f}"`, 'Абв'); }, fam);

  await pickFont('name', 'Press Start 2P');
  await shot('7-01-font-list');
  check((await family('.pf-inline.profile-name')).includes('Press Start 2P'), 'the name takes «Press Start 2P» (pixel)');
  await page.keyboard.press('Escape');
  await pickFont('status', 'Caveat');
  await page.keyboard.press('Escape');
  await pickFont('heading', 'Lora');
  await page.keyboard.press('Escape');
  await pickFont('caption', 'Times New Roman');
  await page.keyboard.press('Escape');
  await pickFont('buttons', 'Pixelify Sans');
  await page.keyboard.press('Escape');
  check((await family('.profile-actions .btn')).includes('Pixelify Sans'), 'the buttons take «Pixelify Sans»');
  // The heading's «Аа» is free: nothing of the block's own tools lies over it.
  const chipFree = await page.$eval('.pf-block .pf-font-row[data-field="heading"] .pf-font-chip', (c) => {
    const r = c.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === c;
  });
  check(chipFree, 'the heading’s «Аа» is not covered by the block tools');
  check((await family('.pf-inline.profile-status')).includes('Caveat'), 'the status takes «Caveat» (handwritten)');
  check((await family('.pf-heading')).includes('Lora'), 'the «О себе» heading takes «Lora» (serif)');
  check((await family('.pf-caption')).includes('Times New Roman'), 'the captions take «Times New Roman» (classic)');
  check((await fontReady('Press Start 2P')) && (await fontReady('Caveat')), 'the ready-made fonts are loaded, Cyrillic included');

  // A file that isn't a font is refused.
  await page.$eval('.pf-font-row[data-field="about"] .pf-font-chip', (b) => b.click());
  await page.waitForFunction(() => document.querySelector('.pf-pop-font'), { timeout: 5000 });
  await nextFile(page, { name: 'fake.ttf', type: 'font/ttf', bytes: [...Buffer.from('not a font at all, just text')] });
  await clickText('Загрузить свой шрифт', '.pf-pop-font button');
  await page.waitForFunction(() => document.body.innerText.includes('Браузер не смог прочитать этот шрифт'), { timeout: 5000 }).catch(() => null);
  check((await text()).includes('Браузер не смог прочитать этот шрифт'), 'a file that is not a font is refused');
  // A real one: Lobster's Cyrillic, as a file of our own.
  const own = [...readFileSync('node_modules/@fontsource/lobster/files/lobster-cyrillic-400-normal.woff2')];
  await nextFile(page, { name: 'my-font.woff2', type: 'font/woff2', bytes: own });
  await clickText('Загрузить свой шрифт', '.pf-pop-font button');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.pf-inline.profile-about')).fontFamily.includes('pf-font-'), { timeout: 10000 }).catch(() => null);
  const aboutFam = await family('.pf-inline.profile-about');
  check(aboutFam.includes('pf-font-'), `the «О себе» text takes the uploaded font (${aboutFam.split(',')[0]})`);
  check((await text()).includes('Свой шрифт'), '«Свой шрифт» is in the list');
  await shot('7-02-own-font');
  await page.keyboard.press('Escape');
  await clickText('Сохранить', '.pf-savebar button');
  const saved7 = await page.waitForFunction(() => !document.querySelector('.pf-savebar') && document.body.innerText.includes('Профиль сохранён'), { timeout: 20000 }).then(() => true, () => false);
  check(saved7, 'saved with its fonts');
  await shot('7-03-saved');

  // Another player on a fresh device gets the same fonts, the uploaded one from the server.
  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `fonts_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await guest.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await guest.waitForFunction(() => document.querySelector('.profile-about'), { timeout: 15000 });
  const seen = await guest.waitForFunction(
    async () => {
      const fam = getComputedStyle(document.querySelector('.profile-about')).fontFamily.split(',')[0].replace(/"/g, '').trim();
      await document.fonts.ready;
      return fam.startsWith('pf-font-') && document.fonts.check(`16px "${fam}"`, 'Абв') && getComputedStyle(document.querySelector('.profile-name')).fontFamily.includes('Press Start 2P');
    },
    { timeout: 20000 },
  ).then(() => true, () => false);
  check(seen, 'another player sees every font, the uploaded one included');
  await guest.bringToFront();
  await sleep(1200);
  await guest.screenshot({ path: `${OUT}/7-04-guest-view.png` });
  await guestCtx.close();
}

// ── step 8: blocks and the subspace showcase ──
if (STEP === null || STEP === 8) {
  log('== step 8: blocks, the showcase, covers');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  // Two subspaces of its own (made once), a plain profile to start from.
  await page.evaluate(async () => {
    const b = window.__antiVoid.backend.get();
    for (const [name, handle] of [['Сад e2e', 'e2e_garden'], ['Башня e2e', 'e2e_tower']]) await b.createSubspace(name, handle, null).catch(() => null);
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    await a.saveProfile({ displayName: v.profile.displayName, status: v.profile.status, about: v.profile.about });
    await a.refreshSubspaces();
    const tower = a.subspaces.get()?.mine.find((x) => x.handle === 'e2e_tower');
    if (tower) await a.setRoomCover(tower.id, null);
  });

  // A snapshot of the room as its cover, from the room's menu.
  await visit('/@e2e_garden');
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game', { timeout: 30000 });
  await sleep(2500);
  await clickText('Меню');
  check(!(await page.evaluate(() => [...document.querySelectorAll('.menu-pop button')].some((b) => b.textContent.includes('обложк')))), 'the room menu no longer has the cover item');
  await clickText('Сделать скриншот', '.menu-pop button');
  await page.waitForFunction(() => document.body.innerText.includes('Скрыть всех Матий'), { timeout: 5000 });
  await clickText('Скрыть всех Матий', '.toggle');
  await shot('8-00-shot-panel');
  await clickText('Сделать обложкой', '.dialog button');
  const covered = await page.waitForFunction(() => document.body.innerText.includes('Обложка сабспейса обновлена'), { timeout: 15000 }).then(() => true, () => false);
  check(covered, 'the screenshot panel makes this view the cover, without the Матии');
  await page.evaluate(() => window.__antiVoid.leaveGame());
  await sleep(1500);
  check(!!(await page.$('.world-row .world-icon[data-cover] img')), 'the cover shows in the list of subspaces');
  await shot('8-01-worlds-cover');

  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  await clickText('Редактировать');
  check((await page.$$('.pf-block')).length === 1 && !!(await page.$('.pf-block[data-block="about"] .pf-block-tools')), '«О себе» is a block with its tools');
  // Popovers near the bottom open upwards: nothing (the save bar) covers them.
  const uncovered = (sel) =>
    page.$eval(sel, (pop) => {
      const r = pop.getBoundingClientRect();
      return [0.2, 0.5, 0.8].every((fx) => [0.15, 0.5, 0.85].every((fy) => pop.contains(document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy))));
    });
  await clickText('Блок', '.pf-add-block-btn');
  await page.waitForFunction(() => document.querySelector('.pf-pop-add'), { timeout: 5000 });
  await sleep(300);
  check(await uncovered('.pf-pop-add'), 'the «+ Блок» menu is not covered by the save bar');
  await shot('8-01b-add-block');
  await clickText('Витрина сабспейсов', '.pf-block-kind');
  await page.waitForFunction(() => document.querySelector('.pf-block[data-block="rooms"]'), { timeout: 5000 });
  for (const name of ['Сад e2e', 'Башня e2e']) {
    await clickText('Сабспейс', '.pf-room-add-btn');
    await page.waitForFunction((n) => [...document.querySelectorAll('.pf-room-pick')].some((b) => b.textContent.includes(n)), { timeout: 10000 }, name);
    if (name === 'Сад e2e') {
      await sleep(300);
      check(await uncovered('.pf-pop-rooms'), 'the «+ Сабспейс» menu is not covered by the save bar');
      await shot('8-01c-add-room');
    }
    await clickText(name, '.pf-room-pick');
    await sleep(200);
  }
  check((await page.$$('.pf-room:not(.pf-room-add)')).length === 2, 'two subspaces picked into the showcase');
  check(!!(await page.$('.pf-room:not(.pf-room-add) .pf-room-cover img')), 'the garden shows its cover');
  await typeInto('.pf-inline.h3.pf-heading', 'Мои лучшие места');
  await typeInto('.pf-inline.pf-room-note', 'сад, где всё началось', 0);
  // The tower goes first: ← on its card.
  await page.evaluate(() => [...document.querySelectorAll('.pf-room')].find((c) => c.textContent.includes('Башня')).querySelector('.pf-room-tools button').click());
  await sleep(200);
  const order = await page.$$eval('.pf-room-name', (els) => els.map((e) => e.textContent));
  check(order[0] === 'Башня e2e', `← moves a card (${order.join(', ')})`);
  // A cover of its own for the tower.
  await page.evaluate(() => [...document.querySelectorAll('.pf-room')].find((c) => c.textContent.includes('Башня')).querySelector('[title="Обложка"]').click());
  await page.waitForFunction(() => document.querySelector('.pf-pop-cover'), { timeout: 5000 });
  await nextFile(page, { name: 'tower.gif', type: 'image/gif', bytes: testGif('bg') });
  await clickText('Выбрать картинку', '.pf-pop-cover button');
  const towerCover = await page.waitForFunction(() => !![...document.querySelectorAll('.pf-room')].find((c) => c.textContent.includes('Башня'))?.querySelector('.pf-room-cover img'), { timeout: 15000 }).then(() => true, () => false);
  check(towerCover, 'a picture of its own becomes the tower’s cover');
  // Two headings share a font, but «Аа» opens one list only — the one pressed.
  await page.keyboard.press('Escape');
  await page.$eval('.pf-block[data-block="rooms"] .pf-font-row[data-field="heading"] .pf-font-chip', (b) => b.click());
  await sleep(300);
  check((await page.$$('.pf-pop-font')).length === 1, 'one «Аа» opens one font list, not every heading’s');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // Drag the showcase above «О себе» by its handle.
  const handle = await page.$eval('.pf-block[data-block="rooms"] .pf-block-handle', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const aboutTop = await page.$eval('.pf-block[data-block="about"]', (e) => e.getBoundingClientRect().top);
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x, aboutTop + 4, { steps: 8 });
  await shot('8-02-dragging');
  await page.mouse.up();
  await sleep(300);
  const blocks = await page.$$eval('.pf-block', (els) => els.map((e) => e.dataset.block));
  check(blocks.join(',') === 'rooms,about', `dragging by the handle reorders the blocks (${blocks.join(', ')})`);
  await shot('8-03-editing');
  await clickText('Сохранить', '.pf-savebar button');
  const saved8 = await page.waitForFunction(() => !document.querySelector('.pf-savebar') && document.body.innerText.includes('Профиль сохранён'), { timeout: 20000 }).then(() => true, () => false);
  check(saved8, 'saved with its showcase');
  await shot('8-04-saved');

  // Another player: the showcase, then «Войти».
  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `show_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await ensureMatia(guest, 'Гость');
  await guest.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await guest.waitForFunction(() => document.querySelectorAll('.pf-room').length === 2 && document.querySelectorAll('.pf-room-cover img').length === 2, { timeout: 20000 }).catch(() => null);
  const gv = await guest.evaluate(() => ({ cards: document.querySelectorAll('.pf-room').length, covers: document.querySelectorAll('.pf-room-cover img').length, text: document.body.innerText }));
  check(gv.cards === 2 && gv.covers === 2 && gv.text.includes('Мои лучшие места') && gv.text.includes('сад, где всё началось'), 'another player sees the showcase with covers and notes');
  await guest.bringToFront();
  await sleep(1000);
  await guest.screenshot({ path: `${OUT}/8-05-guest-view.png` });
  await guest.evaluate(() => [...document.querySelectorAll('.pf-room')].find((c) => c.textContent.includes('Сад')).querySelector('.pf-room-enter').click());
  const entered = await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && location.pathname === '/@e2e_garden', { timeout: 30000 }).then(() => true, () => false);
  check(entered, '«Войти» takes them into the subspace');
  await guestCtx.close();
}

// ── step 8b: «Мои Матии» — a live stage ──
if (STEP === null || process.env.STEP === '8b') {
  log('== step 8b: my Matias on a live stage');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  // Two more Матии in other temperaments (made once); the profile back to «О себе» only.
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    for (const [name, profileId] of [['Дива e2e', 'diva'], ['Соня e2e', 'sleepy']]) {
      if (a.matias.get().some((m) => m.name === name)) continue;
      a.createMatia({ kind: 'home' });
      await new Promise((res) => setTimeout(res, 400));
      await a.finishMatia({ ...a.screen.get().character, name, profileId }, { kind: 'home' });
    }
    const v = await a.loadProfile('e2e_owner');
    await a.saveProfile({ ...v.profile, blocks: [{ id: 'about', type: 'about' }] });
  });
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  await clickText('Редактировать');
  await clickText('Блок', '.pf-add-block-btn');
  await clickText('Мои Матии', '.pf-block-kind');
  await page.waitForFunction(() => document.querySelector('.pf-block[data-block="matias"]'), { timeout: 5000 });
  const first = await page.evaluate(() => window.__antiVoid.matias.get().find((m) => !m.name.endsWith(' e2e'))?.name);
  for (const name of [first, 'Дива e2e', 'Соня e2e']) {
    await clickText('Матия', '.pf-stage-add button');
    await page.waitForFunction((n) => [...document.querySelectorAll('.pf-matia-pick')].some((b) => b.textContent.includes(n)), { timeout: 5000 }, name);
    await clickText(name, '.pf-matia-pick');
    await sleep(300);
  }
  const labels = await page.$$eval('.pf-stage-label', (els) => els.map((e) => e.textContent));
  check(labels.length === 3, `three Матии on the stage (${labels.length})`);
  check(labels.some((l) => l.includes('Дива')) && labels.some((l) => l.includes('Соня')), 'each shows its temperament');
  check(!!(await page.$('.pf-block[data-block="matias"] .pf-stage-canvas')), 'the stage is drawn on one canvas');
  // 80 characters stay in their own column: the note wraps instead of running under a neighbour.
  const long = 'очень-длинная-подпись-без-пробелов-и-ещё-несколько-слов чтобы было восемьдесят!!';
  await typeInto('.pf-inline.pf-stage-note', long.slice(0, 80), 0);
  const fits = await page.$$eval('.pf-stage-label', (ls) => {
    const r0 = ls[0].querySelector('.pf-stage-note').getBoundingClientRect();
    const r1 = ls[1].getBoundingClientRect();
    return r0.right <= r1.left + 1;
  });
  check(fits, 'an 80-character note wraps in its own column while editing');
  await typeInto('.pf-inline.pf-stage-note', 'самая драматичная', 1);
  // Соня to the front: ← twice.
  for (let k = 0; k < 2; k++) {
    await page.evaluate(() => [...document.querySelectorAll('.pf-stage-label')].find((l) => l.textContent.includes('Соня')).querySelector('.pf-stage-tools button').click());
    await sleep(200);
  }
  const order = await page.$$eval('.pf-stage-name', (els) => els.map((e) => e.textContent));
  check(order[0] === 'Соня e2e', `← moves a Матия along the stage (${order.join(', ')})`);
  await sleep(1500);
  await shot('8b-01-editing');
  await clickText('Сохранить', '.pf-savebar button');
  const saved = await page.waitForFunction(() => !document.querySelector('.pf-savebar') && document.body.innerText.includes('Профиль сохранён'), { timeout: 20000 }).then(() => true, () => false);
  check(saved, 'saved with its stage');

  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `stage_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await guest.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await guest.waitForFunction(() => document.querySelectorAll('.pf-stage-label').length === 3, { timeout: 20000 }).catch(() => null);
  const gl = await guest.$$eval('.pf-stage-label', (els) => els.map((e) => e.textContent));
  check(gl.length === 3 && gl.join(' ').includes('самая драматичная'), 'another player sees the three Матии with the note');
  const fitsView = await guest.$$eval('.pf-stage-label', (ls) => ls.every((l, i) => !ls[i + 1] || [...l.querySelectorAll('.pf-stage-note')].every((n) => n.getBoundingClientRect().right <= ls[i + 1].getBoundingClientRect().left + 1)));
  check(fitsView, 'a long note wraps in its own column when viewed');
  await guest.$eval('.pf-stage', (e) => e.scrollIntoView({ block: 'center' }));
  await guest.bringToFront();
  await sleep(2500);
  check(await animates(guest, '.pf-stage-canvas'), 'the stage is alive: the Матии move');
  await guest.screenshot({ path: `${OUT}/8b-02-guest-view.png` });
  await guestCtx.close();
}

// ── step 8c: text and picture blocks ──
if (STEP === null || process.env.STEP === '8c') {
  log('== step 8c: text and pictures');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    await a.saveProfile({ ...v.profile, blocks: [{ id: 'about', type: 'about' }] });
  });
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  await clickText('Редактировать');

  // Text with marks, centred.
  await clickText('Блок', '.pf-add-block-btn');
  await clickText('Текст', '.pf-block-kind');
  await page.waitForFunction(() => document.querySelector('.pf-block[data-block="text"]'), { timeout: 5000 });
  await typeInto('.pf-block[data-block="text"] .pf-inline.h3', 'Правила сада');
  await page.click('.pf-block[data-block="text"] textarea.pf-inline');
  await page.keyboard.type('Это **важно**, *очень* и ~~нет~~. Загляните к @demo_owner!');
  await page.$eval('.pf-block[data-block="text"] .pf-block-tools button[title="Настройки блока"]', (b) => b.click());
  await clickText('По центру', '.pf-pop-block button');
  await page.keyboard.press('Escape');

  // Pictures: three, a strip, 200 px.
  await clickText('Блок', '.pf-add-block-btn');
  await clickText('Картинки', '.pf-block-kind');
  await page.waitForFunction(() => document.querySelector('.pf-block[data-block="images"]'), { timeout: 5000 });
  for (const [name, kind] of [['a.gif', 'bg'], ['b.gif', 'ring'], ['c.gif', 'dot']]) {
    await nextFile(page, { name, type: 'image/gif', bytes: testGif(kind) });
    await clickText('Картинка', '.pf-image-add');
    await page.waitForFunction((n) => document.querySelectorAll('.pf-block[data-block="images"] .pf-image-frame img').length >= n, { timeout: 10000 }, { a: 1, b: 2, c: 3 }[name[0]]);
  }
  check((await page.$$('.pf-block[data-block="images"] .pf-image-frame img')).length === 3, 'three pictures in the block');
  await typeInto('.pf-image-caption.pf-inline', 'полосы', 0);
  await typeInto('.pf-image-caption.pf-inline', 'кольцо', 1);
  await page.$eval('.pf-block[data-block="images"] .pf-block-tools button[title="Настройки блока"]', (b) => b.click());
  await clickText('Лентой', '.pf-pop-block button');
  await setSlider('Высота', 200);
  await page.keyboard.press('Escape');
  await sleep(300);
  const frameH = await page.$eval('.pf-block[data-block="images"] .pf-image-frame', (e) => Math.round(e.getBoundingClientRect().height));
  check(frameH === 200, `the height follows the slider (${frameH} px)`);
  await shot('8c-01-editing');
  await clickText('Сохранить', '.pf-savebar button');
  const saved = await page.waitForFunction(() => !document.querySelector('.pf-savebar') && document.body.innerText.includes('Профиль сохранён'), { timeout: 20000 }).then(() => true, () => false);
  check(saved, 'saved with text and pictures');

  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `txt_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await guest.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await guest.waitForFunction(() => document.querySelector('.pf-block[data-block="text"] .pf-text-body') && document.querySelectorAll('.pf-block[data-block="images"] .pf-image-frame img').length === 3, { timeout: 20000 }).catch(() => null);
  const txt = await guest.$eval('.pf-block[data-block="text"] .pf-text-body', (e) => ({ bold: e.querySelector('strong')?.textContent, em: e.querySelector('em')?.textContent, s: e.querySelector('s')?.textContent, at: e.querySelector('.pf-mention')?.textContent, align: getComputedStyle(e).textAlign }));
  check(txt.bold === 'важно' && txt.em === 'очень' && txt.s === 'нет', 'bold, italic and struck text show as such');
  check((await guest.$eval('.pf-text-body em', (e) => getComputedStyle(e).fontStyle)) === 'italic' && (await guest.$eval('.pf-theme', (e) => getComputedStyle(e).fontSynthesis)).includes('style'), 'italic is really slanted (a slant is made up where the font has none)');
  check(txt.at === '@demo_owner' && txt.align === 'center', '@demo_owner is a link, the text is centred');
  await guest.$eval('.pf-block[data-block="images"]', (e) => e.scrollIntoView({ block: 'center' }));
  await guest.bringToFront();
  await sleep(1200);
  await guest.screenshot({ path: `${OUT}/8c-02-guest-view.png` });
  // A picture over the whole screen, → to the next, Esc back to the profile.
  await guest.$eval('.pf-block[data-block="images"] .pf-image-frame', (b) => b.click());
  await guest.waitForFunction(() => document.querySelector('.pf-lightbox img'), { timeout: 10000 });
  const cap1 = await guest.$eval('.pf-lightbox', (e) => e.innerText);
  await guest.keyboard.press('ArrowRight');
  await sleep(400);
  const cap2 = await guest.$eval('.pf-lightbox', (e) => e.innerText);
  check(cap1.includes('полосы') && cap2.includes('кольцо'), 'a click shows the picture over the screen; → goes to the next');
  await sleep(600);
  await guest.screenshot({ path: `${OUT}/8c-03-lightbox.png` });
  await guest.keyboard.press('Escape');
  await sleep(500);
  check(!(await guest.$('.pf-lightbox')) && !!(await guest.$('.pf-card')), 'Esc closes the picture, the profile stays');
  // The @link leads to that player's profile.
  await guest.$eval('.pf-mention', (b) => b.click());
  const went = await guest.waitForFunction(() => window.__antiVoid.profile.get()?.username === 'demo_owner', { timeout: 10000 }).then(() => true, () => false);
  check(went, '@demo_owner opens that player’s profile');
  await guestCtx.close();
}

// ── step 9: stickers — a guest draws one and sticks it on a block ──
if (STEP === null || process.env.STEP === '9') {
  log('== step 9: stickers');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  // A clean profile: «О себе» and a text block, no stickers.
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    for (const st of v.stickers) await a.deleteSticker('e2e_owner', st.id);
    await a.saveProfile({
      ...v.profile,
      about: 'Здесь можно клеить стикеры.',
      stickers: { open: true },
      blocks: [{ id: 'about', type: 'about' }, { id: 'tx1', type: 'text', title: 'Правила', text: 'Клейте, но *аккуратно*.', align: 'left' }],
    });
  });

  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `stk_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await ensureMatia(guest, 'Гостья');
  await guest.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await guest.waitForFunction(() => document.querySelector('.pf-block[data-anchor="about"]'), { timeout: 15000 });
  const gClick = async (label, selector = 'button') => {
    await guest.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 15000 }, label, selector);
    await guest.evaluate((t, s) => [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled).sort((a, b) => a.textContent.length - b.textContent.length)[0].click(), label, selector);
    await sleep(300);
  };

  // Draw: a thick red ring, a paper note, a caption.
  await guest.bringToFront();
  await gClick('Оставить стикер');
  await guest.waitForFunction(() => document.querySelector('.pf-sticker-pad'), { timeout: 5000 });
  await sleep(700);
  await gClick('Бумажка', '.segmented button');
  await gClick('Выбрать место');
  const refused = await guest.waitForFunction(() => document.body.innerText.includes('Сначала нарисуйте что-нибудь'), { timeout: 5000 }).then(() => true, () => false);
  check(refused && !(await guest.$('.pf-sticker-placing')), 'an empty sticker is not taken');
  await gClick('Наклейка', '.segmented button');
  const pad = await guest.$eval('.pf-sticker-pad', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await guest.evaluate(() => [...document.querySelectorAll('.swatch')][1].click());
  await guest.evaluate(() => {
    const r = document.querySelector('.pf-sticker-composer input[type="range"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '12');
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await guest.mouse.move(pad.x + pad.w * 0.5, pad.y + pad.h * 0.15);
  await guest.mouse.down();
  for (let i = 1; i <= 36; i++) {
    const a = (i / 36) * Math.PI * 2 - Math.PI / 2;
    await guest.mouse.move(pad.x + pad.w * (0.5 + 0.35 * Math.cos(a)), pad.y + pad.h * (0.5 + 0.35 * Math.sin(a)));
  }
  await guest.mouse.up();
  await guest.type('.pf-sticker-composer input.input', 'Привет от гостьи!');
  await guest.bringToFront();
  await sleep(500);
  await guest.screenshot({ path: `${OUT}/9-01-draw.png` });
  await gClick('Выбрать место');
  await guest.waitForFunction(() => document.querySelector('.pf-sticker-placing .pf-sticker-pic img'), { timeout: 5000 });

  // Drag it over «О себе», turn it by the corner, stick it.
  const target = await guest.$eval('.pf-block[data-anchor="about"]', (e) => { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width * 0.8, y: r.y + r.height * 0.5 }; });
  await sleep(300);
  const from = await guest.$eval('.pf-sticker-placing .pf-sticker-drag', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await guest.mouse.move(from.x, from.y);
  await guest.mouse.down();
  for (let i = 1; i <= 10; i++) await guest.mouse.move(from.x + ((target.x - from.x) * i) / 10, from.y + ((target.y - from.y) * i) / 10);
  await guest.mouse.up();
  const handle = await guest.$eval('.pf-sticker-turn', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await guest.mouse.move(handle.x, handle.y);
  await guest.mouse.down();
  for (let i = 1; i <= 8; i++) await guest.mouse.move(handle.x - i * 3, handle.y + i * 5);
  await guest.mouse.up();
  await sleep(300);
  await guest.screenshot({ path: `${OUT}/9-02-placing.png` });
  await gClick('Приклеить');
  const stuck = await guest.waitForFunction(() => document.body.innerText.includes('Стикер приклеен') && !document.querySelector('.pf-sticker-placing'), { timeout: 20000 }).then(() => true, () => false);
  check(stuck, 'the guest stuck a sticker on');
  const saved = await guest.evaluate(async () => (await window.__antiVoid.loadProfile('e2e_owner')).stickers);
  check(saved.length === 1 && saved[0].place.anchor === 'about' && saved[0].caption === 'Привет от гостьи!' && saved[0].place.rot > 0, `it sits on «О себе», turned (${JSON.stringify(saved[0]?.place)})`);

  // A second one at once: too soon.
  await gClick('Оставить стикер');
  await sleep(700);
  const pad2 = await guest.$eval('.pf-sticker-pad', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y }; });
  await guest.mouse.move(pad2.x + 20, pad2.y + 20);
  await guest.mouse.down();
  await guest.mouse.move(pad2.x + 120, pad2.y + 120);
  await guest.mouse.up();
  await gClick('Выбрать место');
  await gClick('Приклеить');
  const tooSoon = await guest.waitForFunction(() => document.body.innerText.includes('Один стикер на профиль раз в 10 минут'), { timeout: 10000 }).then(() => true, () => false);
  check(tooSoon, 'a second sticker within 10 minutes is refused');
  await guest.keyboard.press('Escape');
  await sleep(300);
  check(!(await guest.$('.pf-sticker-placing')) && !!(await guest.$('.pf-card')), 'Esc drops the sticker being placed, the profile stays');
  await guestCtx.close();

  // The owner sees it; the card tells who; it rides with its block.
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-sticker img'), { timeout: 15000 });
  const inBlock = () =>
    page.evaluate(() => {
      const s = document.querySelector('.pf-sticker').getBoundingClientRect();
      const b = document.querySelector('.pf-block[data-anchor="about"]').getBoundingClientRect();
      return s.x >= b.left && s.x <= b.right && s.y >= b.top && s.y <= b.bottom;
    });
  check(await inBlock(), 'the sticker shows on «О себе»');
  await page.$eval('.pf-block[data-anchor="about"]', (e) => e.scrollIntoView({ block: 'center' }));
  await page.hover('.pf-sticker-btn');
  await sleep(400);
  const card = await page.$eval('.pf-sticker-card', (e) => e.innerText).catch(() => '');
  check(card.includes('Гостья') && card.includes(`@stk_${tag}`) && card.includes('Привет от гостьи!') && card.includes('Убрать'), 'hovering shows the Матия, @nick, caption and «Убрать» to the owner');
  await shot('9-03-owner-hover');
  await page.mouse.move(5, 5);
  await clickText('Скрыть стикеры');
  check(!(await page.$('.pf-sticker')), '«Скрыть стикеры» hides them');
  await clickText('Показать стикеры');
  check(!!(await page.$('.pf-sticker')), '«Показать стикеры» brings them back');
  // «О себе» goes below the text block: the sticker goes with it.
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    await a.saveProfile({ ...v.profile, blocks: [...v.profile.blocks].reverse() });
  });
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(500);
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-sticker img') && document.querySelector('.pf-block').dataset.anchor === 'tx1', { timeout: 15000 });
  await sleep(500);
  check(await inBlock(), 'after the blocks swap, the sticker is still on «О себе»');
  await page.$eval('.pf-block[data-anchor="about"]', (e) => e.scrollIntoView({ block: 'center' }));
  await shot('9-04-rides-with-block');
  await page.$eval('.pf-sticker-btn', (b) => b.click());
  await clickText('Убрать', '.pf-sticker-card button');
  const gone = await page.waitForFunction(() => !document.querySelector('.pf-sticker'), { timeout: 10000 }).then(() => true, () => false);
  check(gone, 'the owner removes it');
  check((await page.evaluate(async () => (await window.__antiVoid.loadProfile('e2e_owner')).stickers.length)) === 0, 'and it is gone on the server');
}

// ── step 9b: the owner arranges stickers — the «Стикеры» tab, the archive, pins, closing ──
if (STEP === null || process.env.STEP === '9b') {
  log('== step 9b: arranging stickers');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  // 21 stickers of the owner's own (no waiting on your own profile): the first goes to the archive.
  const archived = await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    for (const st of v.stickers) await a.deleteSticker('e2e_owner', st.id);
    for (const st of (await a.stickerArchive()) ?? []) await a.deleteSticker('e2e_owner', st.id);
    await a.saveProfile({
      ...v.profile,
      about: 'Стикеры.',
      stickers: { open: true },
      blocks: [{ id: 'about', type: 'about' }, { id: 'tx1', type: 'text', title: 'Правила', text: 'Клейте.', align: 'left' }],
    });
    let out = [];
    for (let i = 0; i < 21; i++) {
      const c = document.createElement('canvas');
      c.width = c.height = 200;
      const g = c.getContext('2d');
      g.fillStyle = `hsl(${i * 17} 70% 55%)`;
      g.beginPath();
      g.arc(100, 100, 70, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.font = 'bold 60px sans-serif';
      g.textAlign = 'center';
      g.fillText(String(i), 100, 122);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const meta = await a.persistence.assets.importFile(blob, `s${i}.png`, 'image');
      const r = await a.postSticker('e2e_owner', {
        drawing: meta.id,
        caption: `№${i}`,
        style: i % 2 ? 'paper' : 'cut',
        place: { anchor: i % 2 ? 'about' : 'tx1', x: 0.1 + (i % 7) * 0.13, y: 0.5, rot: (i % 5) * 6 - 12, scale: 0.6 },
      });
      out = out.concat(r.archived);
    }
    return out.length;
  });
  check(archived === 1, 'the 21st sticker sends the oldest to the archive');

  // Pinning from the card, while looking.
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelectorAll('.pf-sticker img').length === 20, { timeout: 20000 });
  await page.$eval('.pf-block[data-anchor="tx1"]', (e) => e.scrollIntoView({ block: 'center' }));
  await page.$eval('.pf-sticker-btn', (b) => b.click());
  await clickText('Закрепить', '.pf-sticker-card button');
  const pinned = await page.waitForFunction(async () => (await window.__antiVoid.loadProfile('e2e_owner')).stickers.filter((s) => s.pinned).length === 1, { timeout: 10000, polling: 500 }).then(() => true, () => false);
  check(pinned, '«Закрепить» in the card pins it at once');

  // Editing, the «Стикеры» tab: the archive; full profile → «Повесить» is off.
  await clickText('Редактировать');
  await clickText('Стикеры', '.pf-bar-tab');
  await page.waitForFunction(() => document.querySelectorAll('.pf-archived').length === 1, { timeout: 10000 });
  check(await page.$eval('.pf-archived button', (b) => b.disabled), 'with 20 on the profile «Повесить» is off');
  check((await page.$$('.pf-sticker-arranged')).length === 20 && !!(await page.$('.pf-sticker-pin')), 'the stickers show for arranging, the pinned one with a pin');
  await shot('9b-01-tab');

  // The panel folds away (Esc), the stickers stay movable.
  await page.keyboard.press('Escape');
  await sleep(300);
  check(!(await page.$('.pf-sticker-controls')) && (await page.$$('.pf-sticker-arranged')).length === 20, 'the panel folds, the stickers can still be moved');
  // Take one off to the archive, hang the archived one back.
  const firstId = await page.$eval('.pf-sticker-arranged:not(:has(.pf-sticker-pin))', (e) => e.dataset.sticker);
  const box = await page.$eval(`[data-sticker="${firstId}"] .pf-sticker-drag`, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(box.x, box.y);
  // Stickers overlap: the one on top there is the chosen one.
  const takenId = await page.$eval('.pf-sticker-arranged[data-open]', (e) => e.dataset.sticker);
  await clickText('В архив', '.pf-sticker-arrange-bar button');
  await clickText('Стикеры', '.pf-bar-tab');
  await page.waitForFunction(() => document.querySelectorAll('.pf-archived').length === 2, { timeout: 5000 });
  const oldId = await page.$eval('.pf-archived:last-child', (e) => e.dataset.stickerArchived);
  await page.$eval('.pf-archived:last-child button', (b) => b.click());
  await sleep(300);
  check((await page.$$('.pf-archived')).length === 1 && !!(await page.$(`.pf-sticker-arranged[data-sticker="${oldId}"]`)), '«В архив» and «Повесить» swap them');

  await page.keyboard.press('Escape');
  await sleep(300);
  // Drag a sticker from «Правила» over to «О себе».
  const mover = await page.$eval('.pf-block[data-anchor="tx1"]', (blk) => {
    const b = blk.getBoundingClientRect();
    const el = [...document.querySelectorAll('.pf-sticker-arranged')].find((s) => { const r = s.getBoundingClientRect(); return r.y > b.top && r.y < b.bottom; });
    const d = el.querySelector('.pf-sticker-drag').getBoundingClientRect();
    return { id: el.dataset.sticker, x: d.x + d.width / 2, y: d.y + d.height / 2 };
  });
  const to = await page.$eval('.pf-block[data-anchor="about"]', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width * 0.9, y: r.y + r.height * 0.5 }; });
  await page.mouse.move(mover.x, mover.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(mover.x + ((to.x - mover.x) * i) / 12, mover.y + ((to.y - mover.y) * i) / 12);
  await page.mouse.up();
  await sleep(300);
  await clickText('Стикеры', '.pf-bar-tab');
  await page.waitForFunction(() => document.querySelector('.pf-sticker-controls'), { timeout: 5000 });
  await page.$eval('.pf-sticker-controls input[type="checkbox"]', (i) => i.click());
  await shot('9b-02-arranged');
  await clickText('Сохранить', '.pf-savebar button');
  const saved = await page.waitForFunction(() => !document.querySelector('.pf-savebar') && document.body.innerText.includes('Профиль сохранён'), { timeout: 20000 }).then(() => true, () => false);
  check(saved, 'saved');
  const after = await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    return { open: v.profile.stickers.open, hanging: v.stickers.map((s) => ({ id: s.id, anchor: s.place.anchor })), archive: ((await a.stickerArchive()) ?? []).map((s) => s.id) };
  });
  check(after.hanging.length === 20 && after.archive.length === 1 && after.archive[0] === takenId && after.hanging.some((h) => h.id === oldId), 'the archive and the profile swapped as arranged');
  check(after.hanging.find((h) => h.id === mover.id)?.anchor === 'about', 'the dragged sticker now sits on «О себе»');
  check(after.open === false, 'guests may no longer stick');

  // A guest sees no «Оставить стикер», and the server refuses too.
  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `stc_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await guest.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await guest.waitForFunction(() => document.querySelectorAll('.pf-sticker img').length === 20, { timeout: 20000 });
  check(!(await guest.evaluate(() => document.body.innerText.includes('Оставить стикер'))), 'a guest sees no «Оставить стикер» on a closed profile');
  check(!(await guest.evaluate(() => document.body.innerText.includes('Закрепить'))), 'nor pins');
  const refused = await guest.evaluate(async () => {
    const a = window.__antiVoid;
    const c = document.createElement('canvas');
    c.width = c.height = 20;
    c.getContext('2d').fillRect(0, 0, 10, 10);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const meta = await a.persistence.assets.importFile(blob, 'x.png', 'image');
    return a.postSticker('e2e_owner', { drawing: meta.id, caption: '', style: 'cut', place: { anchor: 'head', x: 0.5, y: 0.5, rot: 0, scale: 1 } });
  });
  const told = await guest.waitForFunction(() => document.body.innerText.includes('Владелец закрыл профиль для стикеров'), { timeout: 5000 }).then(() => true, () => false);
  if (process.env.DEBUG) log(JSON.stringify(refused), await guest.evaluate(() => [...document.querySelectorAll('.toast, [role=status]')].map((e) => e.innerText).join(' | ')));
  check(refused === null && told, 'the server refuses a sticker on a closed profile');
  await guestCtx.close();
}

// ── step 11: stats and badges ──
if (STEP === null || STEP === 11) {
  log('== step 11: stats and badges');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  const stats = await page.evaluate(async () => {
    const a = window.__antiVoid;
    const b = a.backend.get();
    for (const [name, handle] of [['Сад e2e', 'e2e_garden'], ['Башня e2e', 'e2e_tower']]) await b.createSubspace(name, handle, null).catch(() => null);
    const v = await a.loadProfile('e2e_owner');
    await a.saveProfile({ ...v.profile, blocks: [{ id: 'about', type: 'about' }] });
    return (await a.loadProfile('e2e_owner')).stats;
  });
  check(stats.rooms >= 2 && stats.matias >= 1, `the server counts the player (${JSON.stringify(stats)})`);
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  check(!!(await page.$('.pf-badge[data-badge="firstRoom"]')), 'a subspace of their own brings a badge');
  check((await page.$eval('.pf-badge[data-badge="firstRoom"]', (e) => e.title)).includes('сабспейс'), 'its name shows on hover');
  await clickText('Редактировать');
  await clickText('Блок', '.pf-add-block-btn');
  await clickText('Статистика', '.pf-block-kind');
  await page.waitForFunction(() => document.querySelector('.pf-block[data-block="stats"] .pf-stat'), { timeout: 5000 });
  await clickText('Сохранить', '.pf-savebar button');
  await page.waitForFunction(() => !document.querySelector('.pf-savebar'), { timeout: 20000 });
  const tiles = await page.$$eval('.pf-stat', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
  check(tiles.length === 7 && tiles.includes(`сабспейсов ${stats.rooms}`) && tiles.some((x) => x.includes('дней на Анти-пустоте')), `the «Статистика» block shows the numbers (${tiles.join(' | ')})`);
  await page.$eval('.pf-block[data-block="stats"]', (e) => e.scrollIntoView({ block: 'center' }));
  await shot('11-01-stats');
  await page.evaluate(() => window.__antiVoid.closeProfile());
}

// ── step 14: the Tab player list ──
if (STEP === null || STEP === 14) {
  log('== step 14: the Tab list');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  await page.evaluate(async () => {
    const b = window.__antiVoid.backend.get();
    await b.createSubspace('Сад e2e', 'e2e_garden', null).catch(() => null);
  });
  await visit('/@e2e_garden');
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `tab_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await ensureMatia(guest, 'Гостья');
  await guest.evaluate(() => window.__antiVoid.requestEnter('@e2e_garden', null));
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  // Pings go round every 3 s.
  await page.bringToFront();
  await page.waitForFunction(() => Object.keys(window.__antiVoid.game.session.client.pings.get()).length >= 2, { timeout: 20000 });

  await page.mouse.click(640, 400);
  await page.keyboard.down('Tab');
  await sleep(400);
  const list = await page.evaluate(() => {
    const el = document.querySelector('.tab-list');
    if (!el) return null;
    const rows = [...el.querySelectorAll('.tab-row')].map((r) => ({
      text: r.innerText.replace(/\s+/g, ' '),
      signs: [...r.querySelectorAll('.tab-sign')].map((s) => s.dataset.kind),
      bars: r.querySelectorAll('.tab-ping i[data-on]').length,
    }));
    return { head: el.querySelector('.tab-list-head').innerText.replace(/\s+/g, ' '), rows };
  });
  check(!!list && list.head.includes('Сад e2e') && list.head.includes('@e2e_garden'), `holding Tab shows the list with the subspace and its @id (${list?.head})`);
  check(list?.rows.length === 2 && list.rows[0].text.includes('@e2e_owner') && list.rows[0].signs.includes('owner'), 'you first, with the owner’s sign');
  check(list?.rows[1]?.text.includes('Гостья') && list.rows[1].text.includes(`@tab_${tag}`) && list.rows[1].signs.length === 0, 'the guest: Матия name and @nick, no sign');
  check(list?.rows.every((r) => r.bars >= 1), `ping bars for both (${list?.rows.map((r) => r.bars)})`);
  await shot('14-01-tab-held');
  await page.keyboard.up('Tab');
  await sleep(300);
  check(!(await page.$('.tab-list')), 'letting go hides it');

  // A click keeps it; a click on a player opens their profile.
  await page.keyboard.down('Tab');
  await sleep(300);
  await page.$eval('.tab-list-head', (e) => e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await page.keyboard.up('Tab');
  await sleep(300);
  check(!!(await page.$('.tab-list[data-pinned]')), 'a click keeps it open after Tab is let go');
  await page.evaluate(() => [...document.querySelectorAll('.tab-row')][1].click());
  const opened = await page.waitForFunction((u) => window.__antiVoid.profile.get()?.username === u, { timeout: 10000 }, `tab_${tag}`).then(() => true, () => false);
  check(opened && !(await page.$('.tab-list')), 'a click on a player opens their profile');
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(400);
  // Esc closes a kept list.
  await page.keyboard.down('Tab');
  await page.$eval('.tab-list-head', (e) => e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await page.keyboard.up('Tab');
  await page.keyboard.press('Escape');
  await sleep(300);
  check(!(await page.$('.tab-list')), 'Esc closes it');
  // In the chat Tab does nothing to the list.
  await page.evaluate(() => window.__antiVoid.game.sendChat('проверка'));
  await guestCtx.close();
  await page.evaluate(() => window.__antiVoid.leaveGame());
}

// ── step 7b: panels — styles, tuning, a 9-slice picture of your own ──
if (STEP === null || STEP === 7.5 || process.env.STEP === '7b') {
  log('== step 7b: panels');
  await signInTest('e2e_owner');
  await ensureMatia(page, 'Тест');
  await page.evaluate(() => window.__antiVoid.openProfile('e2e_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  await clickText('Редактировать');
  await clickText('Плашки', '.pf-bar-tab');
  await page.waitForFunction(() => document.querySelector('.pf-pop-bar .pf-panel-styles'), { timeout: 5000 });
  const panelLook = () => page.$eval('.profile-section.pf-panel', (e) => { const c = getComputedStyle(e); return { radius: c.borderTopLeftRadius, border: c.borderTopWidth, style: c.borderTopStyle, clip: c.clipPath, bg: c.backgroundColor, bimg: c.borderImageSource }; });
  for (const [label, id] of [['Пиксельные', 'pixel'], ['Ретро-окно', 'retro'], ['Тетрадь', 'notebook'], ['Рамка', 'outline'], ['Без плашек', 'none'], ['Современные', 'modern']]) {
    await clickText(label, '.pf-panel-style');
    await sleep(250);
    const look = await panelLook();
    const ok =
      id === 'pixel' ? look.radius === '0px' && look.border === '0px' :
      id === 'retro' ? look.radius === '0px' && look.border === '2px' :
      id === 'notebook' ? parseFloat(look.radius) <= 6 :
      id === 'outline' ? look.bg === 'rgba(0, 0, 0, 0)' && parseFloat(look.border) >= 2 :
      id === 'none' ? look.bg === 'rgba(0, 0, 0, 0)' && look.border === '0px' :
      look.radius === '14px';
    check(ok, `panel style «${label}»`);
    if (id !== 'modern') await shot(`7b-style-${id}`);
  }
  await clickText('Как нарисовать?', '.pf-pop-bar button');
  await page.waitForFunction(() => document.querySelectorAll('.guide .guide-svg').length === 2, { timeout: 5000 });
  check(true, 'the panel frame guide opens with its pictures');
  await shot('7b-guide');
  await page.keyboard.press('Escape');
  await sleep(500);
  check(!(await page.$('.guide')) && !!(await page.$('.pf-pop-bar')), 'Esc closes the guide, the panel stays');
  await clickText('Жёсткая', '.pf-pop-bar button');
  await sleep(200);
  check((await page.$eval('.profile-section.pf-panel', (e) => getComputedStyle(e).boxShadow)).includes('6px 6px'), 'a hard retro shadow');
  // A 9-slice frame of your own (the ring GIF stands in for one).
  await nextFile(page, { name: 'panel.gif', type: 'image/gif', bytes: testGif('ring') });
  await clickText('Выбрать картинку', '.pf-pop-bar button');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.profile-section.pf-panel')).borderImageSource.startsWith('url('), { timeout: 10000 }).catch(() => null);
  check((await panelLook()).bimg.startsWith('url('), 'the panel frame picture goes around every panel (border-image)');
  await setSlider('Толщина рамки', 24);
  await sleep(200);
  check((await panelLook()).border === '24px', 'its thickness follows the slider');
  await shot('7b-nine-slice');
  await page.keyboard.press('Escape');
  await clickText('Сохранить', '.pf-savebar button');
  const savedP = await page.waitForFunction(() => !document.querySelector('.pf-savebar') && document.body.innerText.includes('Профиль сохранён'), { timeout: 20000 }).then(() => true, () => false);
  check(savedP, 'saved with its panels');
  // Back to plain panels for the other steps.
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('e2e_owner');
    await a.saveProfile({ ...v.profile, panels: {} });
  });
}

check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);

// Player profile and one @name space, in the real game with the server edition.
//   npm run build && DATA_DIR=<copy of server-data> PORT=8095 node dist-server/server.mjs
//   BASE=http://localhost:8095/ node e2e/profile.mjs          HEADED=1 to watch, STEP=1 to run one part
import { mkdirSync } from 'node:fs';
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
  await clickText('Демо', '.players button.chip');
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
  await page.evaluate(() => [...document.querySelectorAll('span.user-chip')].find((c) => c.textContent === '@faygooich').click());
  await sleep(400);
  check((await profileOf()) === 'faygooich', 'the owner chip in the public room list opens the owner’s profile');
  check((await screen()) === 'worlds', '…without entering the room');
  await closeProfile();

  await page.evaluate(() => window.__antiVoid.openGuestbook());
  await page.waitForFunction((g) => [...document.querySelectorAll('.user-chip')].some((c) => c.textContent === `@${g}`), { timeout: 15000 }, guestName);
  await shot('4-04-guestbook');
  await page.evaluate((g) => [...document.querySelectorAll('.user-chip')].find((c) => c.textContent === `@${g}`).click(), guestName);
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

// ── step 5: the profile window, name / status / about ──
if (STEP === null || STEP === 5) {
  log('== step 5: the profile window');
  await signIn('demo_owner');
  await ensureMatia(page, 'Демо');
  await page.evaluate(() => window.__antiVoid.openProfile('demo_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  // Start from an empty profile each run.
  await page.evaluate(() => window.__antiVoid.saveProfile({ displayName: '', status: '', about: '' }));
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(400);
  await page.evaluate(() => window.__antiVoid.openProfile('demo_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  check((await text()).includes('Расскажите о себе'), 'an empty own profile invites to tell about yourself');
  await shot('5-01-own-empty');

  await clickText('Редактировать');
  await typeInto('.profile-editor input', 'Хозяйка сада 🌱', 0);
  await typeInto('.profile-editor input', 'делаю сад из пикселей', 1);
  await typeInto('.profile-editor textarea', 'Привет! Я строю комнаты.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Заходите в @demo_owner_space.');
  await sleep(300);
  check((await page.$eval('.profile-name', (e) => e.textContent)) === 'Хозяйка сада 🌱', 'the name changes live while editing');
  await shot('5-02-editing');
  await clickText('Сохранить');
  const saved5 = await page.waitForFunction(() => !document.querySelector('.profile-editor') && document.body.innerText.includes('Профиль сохранён'), { timeout: 10000 }).then(() => true, () => false);
  check(saved5, 'saving says so');

  await visit('/@demo_owner');
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  const t5 = await text();
  check(t5.includes('Хозяйка сада 🌱') && t5.includes('делаю сад из пикселей') && (await page.$eval('.profile-about', (e) => e.textContent)) === ['Привет! Я строю комнаты.', '', 'Заходите в @demo_owner_space.'].join(String.fromCharCode(10)), 'after a reload the profile is as saved, paragraphs kept');
  check(t5.includes('На Анти-пустоте с'), 'it tells since when the player is here');
  await shot('5-03-own-saved');

  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 390, height: 844 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `peek_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await guest.evaluate(() => window.__antiVoid.openProfile('demo_owner'));
  await guest.waitForFunction(() => document.body.innerText.includes('делаю сад из пикселей'), { timeout: 15000 });
  const gt = await guest.evaluate(() => document.body.innerText);
  check(!gt.includes('Редактировать'), 'another player sees it without «Редактировать»');
  await guest.bringToFront();
  await sleep(900);
  await guest.screenshot({ path: `${OUT}/5-04-guest-phone.png` });
  const bad = await guest.evaluate(() => fetch('/api/me/profile', { method: 'PUT', body: '{}' }).then((r) => r.status));
  check(bad === 401, 'saving a profile needs an account');
  await guestCtx.close();
}

/** A small animated GIF (a dot circling on a gradient) as bytes. */
function testGif() {
  const { GIFEncoder, quantize, applyPalette } = gifenc;
  const gif = GIFEncoder();
  const size = 96;
  for (let f = 0; f < 8; f++) {
    const rgba = new Uint8Array(size * size * 4);
    const cx = size / 2 + Math.cos((f / 8) * Math.PI * 2) * 26;
    const cy = size / 2 + Math.sin((f / 8) * Math.PI * 2) * 26;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const dot = (x - cx) ** 2 + (y - cy) ** 2 < 14 ** 2;
        rgba.set(dot ? [255, 214, 90, 255] : [60 + x, 90, 160 + y / 2, 255], i);
      }
    const palette = quantize(rgba, 64);
    gif.writeFrame(applyPalette(rgba, palette), size, size, { palette, delay: 90 });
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
    let blob;
    if (f.bytes) blob = new Blob([new Uint8Array(f.bytes)], { type: f.type });
    else {
      // Drawn here: a frame (a ring with a transparent middle) or a background picture.
      const c = document.createElement('canvas');
      c.width = f.w;
      c.height = f.h;
      const g = c.getContext('2d');
      if (f.draw === 'frame') {
        const grad = g.createLinearGradient(0, 0, f.w, f.h);
        grad.addColorStop(0, '#ffb3d1');
        grad.addColorStop(1, '#8f7bff');
        g.fillStyle = grad;
        g.beginPath();
        g.arc(f.w / 2, f.h / 2, f.w / 2 - 2, 0, Math.PI * 2);
        g.arc(f.w / 2, f.h / 2, f.w / 2 - 22, 0, Math.PI * 2, true);
        g.fill();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          g.fillStyle = '#fff6b0';
          g.beginPath();
          g.arc(f.w / 2 + Math.cos(a) * (f.w / 2 - 12), f.h / 2 + Math.sin(a) * (f.h / 2 - 12), 7, 0, Math.PI * 2);
          g.fill();
        }
      } else {
        for (let y = 0; y < f.h; y += 40)
          for (let x = 0; x < f.w; x += 40) {
            g.fillStyle = `hsl(${(x + y) / 6 + 200}, 60%, ${30 + ((x / 40 + y / 40) % 2) * 8}%)`;
            g.fillRect(x, y, 40, 40);
          }
      }
      blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    }
    window.__nextFile = new File([blob], f.name, { type: f.type });
  }, file);
}
/** Opens a closed section of the profile editor by its title. */
const openEditorSection = (title) =>
  page.evaluate((t) => {
    const b = [...document.querySelectorAll('.profile-editor .section > button')].find((x) => x.textContent.trim().startsWith(t));
    if (b && b.getAttribute('aria-expanded') !== 'true') b.click();
    return !!b;
  }, title);
/** Sets a slider of the editor (by its label) through its number field. */
const setSlider = (label, value) =>
  page.evaluate(
    (l, v) => {
      const field = [...document.querySelectorAll('.profile-editor .slider, .profile-editor label')].find((x) => x.textContent.includes(l));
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

// ── step 6: avatar, frame, background, colours ──
if (STEP === null || STEP === 6) {
  log('== step 6: the look of a profile');
  await signIn('demo_owner');
  await ensureMatia(page, 'Демо');
  // Start from the plain look each run (the text stays).
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    const v = await a.loadProfile('demo_owner');
    await a.saveProfile({ displayName: v.profile.displayName, status: v.profile.status, about: v.profile.about });
  });
  await page.evaluate(() => window.__antiVoid.openProfile('demo_owner'));
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  await clickText('Редактировать');

  await openEditorSection('Аватарка');
  await nextFile(page, { name: 'dot.gif', type: 'image/gif', bytes: testGif() });
  await clickText('Выбрать картинку', '.profile-editor button');
  await page.waitForFunction(() => document.querySelector('.pf-avatar-clip img'), { timeout: 10000 });
  check(true, 'an animated GIF becomes the avatar');
  await clickText('Круг', '.profile-editor button');
  await setSlider('Масштаб', 1.4);
  await setSlider('Сдвиг по горизонтали', 0.3);
  const shape = await page.$eval('.pf-avatar', (e) => e.dataset.shape);
  const transform = await page.$eval('.pf-avatar-clip img', (e) => e.style.transform);
  check(shape === 'circle' && transform.includes('1.4'), 'round, zoomed and moved');

  await openEditorSection('Рамка');
  await nextFile(page, { name: 'frame.png', type: 'image/png', draw: 'frame', w: 256, h: 256 });
  await clickText('Выбрать картинку', '.profile-editor .section[data-open="true"] button');
  await page.waitForFunction(() => document.querySelector('.pf-frame'), { timeout: 10000 });
  await setSlider('Размер рамки', 1.3);
  check((await page.$eval('.pf-frame', (e) => e.style.width)) === '130%', 'a frame sits over it, 1.3× its size');

  await openEditorSection('Цвета');
  await clickText('Ночь', '.pf-palettes button');
  await sleep(300);
  check((await page.$eval('.pf-theme', (e) => getComputedStyle(e).color)) === 'rgb(236, 235, 255)', 'the «Ночь» look recolours the text');
  check(!(await text()).includes('Текст плохо читается'), 'a ready-made look reads well');
  await shot('6-01-night');
  await clickText('Светлая', '.pf-palettes button');
  await page.evaluate(() => {
    const input = [...document.querySelectorAll('.pf-color')].find((x) => x.textContent.includes('Текст')).querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '#eeeeee');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(300);
  check((await text()).includes('Текст плохо читается'), 'pale text on a light panel is warned about');
  await shot('6-02-warning');

  await openEditorSection('Фон');
  await clickText('Картинка', '.profile-editor .segmented button');
  await nextFile(page, { name: 'bg.png', type: 'image/png', draw: 'bg', w: 640, h: 400 });
  await clickText('Выбрать картинку', '.profile-editor .section[data-open="true"] button');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.pf-bg') ?? document.body).backgroundImage.startsWith('url('), { timeout: 10000 });
  await setSlider('Затемнение', 0.35);
  await page.evaluate(() => {
    const input = [...document.querySelectorAll('.pf-color')].find((x) => x.textContent.includes('Текст')).querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '#fff8ec');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const panel = [...document.querySelectorAll('.pf-color')].find((x) => x.textContent.includes('Плашки')).querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(panel, '#1d1a2e');
    panel.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await setSlider('Плотность плашек', 0.6);
  await sleep(400);
  await shot('6-03-editing-picture-bg');
  await clickText('Сохранить');
  const saved = await page.waitForFunction(() => !document.querySelector('.profile-editor') && document.body.innerText.includes('Профиль сохранён'), { timeout: 20000 }).then(() => true, () => false);
  if (!saved) await shot('6-xx-not-saved');
  check(saved, 'saved with its pictures');

  // Another player on a fresh device: the pictures come from the server.
  const guestCtx = await browser.createBrowserContext();
  const guest = await guestCtx.newPage();
  await guest.setViewport({ width: 1280, height: 800 });
  await guest.goto(new URL('/?e2e=1', BASE).toString());
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 60000 });
  await guest.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `look_${tag}`);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await guest.evaluate(() => window.__antiVoid.openProfile('demo_owner'));
  await guest.waitForFunction(() => document.querySelector('.pf-avatar-clip img') && document.querySelector('.pf-frame') && getComputedStyle(document.querySelector('.pf-bg')).backgroundImage.startsWith('url('), { timeout: 20000 });
  check(true, 'another player sees the GIF avatar, the frame and the picture background');
  await guest.bringToFront();
  await sleep(1200);
  await guest.screenshot({ path: `${OUT}/6-04-guest-view.png` });
  await guestCtx.close();

  const bad = await page.evaluate(() => window.__antiVoid.saveProfile({ avatar: { asset: 'f'.repeat(64) } }));
  check(bad === null, 'a profile pointing at a picture nobody uploaded is refused');
}

check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);

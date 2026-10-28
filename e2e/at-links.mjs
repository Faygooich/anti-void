// @names in any text: a player's opens the profile, a subspace's opens a card that asks "go in?".
// Needs a FRESH local server and the dev server pointed at it:
//   PORT=8097 DATA_DIR=<empty dir> node dist-server/server.mjs
//   DEV_API=http://127.0.0.1:8097 node node_modules/vite/bin/vite.js --port 5197 --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ node e2e/at-links.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = process.env.OUT ?? 'e2e/out/at-links';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  log(ok ? 'ok  ' : 'FAIL', what);
  if (!ok) failed += 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
const app = (fn, ...a) => page.evaluate(fn, ...a);
const shot = async (name, el = null) => {
  await sleep(600);
  const path = `${OUT}/${name}.png`;
  if (el) await (await page.$(el)).screenshot({ path });
  else await page.screenshot({ path });
  log('shot', name);
};
const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 40000 }, n);
/** Clicks the @link with this text inside `scope`. */
const clickAt = async (text, scope = 'body') => {
  const ok = await app((t, s) => {
    const el = [...document.querySelectorAll(`${s} .at-link`)].find((e) => e.textContent === t && e.getClientRects().length);
    el?.click();
    return !!el;
  }, text, scope);
  if (!ok) throw new Error(`no link ${text} in ${scope}`);
  await sleep(700);
};
const peek = () => app(() => window.__antiVoid.roomPeek.get());
const dialogText = () => app(() => [...document.querySelectorAll('[role="dialog"]')].map((d) => d.innerText).join('\n'));
const clickButton = async (text) => {
  await app((t) => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.trim() === t)?.click(), text);
  await sleep(700);
};

// ── a player with two subspaces and a profile that names them ──
await page.goto(`${BASE}?e2e=1`);
await waitScreen('auth');
const reg = await app(() => window.__antiVoid.authenticate('register', 'faygooich', 'secret-pass'));
if (reg) await app(() => window.__antiVoid.authenticate('login', 'faygooich', 'secret-pass'));
await waitScreen('home');
await app(async () => {
  const a = window.__antiVoid;
  if (!a.matias.get().length) {
    a.createMatia({ kind: 'home' });
    await new Promise((r) => setTimeout(r, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  }
  const b = a.backend.get();
  for (const [name, handle] of [['Сад', 'garden_x'], ['Луг у реки', 'meadow_x']]) await b.createSubspace(name, handle, null).catch(() => null);
  const v = await a.loadProfile('faygooich');
  await a.saveProfile({ ...v.profile, status: 'Живу в @garden_x, пишите сюда: @faygooich', about: 'Загляните на @meadow_x, там красиво. Почта me@example.com не ссылка.' });
  await a.postHomeGuestbook({ text: 'Привет! Мой сад тут: @garden_x', portrait: null, drawing: null, link: null });
});
await waitScreen('home');

// ── chat ──
await app(() => window.__antiVoid.requestEnter('@garden_x', null));
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(2000);
await app(() => window.__antiVoid.game.sendChat('Заходи в @meadow_x, а это @faygooich. А @nobody_here нет.'));
await page.waitForFunction(() => document.querySelectorAll('.chat .at-link').length >= 3, { timeout: 15000 });
const links = await app(() => [...document.querySelectorAll('.chat .at-link')].map((e) => e.textContent));
check(links.join() === '@meadow_x,@faygooich,@nobody_here', `chat makes three links: ${links.join(' ')}`);
await shot('01-chat', '.chat');
await page.hover('.chat .at-link');
await shot('02-chat-hover', '.chat');

await clickAt('@meadow_x', '.chat');
check((await peek())?.room?.name === 'Луг у реки', 'a subspace @id opens its card');
check((await dialogText()).includes('Зайти в сабспейс?'), '…which asks «Зайти в сабспейс?»');
await shot('03-room-card');
await clickButton('Отмена');
check((await peek()) === null, '«Отмена» closes it');
check(await app(() => window.__antiVoid.currentRoomHandle() === 'garden_x'), '…and you stay where you were');

await clickAt('@faygooich', '.chat');
check(await app(() => window.__antiVoid.profile.get()?.username === 'faygooich'), 'a player @nick opens the profile');
await sleep(1200);
await shot('04-profile');
check(await app(() => document.querySelectorAll('.profile-status .at-link, .profile-about .at-link').length === 3), 'status and «О себе» have their @links (not the e-mail)');

await clickAt('@garden_x', '.profile-status');
check((await dialogText()).includes('Вы уже здесь.'), 'the card of the room you are in says «Вы уже здесь.»');
await shot('05-room-card-here');
await clickButton('Закрыть');
await app(() => window.__antiVoid.closeProfile());
await sleep(600);

await clickAt('@nobody_here', '.chat');
check((await peek()) === null && !(await app(() => window.__antiVoid.profile.get())), 'an unknown @name opens nothing');
await shot('06-unknown-toast');

await clickAt('@meadow_x', '.chat');
await clickButton('Зайти');
await page.waitForFunction(() => window.__antiVoid.currentRoomHandle() === 'meadow_x', { timeout: 30000 });
check(true, '«Зайти» enters the subspace');
await sleep(1500);

// A closed subspace's card (as a stranger sees it).
await app(() => window.__antiVoid.roomPeek.set({ handle: 'secret_den', room: null }));
await shot('07-room-card-closed');
await app(() => window.__antiVoid.roomPeek.set(null));

// ── guestbook on the home screen ──
await app(() => window.__antiVoid.leaveGame());
await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'game', { timeout: 20000 });
await app(() => window.__antiVoid.home());
await waitScreen('home');
await app(() => window.__antiVoid.openGuestbook());
await page.waitForFunction(() => document.querySelector('.gb-text .at-link'), { timeout: 15000 });
await shot('08-guestbook');
await clickAt('@garden_x', '.gb-text');
check((await peek())?.room?.name === 'Сад', 'a guestbook @id opens the card');
await shot('09-guestbook-card');

check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
await browser.close();
log(failed ? `${failed} FAILED` : 'all ok');
process.exit(failed ? 1 : 0);

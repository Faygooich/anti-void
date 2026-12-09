// «Контакты», «Поддержка» and complaints, in the real game against a real server, then the staff's inbox.
// Needs a server with a fresh DATA_DIR (so @faygooich can be registered and is admin by default):
//   npm run build && PORT=8147 DATA_DIR=<empty dir> npm run server
//   BASE=http://127.0.0.1:8147/ node e2e/reports.mjs          HEADED=1 to watch
// Firefox starts slowly here (45-140 s): one browser, one session; the people take turns in it.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8147/';
const OUT = 'e2e/out/reports';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ok', what);
  else {
    failures++;
    log('  FAIL', what);
  }
};

const suffix = Math.random().toString(36).slice(2, 6);
const names = { admin: 'faygooich', bob: `bob${suffix}`, ann: `ann${suffix}`, carl: `carl${suffix}`, mod: `mod${suffix}` };
const PASSWORD = 'secret-pass-1';

// ── the server, over HTTP: accounts, a guestbook entry, a room ──
async function api(token, method, path, body) {
  const res = await fetch(`${BASE}api${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const tokens = {};
const ids = {};
for (const [who, name] of Object.entries(names)) {
  let r = await api(null, 'POST', '/auth/register', { consent: 1, username: name, password: PASSWORD });
  if (r.status !== 200) r = await api(null, 'POST', '/auth/login', { username: name, password: PASSWORD });
  tokens[who] = r.body.token;
  ids[who] = r.body.user.id;
}
check((await api(tokens.admin, 'POST', `/admin/users/${ids.mod}/moderator`, { on: true })).status === 200, 'the admin appoints a moderator');
const handle = `room${suffix}`;
check((await api(tokens.carl, 'POST', '/subspaces', { name: 'Комната Карла', handle, subspace: null })).status === 200, 'carl has a room');
const carlEntry = (await api(tokens.carl, 'POST', '/guestbook', { text: 'плохая запись', portrait: null, drawing: null, link: null })).body.entry;
await api(tokens.bob, 'POST', '/guestbook', { text: 'моя запись', portrait: null, drawing: null, link: null });

// ── the API's own rules ──
log('the API');
check((await api(tokens.bob, 'POST', '/reports', { text: '', ref: { kind: 'support' } })).status === 400, 'an empty note to the support is refused');
check((await api(tokens.bob, 'POST', '/reports', { text: 'x', ref: { kind: 'matia', username: names.bob } })).status === 400, 'no complaint about your own Matia');
check((await api(tokens.bob, 'POST', '/reports', { text: 'x', ref: { kind: 'guestbook', book: 'home', entry: 'nope' } })).status === 404, 'no complaint about an entry that is not there');
check((await api(null, 'POST', '/reports', { text: 'x', ref: { kind: 'support' } })).status === 401, 'a note needs an account');
check((await api(tokens.bob, 'GET', '/admin/reports?group=support&done=0')).status === 403, 'a player cannot read the inbox');
check((await api(tokens.mod, 'GET', '/admin/reports?group=support&done=0')).status === 200, 'a moderator can');

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const waitScreen = (name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
/** Clicks the first element of `selector` whose text is exactly `text`. */
const clickText = async (selector, text) => {
  const ok = await page.evaluate(
    (sel, txt) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === txt);
      el?.click();
      return !!el;
    },
    selector,
    text,
  );
  if (!ok) throw new Error(`no ${selector} "${text}"`);
};
// The topmost window: the profile is a dialog too, and the report window opens over it.
const dialogText = () => page.evaluate(() => [...document.querySelectorAll('.dialog')].at(-1)?.textContent ?? '');
const menuItems = () => page.evaluate(() => [...document.querySelectorAll('.nick-menu-pop [role=menuitem]')].map((e) => e.textContent.trim()));

async function login(who) {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
  const r = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), names[who], PASSWORD);
  if (r) throw new Error(`login ${who}: ${JSON.stringify(r)}`);
  await waitScreen('home');
}
/** A Матия, so that the person can go into a room. */
async function ensureMatia(name) {
  const has = await page.evaluate(() => !!window.__antiVoid.character.get());
  if (has) return;
  await page.evaluate(async (n) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: n }, { kind: 'home' });
  }, name);
}
/** Types into the open report window and sends; the text it ends on. */
async function sendReport(text) {
  await page.waitForSelector('.dialog textarea');
  if (text) await page.type('.dialog textarea', text);
  await clickText('.dialog button', 'Отправить');
  // «Отправлено» or the reason it did not go.
  await page.waitForFunction(() => /Отправлено|в сутки|уже нет|не так/.test([...document.querySelectorAll('.dialog')].at(-1)?.textContent ?? ''), { timeout: 15000 }).catch(() => {});
  return dialogText();
}
const closeDialog = async () => {
  await page.keyboard.press('Escape');
  await sleep(500);
};

try {
  // ── bob: «Контакты» and «Поддержка» ──
  await login('bob');
  await ensureMatia('Боб');
  // The offer of the tutorial comes first: «Нет».
  await page.waitForFunction(() => [...document.querySelectorAll('.dialog button')].some((b) => b.textContent.trim() === 'Нет'), { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
  await sleep(600);
  await page.evaluate(() => {
    window.__opened = [];
    window.open = (url) => void window.__opened.push(url);
  });
  log('«Контакты»');
  const row = await page.evaluate(() => [...document.querySelectorAll('.link-btn')].map((e) => e.textContent.trim()));
  check(row.indexOf('Настройки') >= 0 && row.indexOf('Контакты') === row.indexOf('Настройки') + 1, `«Контакты» stands next to «Настройки»: ${row.join(' | ')}`);
  await clickText('.link-btn', 'Контакты');
  await sleep(400);
  check((await menuItems()).join() === 'Telegram,TikTok,Донат,Поддержка', `the menu lists the three links and «Поддержка»: ${(await menuItems()).join()}`);
  await shot('contacts');
  for (const label of ['Telegram', 'TikTok', 'Донат']) {
    await clickText('.nick-menu-pop [role=menuitem]', label);
    await sleep(300);
    if (label !== 'Донат') {
      await clickText('.link-btn', 'Контакты');
      await sleep(300);
    }
  }
  const opened = await page.evaluate(() => window.__opened);
  check(opened.join() === 'https://t.me/cereteel,https://www.tiktok.com/@anti_void.ru/,https://boosty.to/fagooich/donate', `the links open: ${opened.join()}`);

  log('«Поддержка»');
  await clickText('.link-btn', 'Контакты');
  await sleep(400);
  check((await menuItems()).includes('Поддержка'), `«Поддержка» is in «Контакты»: ${(await menuItems()).join()}`);
  await clickText('.nick-menu-pop [role=menuitem]', 'Поддержка');
  await sleep(500);
  await shot('support-dialog');
  check(await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Отправить')?.disabled), 'an empty note cannot be sent');
  check((await sendReport('Не работает кнопка один')).includes('Отправлено'), 'a note goes');
  await closeDialog();
  for (const n of ['два', 'три']) {
    await clickText('.link-btn', 'Контакты');
    await sleep(300);
    await clickText('.nick-menu-pop [role=menuitem]', 'Поддержка');
    await sleep(400);
    check((await sendReport(`Не работает кнопка ${n}`)).includes('Отправлено'), `note ${n} goes`);
    await closeDialog();
  }
  await clickText('.link-btn', 'Контакты');
  await sleep(300);
  await clickText('.nick-menu-pop [role=menuitem]', 'Поддержка');
  await sleep(400);
  const fourth = await sendReport('четвёртая');
  check(fourth.includes('три в сутки') && !fourth.includes('Отправлено'), 'the fourth note of the day is turned away');
  await shot('support-limit');
  await closeDialog();

  // ── bob: complaints about a Матия and a guestbook entry ──
  log('complaints');
  await page.evaluate((u) => window.__antiVoid.openProfile(u), names.carl);
  await page.waitForSelector('.profile-actions');
  await sleep(500);
  check(await page.evaluate(() => [...document.querySelectorAll('.profile-actions button')].some((b) => b.textContent.includes('Пожаловаться'))), 'another player\'s profile has the flag');
  await shot('profile-flag');
  await clickText('.profile-actions button', 'Пожаловаться');
  await sleep(500);
  check((await dialogText()).includes(`Матия игрока @${names.carl}`), 'the window says whose Матия it is');
  check((await sendReport('Картинка не для детей')).includes('Отправлено'), 'a complaint about a Матия goes');
  await closeDialog();
  await page.evaluate((u) => window.__antiVoid.openProfile(u), names.bob);
  await sleep(800);
  check(!(await page.evaluate(() => [...document.querySelectorAll('.profile-actions button')].some((b) => b.textContent.includes('Пожаловаться')))), 'your own profile has no flag');
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(500);

  await page.evaluate(() => window.__antiVoid.openGuestbook());
  await page.waitForSelector('.gb-entry');
  await sleep(800);
  const flags = await page.evaluate(() => [...document.querySelectorAll('.gb-entry')].map((e) => ({ text: e.querySelector('.gb-text')?.textContent, flag: !!e.querySelector('.report-flag') })));
  check(flags.find((f) => f.text === 'плохая запись')?.flag === true && flags.find((f) => f.text === 'моя запись')?.flag === false, `the flag is on another's entry only: ${JSON.stringify(flags)}`);
  await shot('guestbook-flag');
  await page.evaluate(() => [...document.querySelectorAll('.gb-entry')].find((e) => e.querySelector('.gb-text')?.textContent === 'плохая запись').querySelector('.report-flag').click());
  await sleep(500);
  check((await sendReport('Грубость')).includes('Отправлено'), 'a complaint about an entry goes');
  await closeDialog();
  await page.evaluate(() => window.__antiVoid.home());
  await waitScreen('home');

  // ── bob in carl's room: a chat line, then the room itself (his third complaint, then the limit) ──
  await page.evaluate((h) => window.__antiVoid.requestEnter(`@${h}`, null), handle);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(1500);
  await page.evaluate((c, u, bobId) => {
    window.__antiVoid.game.pushChat({ id: 'x1', kind: 'chat', name: 'Карл', username: u, authorId: c, text: 'плохое слово', at: Date.now() });
    window.__antiVoid.game.pushChat({ id: 'x2', kind: 'chat', name: 'Боб', username: u.replace('carl', 'bob'), authorId: bobId, text: 'моё слово', at: Date.now() });
  }, ids.carl, names.carl, ids.bob);
  await sleep(500);
  await page.hover('.chat-line:not(.chat-system)');
  await shot('chat-flag');
  const chatFlags = await page.evaluate(() => [...document.querySelectorAll('.chat-line')].filter((l) => l.querySelector('.chat-flag')).map((l) => l.textContent));
  check(chatFlags.length === 1 && chatFlags[0].includes('плохое слово'), `the flag is on another's line only: ${JSON.stringify(chatFlags)}`);
  await page.evaluate(() => document.querySelector('.chat-flag').click());
  await sleep(500);
  check((await sendReport('Мат')).includes('Отправлено'), 'a complaint about a chat line goes');
  await closeDialog();

  await clickText('button', 'Меню');
  await sleep(500);
  check(await page.evaluate(() => [...document.querySelectorAll('.menu-pop button')].some((b) => b.textContent.trim() === 'Пожаловаться')), 'the room\'s menu has «Пожаловаться»');
  await shot('room-menu');
  await clickText('.menu-pop button', 'Пожаловаться');
  await sleep(500);
  const limited = await sendReport('Плохая комната');
  check(limited.includes('три в сутки') && !limited.includes('Отправлено'), 'the fourth complaint of the day is turned away');
  await closeDialog();
  await page.evaluate(() => window.__antiVoid.leaveGame());
  await sleep(800);
  await page.evaluate(() => window.__antiVoid.home());
  await waitScreen('home');

  // ── ann: the same room, a complaint of her own ──
  await page.evaluate(() => window.__antiVoid.logout());
  await login('ann');
  await ensureMatia('Анна');
  await page.evaluate((h) => window.__antiVoid.requestEnter(`@${h}`, null), handle);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(1500);
  await clickText('button', 'Меню');
  await sleep(500);
  await clickText('.menu-pop button', 'Пожаловаться');
  await sleep(500);
  check((await dialogText()).includes(`Сабспейс: @${handle}`), 'the window names the room');
  check((await sendReport('Нехорошая комната')).includes('Отправлено'), 'a complaint about a subspace goes');
  await closeDialog();
  await page.evaluate(() => window.__antiVoid.leaveGame());
  await sleep(800);
  await page.evaluate(() => window.__antiVoid.home());
  await waitScreen('home');

  // ── the admin reads the inbox ──
  log('the inbox');
  await page.evaluate(() => window.__antiVoid.logout());
  await login('admin');
  await clickText('.link-btn', 'Админка');
  await waitScreen('admin');
  await sleep(1200);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.segmented button, [role=tab]')].map((b) => b.textContent.trim()));
  check(tabs.some((t) => t === 'Поддержка · 3') && tabs.some((t) => t === 'Жалобы · 4'), `the tabs count what waits: ${tabs.join(' | ')}`);
  await clickText('.segmented button, [role=tab]', 'Поддержка · 3');
  await sleep(1000);
  await shot('admin-support');
  const notes = await page.evaluate(() => [...document.querySelectorAll('.world-row')].map((r) => r.textContent));
  check(notes.length === 3 && notes.every((n) => n.includes(`от @${names.bob}`)), 'three notes from bob');
  await clickText('.world-row button', 'Разобрано');
  await sleep(900);
  check((await page.evaluate(() => document.querySelectorAll('.world-row').length)) === 2, 'a dealt-with note leaves the list');

  await clickText('.segmented button, [role=tab]', 'Жалобы · 4');
  await sleep(1000);
  await shot('admin-complaints');
  const rows = await page.evaluate(() => [...document.querySelectorAll('.world-row')].map((r) => r.textContent));
  check(rows.length === 4, `four complaints: ${rows.length}`);
  check(rows.some((r) => r.includes('Запись в гостевой на главной') && r.includes('плохая запись')), 'the guestbook entry is shown with its text');
  check(rows.some((r) => r.includes('Сообщение в чате') && r.includes('плохое слово')), 'the chat line is shown with its text');
  check(rows.some((r) => r.includes('Матия') && r.includes(`@${names.carl}`)), 'the Матия is shown');
  check(rows.some((r) => r.includes('Сабспейс «Комната Карла»')), 'the subspace is shown');

  // Remove the entry from the complaint.
  await clickText('.world-row button', 'Убрать запись');
  await sleep(900);
  const book = await api(null, 'GET', '/guestbook?limit=20');
  check(!book.body.entries.some((e) => e.id === carlEntry.id), 'the entry is gone from the guestbook');
  // Ban the author from the complaint about the chat line.
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.world-row')].find((r) => r.textContent.includes('Сообщение в чате'));
    [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Заблокировать').click();
  });
  await sleep(600);
  await shot('admin-ban');
  check((await dialogText()).includes(`@${names.carl}`), 'the ban window names the author');
  await clickText('.dialog button', 'Заблокировать');
  await sleep(900);
  const login2 = await api(null, 'POST', '/auth/login', { username: names.carl, password: PASSWORD });
  check(login2.status === 403, 'the author is banned');

  // The moderator sees the same inbox.
  const asMod = await api(tokens.mod, 'GET', '/admin/reports?group=complaints&done=0');
  check(asMod.body.reports.length === 4, 'the moderator sees the complaints too');
  check((await api(tokens.mod, 'POST', `/admin/reports/${asMod.body.reports[0].id}/done`, { done: true })).status === 200, 'and can close one');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
} catch (err) {
  failures++;
  log('ERROR', err.stack ?? err);
  await shot('error').catch(() => {});
} finally {
  await browser.close().catch(() => {});
}
log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);

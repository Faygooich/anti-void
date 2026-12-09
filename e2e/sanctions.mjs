// Step 2 of the moderation rework: warnings, mutes, shut things, forced renames, resets, and the
// appeal of a ban. Real server, real game; the staff acts over HTTP, the players are in a browser.
// Needs a server with a fresh DATA_DIR (so @faygooich can be registered and is admin by default):
//   npm run build && PORT=8152 DATA_DIR=<empty dir> npm run server
//   BASE=http://127.0.0.1:8152/ node e2e/sanctions.mjs          HEADED=1 to watch
// Firefox starts slowly here (45-140 s): one browser, one session; the people take turns in it.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8152/';
const OUT = 'e2e/out/sanctions';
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
const names = { admin: 'faygooich', bob: `bob${suffix}`, ann: `ann${suffix}`, carl: `carl${suffix}`, dan: `dan${suffix}`, mod: `mod${suffix}` };
const PASSWORD = 'secret-pass-1';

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
const act = (who, target, what, body) => api(tokens[who], 'POST', `/admin/users/${ids[target]}/${what}`, body);

// ── the rules, over HTTP ──
log('the API');
check((await api(tokens.admin, 'POST', `/admin/users/${ids.mod}/moderator`, { on: true })).status === 200, 'the admin appoints a moderator');
check((await api(tokens.mod, 'GET', '/me')).body.user.perms.includes('punish'), 'the ready set holds «punish»');
check((await api(tokens.bob, 'POST', `/admin/users/${ids.ann}/warn`, { reason: 'x' })).status === 403, 'a player cannot warn');
check((await act('mod', 'bob', 'warn', { reason: '' })).status === 400, 'a warning needs a reason');
check((await act('mod', 'admin', 'warn', { reason: 'x' })).status === 403, 'the admin cannot be touched');

check((await act('mod', 'dan', 'mute', { reason: 'спам', minutes: 7 })).status === 400, 'a term outside the list is refused');
check((await act('mod', 'dan', 'restrict', { kind: 'mute', reason: 'x', minutes: 10 })).status === 400, 'a mute is not a «restrict»');
check((await act('mod', 'dan', 'mute', { reason: 'спам', minutes: 10 })).status === 200, 'the moderator mutes dan for 10 minutes');
const danList = (await api(tokens.admin, 'GET', '/admin/users?q=dan')).body.users.find((u) => u.id === ids.dan);
check(danList?.sanctions?.[0]?.kind === 'mute' && danList.sanctions[0].reason === 'спам', 'the player list shows the mute with its reason');
let logEntries = (await api(tokens.admin, 'GET', '/admin/log')).body.log;
const muteEntry = logEntries.find((e) => e.action === 'mute');
check(muteEntry?.undoable, 'the mute is in the log, undoable');
check((await api(tokens.admin, 'POST', `/admin/log/${muteEntry.id}/undo`, {})).status === 200, 'the admin undoes it');
check((await api(tokens.admin, 'GET', '/admin/users?q=dan')).body.users.find((u) => u.id === ids.dan).sanctions.length === 0, 'the mute is gone');

// A shut guestbook, drawings, nick.
check((await act('mod', 'dan', 'restrict', { kind: 'guestbook', reason: 'грубость', minutes: 60 })).status === 200, 'dan\'s guestbook is shut');
let g = await api(tokens.dan, 'POST', '/guestbook', { text: 'привет', portrait: null, drawing: null, link: null });
check(g.status === 403 && g.body.error === 'sanctioned' && g.body.reason === 'грубость' && g.body.until > Date.now(), `dan is turned away with the reason: ${g.status} ${JSON.stringify(g.body)}`);
check((await api(tokens.dan, 'GET', '/me/notices')).body.staff.some((n) => n.kind === 'sanction' && n.detail.startsWith('guestbook|')), 'and he is told at once what is shut');
check((await act('mod', 'dan', 'unrestrict', { kind: 'guestbook' })).status === 200, 'lifted');
check((await api(tokens.dan, 'POST', '/guestbook', { text: 'привет', portrait: null, drawing: null, link: null })).status === 200, 'dan writes again');
check((await act('mod', 'dan', 'restrict', { kind: 'drawings', reason: 'рисунки', minutes: 60 })).status === 200, 'drawings shut');
check((await api(tokens.dan, 'PUT', '/me/stickers', { add: [] })).body.error === 'sanctioned', 'no stickers');
check((await act('mod', 'dan', 'restrict', { kind: 'nick', reason: 'ник', minutes: 60 })).status === 200, 'the nick shut');
check((await api(tokens.dan, 'POST', '/me/username', { username: `dan2${suffix}`, password: PASSWORD })).body.error === 'sanctioned', 'no rename');

// A reset, with the way back.
check((await act('mod', 'ann', 'reset', { what: 'avatar', reason: 'не то' })).status === 200, 'ann\'s avatar is reset');
check((await act('mod', 'ann', 'reset', { what: 'matia', reason: 'имя' })).status === 404, 'a Матия reset needs a Матия');
logEntries = (await api(tokens.admin, 'GET', '/admin/log')).body.log;
const resetEntry = logEntries.find((e) => e.action === 'reset');
check(resetEntry?.undoable, 'the profile reset can be taken back from the log');
check((await api(tokens.admin, 'POST', `/admin/log/${resetEntry.id}/undo`, {})).status === 200, 'taken back');

// The appeal of a ban: once.
check((await act('mod', 'carl', 'ban', { reason: 'ошибся', minutes: 60, ip: false })).status === 200, 'carl is banned');
check((await api(null, 'POST', '/auth/appeal', { username: names.carl, password: 'wrong-pass', text: 'пожалуйста' })).status === 401, 'an appeal needs the password');
check((await api(null, 'POST', '/auth/appeal', { username: names.bob, password: PASSWORD, text: 'я не забанен' })).status === 400, 'no appeal without a ban');
check((await api(null, 'POST', '/auth/appeal', { username: names.carl, password: PASSWORD, text: 'это ошибка' })).status === 200, 'carl appeals');
check((await api(null, 'POST', '/auth/appeal', { username: names.carl, password: PASSWORD, text: 'ещё раз' })).status === 409, 'the second appeal of the same ban is refused');
const inbox = (await api(tokens.admin, 'GET', '/admin/reports?group=support&done=0')).body.reports;
check(inbox.some((r) => r.text.startsWith('[Обжалование бана: ошибся]') && r.from.id === ids.carl), 'it lands in the support marked as an appeal');

// The ladder hint: four warnings, then a 10 minute mute.
log('the ladder');
let hist = (await api(tokens.mod, 'GET', `/admin/users/${ids.dan}/history`)).body;
check(hist.marks.length === 2 && hist.next.kind === 'warn', `dan has two marks (the lifted mute does not count): ${hist.marks.length}, next ${hist.next.kind}`);
check((await api(tokens.bob, 'GET', `/admin/users/${ids.dan}/history`)).status === 403, 'a player cannot read it');
await act('mod', 'dan', 'warn', { reason: 'раз' });
await act('mod', 'dan', 'warn', { reason: 'два' });
hist = (await api(tokens.mod, 'GET', `/admin/users/${ids.dan}/history`)).body;
check(hist.marks.length === 4 && hist.next.kind === 'mute' && hist.next.minutes === 10, `four marks: next is a 10 minute mute (${JSON.stringify(hist.next)})`);
check(hist.marks[0].kind === 'warn' && hist.marks.some((m) => m.kind === 'restrict'), 'the marks name their kinds');

// ── the screens ──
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
/** The text of the open window that matches, once it is there. */
const waitDialog = async (re, timeout = 15000) => {
  await page.waitForFunction((src) => [...document.querySelectorAll('.dialog')].some((d) => new RegExp(src).test(d.textContent)), { timeout }, re.source).catch(() => {});
  return page.evaluate((src) => [...document.querySelectorAll('.dialog')].find((d) => new RegExp(src).test(d.textContent))?.textContent ?? '', re.source);
};
/** Presses «Понял» in the window that has that text. */
const gotIt = (re) => page.evaluate((src) => [...document.querySelectorAll('.dialog')].find((d) => new RegExp(src).test(d.textContent))?.querySelectorAll('button').forEach((b) => b.textContent.trim() === 'Понял' && b.click()), re.source);
const dialogText = () => page.evaluate(() => [...document.querySelectorAll('.dialog')].at(-1)?.textContent ?? '');
async function login(who, name = names[who]) {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
  const r = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, PASSWORD);
  if (r) throw new Error(`login ${who}: ${JSON.stringify(r)}`);
  await waitScreen('home');
}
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
const dismissTutorial = async () => {
  await page.waitForFunction(() => [...document.querySelectorAll('.dialog button')].some((b) => b.textContent.trim() === 'Нет'), { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
  await sleep(600);
};
const enterRoom = async (handle) => {
  await page.evaluate((h) => window.__antiVoid.requestEnter(`@${h}`, null), handle);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(1500);
};
const chatLines = () => page.evaluate(() => [...document.querySelectorAll('.chat-line')].map((l) => l.textContent));

const handle = `room${suffix}`;
await api(tokens.dan, 'POST', '/subspaces', { name: 'Комната', handle, subspace: null });

try {
  log('bob: a warning, at once and live');
  await act('mod', 'bob', 'warn', { reason: 'Не груби в гостевой' });
  await login('bob');
  await ensureMatia('Боб');
  const warning = await waitDialog(/Предупреждение/);
  check(warning.includes('Предупреждение') && warning.includes('Не груби в гостевой'), `a warning window with the reason: ${warning.slice(0, 80)}`);
  await shot('warning');
  await gotIt(/Предупреждение/);
  await sleep(600);
  check((await api(tokens.bob, 'GET', '/me/notices')).body.staff.length === 0, 'after «Понял» it does not come back');
  await dismissTutorial();

  log('bob: muted in a room');
  await act('mod', 'bob', 'mute', { reason: 'Спам', minutes: 60 });
  await enterRoom(handle);
  await page.evaluate(() => window.__antiVoid.game.sendChat('привет всем'));
  await sleep(1500);
  const lines = await chatLines();
  check(lines.some((l) => l.includes('Чат закрыт ещё') && l.includes('Спам')), `a line says for how long and why: ${lines.join(' | ')}`);
  check(!lines.some((l) => l.includes('привет всем')), 'the message did not reach the chat');
  await shot('muted-chat');
  // A warning while he is inside is pushed, not waited for.
  await act('mod', 'bob', 'warn', { reason: 'Живое предупреждение' });
  check((await waitDialog(/Живое предупреждение/)).includes('Живое предупреждение'), 'a warning reaches him in the room without waiting');
  await gotIt(/Живое предупреждение/);
  await sleep(500);
  await page.evaluate(() => window.__antiVoid.leaveGame());
  await sleep(800);

  log('ann: the name taken away');
  await page.evaluate(() => window.__antiVoid.logout());
  await login('ann');
  await ensureMatia('Анна');
  await dismissTutorial();
  // The reset of her avatar from above waits for her too.
  check((await waitDialog(/Модерация сбросила/)).includes('Аватар'), 'the earlier reset is told to her');
  await gotIt(/Модерация сбросила/);
  await sleep(500);
  await enterRoom(handle);
  await act('mod', 'ann', 'rename', { reason: 'Плохой ник' });
  const renamed = await waitDialog(/Тебе сменили ник/);
  check(renamed.includes('Тебе сменили ник') && renamed.includes('Плохой ник') && /@player/.test(renamed), `the window tells the new name and why: ${renamed.slice(0, 90)}`);
  await shot('renamed');
  await gotIt(/Тебе сменили ник/);
  check((await waitDialog(/Выбери новый ник/)).includes('Выбери новый ник'), 'then the window that asks for a new name');
  await shot('forced-name');
  const taken = names.bob;
  await page.type('.dialog input', taken);
  await clickText('.dialog button', 'Готово');
  await sleep(1000);
  check((await dialogText()).includes('Выбери новый ник'), 'a taken name does not let him on');
  await page.evaluate(() => (document.querySelector('.dialog input').value = ''));
  const fresh = `new${suffix}`;
  await page.click('.dialog input', { clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.type('.dialog input', fresh);
  await clickText('.dialog button', 'Готово');
  await sleep(1200);
  check((await api(tokens.ann, 'GET', '/me/notices')).body.mustRename === false && (await api(tokens.ann, 'GET', '/me/notices')).body.username === fresh, 'a free name is taken and the demand is gone');
  await page.evaluate(() => window.__antiVoid.leaveGame());
  await sleep(800);

  log('carl: the ban screen and its appeal');
  await api(tokens.admin, 'POST', `/admin/users/${ids.carl}/unban`, {});
  await act('mod', 'carl', 'ban', { reason: 'Повторный бан', minutes: 60, ip: false });
  await page.evaluate(() => window.__antiVoid.logout());
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
  await page.type('input[autocomplete=username]', names.carl);
  await page.type('input[type=password]', PASSWORD);
  await page.keyboard.press('Enter');
  await sleep(1500);
  const banText = await page.evaluate(() => document.querySelector('.card')?.textContent ?? '');
  check(banText.includes('Повторный бан') && banText.includes('Обжаловать'), `the ban screen shows the reason and «Обжаловать»: ${banText.slice(0, 120)}`);
  await shot('ban-screen');
  await clickText('.card button', 'Обжаловать');
  await sleep(500);
  await page.type('.dialog textarea', 'Это была ошибка, прошу снять бан');
  await clickText('.dialog button', 'Отправить');
  await sleep(1200);
  check((await dialogText()).includes('Письмо ушло'), 'the appeal goes');
  await shot('appeal-sent');
  await clickText('.dialog button', 'Закрыть');
  await sleep(400);
  await clickText('.card button', 'Обжаловать');
  await sleep(400);
  await page.type('.dialog textarea', 'ещё раз');
  await clickText('.dialog button', 'Отправить');
  await sleep(1200);
  check((await dialogText()).includes('уже обжаловал'), 'the second try is told no');

  log('the staff window');
  await page.evaluate(() => window.__antiVoid.logout());
  await login('admin');
  await clickText('.link-btn', 'Админка');
  await waitScreen('admin');
  await sleep(1500);
  await page.evaluate((n) => [...document.querySelectorAll('.world-row')].find((r) => r.textContent.includes(n))?.querySelectorAll('button').forEach((b) => b.textContent.trim() === 'Наказать' && b.click()), names.dan);
  await sleep(1500);
  const punish = await dialogText();
  check(punish.includes('Следующая ступень: мьют на 10 минут') && punish.includes('Предупреждение') && punish.includes('Это только подсказка'), `the window shows the hint and the marks: ${punish.slice(0, 160)}`);
  await shot('punish-dialog');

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

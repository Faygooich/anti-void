// Step 1 of the moderation rework: the staff's rights as switches, the action log with undo, and
// the streamer mode. Real server, real game.
// Needs a server with a fresh DATA_DIR (so @faygooich can be registered and is admin by default):
//   npm run build && PORT=8151 DATA_DIR=<empty dir> npm run server
//   BASE=http://127.0.0.1:8151/ node e2e/staff-perms.mjs          HEADED=1 to watch
// Firefox starts slowly here (45-140 s): one browser, one session; the people take turns in it.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8151/';
const OUT = 'e2e/out/staff-perms';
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
const names = { admin: 'faygooich', bob: `bob${suffix}`, carl: `carl${suffix}`, mod: `mod${suffix}` };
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

// ── the rights, over HTTP ──
log('the API');
check((await api(tokens.admin, 'POST', `/admin/users/${ids.mod}/moderator`, { on: true })).status === 200, 'the admin appoints a moderator');
const me = (await api(tokens.mod, 'GET', '/me')).body.user;
check(me.perms?.includes('ban') && !me.perms.includes('deleteSubspace'), `a moderator starts on the ready set: ${me.perms}`);
check((await api(tokens.admin, 'GET', '/me')).body.user.perms.length === 9, 'the admin has all nine');
check((await api(tokens.bob, 'GET', '/me')).body.user.perms === undefined, 'a player has none');

check((await api(tokens.mod, 'GET', '/admin/users?q=')).status === 200, 'the moderator sees the player list');
check((await api(tokens.mod, 'GET', '/admin/staff')).status === 403, 'the staff list is for the admin only');
check((await api(tokens.mod, 'GET', '/admin/log')).status === 403, 'the log is for the admin only');
check((await api(tokens.mod, 'POST', `/admin/users/${ids.mod}/perms`, { perms: [] })).status === 403, 'a moderator cannot edit rights');

// Switch off banning and the list; the moderator is then refused at the server.
check((await api(tokens.admin, 'POST', `/admin/users/${ids.mod}/perms`, { perms: ['kick', 'reportsView'] })).status === 200, 'the admin sets the switches');
check((await api(tokens.mod, 'POST', `/admin/users/${ids.carl}/ban`, { reason: 'x', minutes: 5, ip: false })).status === 403, 'no ban without the switch');
check((await api(tokens.mod, 'GET', '/admin/users?q=')).status === 403, 'no player list without the switch');
check((await api(tokens.mod, 'GET', '/admin/reports?group=complaints&done=0')).status === 200, 'complaints are still open');
check((await api(tokens.mod, 'GET', '/admin/reports?group=support&done=0')).status === 403, 'support is closed');
check((await api(tokens.mod, 'GET', '/me')).body.user.perms.join() === 'kick,reportsView', 'the player sees only the switches left');
check((await api(tokens.admin, 'POST', `/admin/users/${ids.mod}/perms`, { perms: ['nope'] })).status === 400, 'an unknown switch is refused');

// The ready set back, ban + unban + log + undo.
check((await api(tokens.admin, 'POST', `/admin/users/${ids.mod}/perms`, { perms: null })).status === 200, 'back to the ready set');
check((await api(tokens.mod, 'POST', `/admin/users/${ids.carl}/ban`, { reason: 'проверка', minutes: 5, ip: false })).status === 200, 'the moderator bans');
let log1 = (await api(tokens.admin, 'GET', '/admin/log')).body.log;
const banEntry = log1.find((e) => e.action === 'ban' && e.target === `@${names.carl}`);
check(banEntry?.staffName === names.mod && banEntry.undoable, 'the ban is in the log, undoable');
check((await api(null, 'POST', '/auth/login', { username: names.carl, password: PASSWORD })).status === 403, 'carl is banned');
check((await api(tokens.admin, 'POST', `/admin/log/${banEntry.id}/undo`, {})).status === 200, 'the admin undoes it from the log');
check((await api(null, 'POST', '/auth/login', { username: names.carl, password: PASSWORD })).status === 200, 'carl can log in again');
check((await api(tokens.admin, 'POST', `/admin/log/${banEntry.id}/undo`, {})).status === 404, 'it cannot be undone twice');
log1 = (await api(tokens.admin, 'GET', '/admin/log')).body.log;
check(log1.find((e) => e.id === banEntry.id)?.undoneAt != null, 'the entry says undone');
check((await api(tokens.admin, 'GET', '/admin/staff')).body.staff.some((m) => m.id === ids.mod), 'the staff list names the moderator');
// Deleting a subspace needs its own switch, which the ready set leaves out.
const handle = `room${suffix}`;
const carlToken = (await api(null, 'POST', '/auth/login', { username: names.carl, password: PASSWORD })).body.token;
const made = await api(carlToken, 'POST', '/subspaces', { name: 'Комната', handle, subspace: null });
check(made.status === 200, 'carl has a room');
const roomId = made.body.subspace?.id;
check((await api(tokens.mod, 'DELETE', `/subspaces/${roomId}`)).status === 403, 'the ready set cannot delete a subspace');
await api(tokens.admin, 'POST', `/admin/users/${ids.mod}/perms`, { perms: ['deleteSubspace'] });
check((await api(tokens.mod, 'DELETE', `/subspaces/${roomId}`)).status === 200, 'with the switch it can');
check((await api(tokens.admin, 'GET', '/admin/log')).body.log.some((e) => e.action === 'deleteSubspace' && e.target === `@${handle}`), 'and the log has it');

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
const tabs = () => page.evaluate(() => [...document.querySelectorAll('.segmented button, [role=tab]')].map((b) => b.textContent.trim().replace(/ · \d+$/, '')));
async function login(who) {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
  const r = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), names[who], PASSWORD);
  if (r) throw new Error(`login ${who}: ${JSON.stringify(r)}`);
  await waitScreen('home');
}
const homeLinks = () => page.evaluate(() => [...document.querySelectorAll('.link-btn')].map((b) => b.textContent.trim()));

try {
  log('the moderator, with fewer switches');
  await api(tokens.admin, 'POST', `/admin/users/${ids.mod}/perms`, { perms: ['reportsView'] });
  await login('mod');
  await clickText('.link-btn', 'Админка');
  await waitScreen('admin');
  await sleep(1200);
  const modTabs = await tabs();
  check(modTabs.join() === 'Жалобы', `only the complaints tab: ${modTabs.join()}`);
  await shot('moderator-narrow');
  await page.evaluate(() => window.__antiVoid.home());
  await waitScreen('home');

  log('the admin: staff and log');
  await page.evaluate(() => window.__antiVoid.logout());
  await login('admin');
  await clickText('.link-btn', 'Админка');
  await waitScreen('admin');
  await sleep(1000);
  const adminTabs = await tabs();
  check(adminTabs.includes('Сотрудники') && adminTabs.includes('Журнал'), `the admin has Сотрудники and Журнал: ${adminTabs.join()}`);
  await clickText('.segmented button, [role=tab]', 'Сотрудники');
  await sleep(1000);
  await shot('staff');
  const staffText = await page.evaluate(() => document.querySelector('.world-list')?.textContent ?? '');
  check(staffText.includes(names.mod) && staffText.includes('Банить и разбанивать'), 'the moderator is listed with the switches');
  // Flip "Банить" on from the screen.
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('.world-row label, .world-row .toggle, .world-row button')].find((e) => e.textContent.includes('Банить и разбанивать'));
    t?.click();
  });
  await sleep(1000);
  check((await api(tokens.mod, 'GET', '/me')).body.user.perms.includes('ban'), 'the switch reached the server');
  await clickText('.segmented button, [role=tab]', 'Журнал');
  await sleep(1000);
  await shot('log');
  const logText = await page.evaluate(() => document.querySelector('.world-list')?.textContent ?? '');
  check(logText.includes('поменял права') && logText.includes('забанил') && logText.includes('отменено'), 'the log tells what happened, incl. the undone ban');

  log('the streamer mode');
  await page.evaluate(() => window.__antiVoid.home());
  await waitScreen('home');
  // The toggle is in «Настройки» with a confirmation.
  await clickText('.link-btn', 'Настройки');
  await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll('.dialog label, .dialog .toggle')].find((e) => e.textContent.includes('Режим стримера'))?.click());
  await sleep(500);
  await shot('streamer-ask');
  await clickText('.dialog button', 'Включить');
  await sleep(500);
  await page.keyboard.press('Escape');
  await sleep(500);
  const links = await homeLinks();
  check(!links.includes('Админка'), `the Админка link is gone: ${links.join()}`);
  await page.evaluate(() => window.__antiVoid.openAdmin?.());
  await sleep(500);
  check((await page.evaluate(() => window.__antiVoid.screen.get().name)) === 'home', 'openAdmin does nothing while the mode is on');
  await shot('streamer-home');
  // Off again, with the confirmation.
  await clickText('.link-btn', 'Настройки');
  await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll('.dialog label, .dialog .toggle')].find((e) => e.textContent.includes('Режим стримера'))?.click());
  await sleep(500);
  await clickText('.dialog button', 'Выключить');
  await sleep(500);
  await page.keyboard.press('Escape');
  await sleep(500);
  check((await homeLinks()).includes('Админка'), 'the link is back after turning it off');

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

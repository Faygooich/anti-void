// The whole way of an admin's notification: posted in the admin's «Уведомления» tab, seen by the
// right players on the home screen, taken down. Needs a server whose ADMINS has the admin's name:
//   BASE=http://localhost:8099/ ADMIN=ntcboss node e2e/notices-live.mjs      HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8099/';
const ADMIN = process.env.ADMIN ?? 'ntcboss';
const OUT = 'e2e/out/notices-live';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c, w) => (c ? log('  ok', w) : (failures++, log('  FAIL', w)));
const PASS = 'secret-pass-123';

const account = async (name) => {
  let r = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password: PASS }) });
  if (!r.ok) r = await fetch(`${BASE}api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: PASS }) });
  return r.json();
};
const boss = await account(ADMIN);
const player = `ntc_${Math.random().toString(36).slice(2, 7)}`;
const other = `ntc_${Math.random().toString(36).slice(2, 7)}`;
const ps = await account(player);
const os = await account(other);
check(!!boss.token && !!ps.token && !!os.token, 'accounts');
const api = (s, path, init = {}) => fetch(`${BASE}api${path}`, { ...init, headers: { authorization: `Bearer ${s.token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

check((await api(ps, '/admin/notifications', { method: 'POST', body: JSON.stringify({ text: 'x', audience: 'all', hours: 1, dismissOnRead: false }) })).status === 403, 'a player may not post');

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 860 });
const URL_ = `${BASE}?e2e=1`;

const fail = async (e) => {
  log('state:', await page.evaluate(() => window.__antiVoid && [window.__antiVoid.screen.get().name, !!window.__antiVoid.backend.get()]).catch(() => null));
  await page.screenshot({ path: `${OUT}/0-fail.png` });
  throw e;
};

const signIn = async (name, tutorial = 'done') => {
  await page.goto(URL_);
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  await page.evaluate(async () => {
    if (window.__antiVoid.backend.get()) await window.__antiVoid.logout();
    localStorage.clear();
  });
  await page.goto(URL_);
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) === 'auth') {
    await page.type('input[autocomplete="username"]', name);
    await page.type('input[type="password"]', PASS);
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(() => window.__antiVoid?.backend.get() && !['boot', 'connecting', 'auth'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 }).catch(fail);
  await page.evaluate((tut) => localStorage.setItem(`anti-void.tutorial.${window.__antiVoid.backend.get().account.id}`, tut), tutorial);
  await page.goto(URL_);
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 }).catch(fail);
  await sleep(1500);
};
const clickText = (sel, text) => page.evaluate((s, t) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t).click(), sel, text);

// The admin posts one to everyone from the tab.
await signIn(ADMIN);
check(!(await page.$('.notice-circle')), 'no notifications - no circle');
await page.evaluate(() => window.__antiVoid.openAdmin());
await page.waitForFunction(() => [...document.querySelectorAll('.segmented button')].some((b) => b.textContent === 'Уведомления'), { timeout: 20000 }).catch(fail);
await clickText('.segmented button', 'Уведомления');
await page.waitForSelector('textarea');
await page.type('textarea', 'Завтра в 18:00 перезапуск, новости в t.me/antivoid_game');
const pickIn = async (fieldText, option) => {
  await page.evaluate((f) => [...document.querySelectorAll('label.field')].find((l) => l.textContent.startsWith(f)).querySelector('.dd-btn').click(), fieldText);
  await sleep(300);
  await clickText('.dd-pop [role="option"]', option);
  await sleep(200);
};
await pickIn('Срок', '3 дня');
await clickText('button', 'Опубликовать');
await page.waitForFunction(() => document.querySelectorAll('.admin-notice').length === 1, { timeout: 10000 }).catch(fail);
// And one to a single player, gone once read.
await page.type('textarea', `Только тебе, @${player}`);
await pickIn('Кому', 'Одному игроку');
await sleep(200);
await page.type('input.input[placeholder="@nick"]', player);
await page.evaluate(() => [...document.querySelectorAll('label')].find((l) => l.textContent.includes('Пропадает после прочтения')).click());
await clickText('button', 'Опубликовать');
await page.waitForFunction(() => document.querySelectorAll('.admin-notice').length === 2, { timeout: 10000 }).catch(fail);
await sleep(400);
await page.screenshot({ path: `${OUT}/1-admin-tab.png` });
const hs = await page.evaluate(() => [document.querySelector('label.field .dd-btn').getBoundingClientRect().height, document.querySelector('input[placeholder="@nick"]').getBoundingClientRect().height]);
check(Math.abs(hs[0] - hs[1]) < 1, `the nick field is as tall as the lists beside it (${hs})`);
const rows = await page.evaluate(() => [...document.querySelectorAll('.admin-notice')].map((r) => r.textContent));
log(JSON.stringify(rows));
check(rows.some((r) => r.includes(`@${player}`) && r.includes('до прочтения')), 'the tab lists whom and «до прочтения»');
check(rows.some((r) => r.includes('Всем') && r.includes('ещё 3 дн')), 'the tab lists «Всем» and the time left');

// The player sees both; the other player only the one to everyone.
await signIn(player);
await page.waitForSelector('.notice-circle', { timeout: 15000 }).catch(fail);
log('player sees:', await page.evaluate(() => [document.querySelector('.notice-count')?.textContent, window.__antiVoid.backend.get().account.username]));
check((await page.$eval('.notice-count', (e) => e.textContent)) === '2', 'the player has 2 unread');
await page.click('.notice-circle');
await sleep(700);
const texts = await page.evaluate(() => [...document.querySelectorAll('.notice-row .notice-text')].map((e) => e.textContent));
log(JSON.stringify(texts));
check(texts.length === 2 && texts[0].startsWith('Только тебе'), 'newest first, both there');
await page.mouse.move(1000, 700);
await page.screenshot({ path: `${OUT}/2-player-list.png`, clip: { x: 0, y: 0, width: 420, height: 380 } });
await page.keyboard.press('Escape');
await sleep(600);
check((await page.$$('.notice-row')).length === 0 && !(await page.$('.notice-count')), 'closed and all read');
await page.reload();
await page.waitForSelector('.notice-circle', { timeout: 30000 });
await page.click('.notice-circle');
await sleep(600);
check((await page.$$('.notice-row')).length === 1, 'the read-once one is gone after reading');

await signIn(other);
await page.waitForSelector('.notice-circle', { timeout: 15000 }).catch(fail);
check((await page.$eval('.notice-count', (e) => e.textContent)) === '1', 'the other player has only the one to everyone');

// The admin takes the one to everyone down: the other player's circle goes.
const live = await (await api(boss, '/admin/notifications')).json();
const toAll = live.notices.find((n) => n.audience === 'all');
check((await api(boss, `/admin/notifications/${toAll.id}`, { method: 'DELETE' })).ok, 'taken down');
await page.reload();
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await sleep(1500);
check(!(await page.$('.notice-circle')), 'no circle once nothing is up');

// By time played and tutorial: a fresh player is in neither.
await api(boss, '/admin/notifications', { method: 'POST', body: JSON.stringify({ text: 'ветеранам', audience: 'played', minHours: 1, hours: 1, dismissOnRead: false }) });
await api(boss, '/admin/notifications', { method: 'POST', body: JSON.stringify({ text: 'прошли', audience: 'tutorial', hours: 1, dismissOnRead: false }) });
check((await (await api(os, '/notifications')).json()).notices.length === 0, 'a fresh player gets neither «played» nor «tutorial»');
await api(os, '/tutorial/done', { method: 'POST' });
const after = (await (await api(os, '/notifications')).json()).notices.map((n) => n.text);
check(after.length === 1 && after[0] === 'прошли', 'after the tutorial: the «tutorial» one');
for (const n of (await (await api(boss, '/admin/notifications')).json()).notices) await api(boss, `/admin/notifications/${n.id}`, { method: 'DELETE' });

await browser.close();
process.exit(failures ? 1 : 0);

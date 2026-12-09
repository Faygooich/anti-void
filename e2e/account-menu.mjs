// «Аккаунт» in the look of the new menus, «Мне есть 14 / мне есть 18», «Удалить аккаунт» and 18+ rooms,
// in the real game against a local server that serves the built game:
//   npx vite build && npm run build:server
//   PORT=8097 DATA_DIR=<dir> STATIC_DIR=dist ADMINS=boss node dist-server/server.mjs
//   BASE=http://127.0.0.1:8097/ node e2e/account-menu.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8097/';
const API = process.env.API ?? BASE.replace(/\/$/, '');
const OUT = process.env.OUT ?? 'e2e/out/account-menu';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  log(ok ? 'ok  ' : 'FAIL', what);
};
const api = async (method, path, token, body) => {
  const res = await fetch(`${API}/api${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

const tag = Math.random().toString(36).slice(2, 6);
const name = `acct_${tag}`;
const password = 'Secret-pass-24';
// An account from before the age was asked: registered without it.
const reg = await api('POST', '/auth/register', null, { consent: 1, username: name, password });
check(reg.status === 200 && reg.body.user.age === null, `an account without an age: ${reg.status} age=${reg.body.user?.age}`);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: false,
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const errors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 1280, height: 860 });
  await page.goto(`${BASE}?e2e=1&askAge=1`, { waitUntil: 'domcontentloaded', timeout: 180000 }).catch((e) => log('goto:', e.message));
  await sleep(2000);
  await page.waitForFunction(() => !!window.__antiVoid && !!document.querySelector('input[autocomplete="username"]'), { timeout: 120000 });
  const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 40000 }, n);
  const shot = (file) => page.screenshot({ path: `${OUT}/${file}.png` });
  const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel);
  const clickText = (sel, label) =>
    page.evaluate(
      (s, l) => {
        const el = [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === l);
        el?.click();
        return !!el;
      },
      sel,
      label,
    );

  // ── the registration form asks the age ──
  await clickText('button', 'Регистрация');
  await sleep(500);
  const regForm = await page.evaluate(() => ({ pick: !!document.querySelector('.age-pick'), options: [...document.querySelectorAll('.age-pick button')].map((b) => b.textContent.trim()) }));
  check(regForm.pick && regForm.options.join('|') === 'Мне есть 14|Мне есть 18', `the registration form has the age: ${JSON.stringify(regForm)}`);
  await shot('01-register');
  await clickText('button', 'Вход');
  await sleep(300);

  // ── an old account is asked once on the home screen ──
  const r = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, password);
  log('login', JSON.stringify(r));
  await waitScreen('home');
  // «Показать туториал?» comes first: the age waits its turn and is asked once that is answered.
  await page.waitForSelector('.tut-invite', { timeout: 20000 });
  await sleep(1500);
  check(!(await page.$('.age-ask')), 'the age is not asked over «Показать туториал?»');
  await clickText('.tut-invite button', 'Нет');
  await page.waitForSelector('.age-ask', { timeout: 20000 });
  await sleep(700);
  await shot('02-age-ask');
  check((await text('.age-ask h2')) === 'Сколько тебе лет?', 'the home screen asks the age');
  await clickText('.age-ask .age-pick button', 'Мне есть 18');
  await sleep(300);
  await clickText('.age-ask button', 'Сохранить');
  await page.waitForFunction(() => !document.querySelector('.age-ask'), { timeout: 15000 });
  const me = await api('GET', '/me', reg.body.token);
  check(me.body.user.age === 18, `the server keeps the age: ${me.body.user?.age}`);

  // ── «Аккаунт»: the new shell and its tabs ──
  await page.evaluate(() => window.__antiVoid.openAccount());
  await waitScreen('account');
  await sleep(900);
  await shot('03-account-main');
  const shell = await page.evaluate(() => ({
    card: !!document.querySelector('.screen.subs-screen > .card.worlds.acct'),
    back: document.querySelector('.subs-top button')?.textContent.trim(),
    title: document.querySelector('.subs-top h2')?.textContent.trim(),
    who: document.querySelector('.acct-who')?.textContent.trim(),
    tabs: [...document.querySelectorAll('.subs-tabs .subs-tab')].map((b) => b.textContent.trim()),
    line: !!document.querySelector('.subs-tab[aria-pressed="true"] .subs-tab-line path'),
    age: document.querySelector('.acct-pane .age-pick button[aria-pressed="true"]')?.textContent.trim(),
  }));
  check(shell.card && shell.back === 'Назад' && shell.title === 'Аккаунт', `the shell of the new menus: ${JSON.stringify(shell)}`);
  check(shell.tabs.join('|') === 'Общее|Пароль|Имя|Удаление' && shell.line, 'four tabs, the chosen one under a pen line');
  check(shell.who === `@${name}` && shell.age === 'Мне есть 18', `the name and the age saved: ${shell.who}, ${shell.age}`);
  for (const [i, tab] of ['password', 'name', 'delete'].entries()) {
    await page.click(`.subs-tab[data-tab="${tab}"]`);
    await sleep(500);
    await shot(`0${4 + i}-account-${tab}`);
  }
  const fits = await page.evaluate(() => {
    const c = document.querySelector('.card.acct').getBoundingClientRect();
    return c.left >= 0 && c.right <= innerWidth && c.width <= 560;
  });
  check(fits, 'the window is narrow and inside the screen');

  // ── a phone ──
  await page.setViewport({ width: 390, height: 780 });
  await page.click('.subs-tab[data-tab="main"]');
  await sleep(600);
  await shot('07-account-phone');
  const phone = await page.evaluate(() => ({ w: document.querySelector('.card.acct').getBoundingClientRect().width, scroll: document.documentElement.scrollWidth, inner: innerWidth }));
  check(phone.scroll <= phone.inner + 1, `a phone: nothing runs off to the side (${JSON.stringify(phone)})`);
  await page.setViewport({ width: 1280, height: 860 });

  // ── «Удалить аккаунт» ──
  await page.click('.subs-tab[data-tab="delete"]');
  await sleep(400);
  const before = await page.evaluate(() => [...document.querySelectorAll('.acct-pane button')].find((b) => b.textContent.trim() === 'Удалить аккаунт')?.disabled);
  check(before === true, 'without the password the button waits');
  await page.type('.acct-pane input[type="password"]', password);
  await sleep(200);
  await clickText('.acct-pane button', 'Удалить аккаунт');
  await page.waitForSelector('[data-act="delete-account"]', { timeout: 10000 });
  await sleep(500);
  await shot('08-delete-confirm');
  await page.click('[data-act="delete-account"]');
  await waitScreen('auth');
  await sleep(600);
  await shot('09-deleted-toast');
  const toast = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent.trim()));
  check(toast.some((t) => t.startsWith('Аккаунт будет удалён через 30 дней')), `signed out with the word about the 30 days: ${JSON.stringify(toast)}`);
  check((await api('GET', '/me', reg.body.token)).status === 401, 'the old session is gone');

  // ── signing in again takes it back ──
  const back = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, password);
  log('login again', JSON.stringify(back));
  await waitScreen('home');
  await sleep(600);
  const toast2 = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent.trim()));
  check(toast2.some((t) => t.startsWith('Удаление аккаунта отменено')), `signing in keeps the account: ${JSON.stringify(toast2)}`);
  await shot('10-restored');

  // ── an 18+ room: its owner marks it in the settings; a younger account does not see it ──
  const handle = `club_${tag}`;
  const token2 = (await api('POST', '/auth/login', null, { username: name, password })).body.token;
  const made = await api('POST', '/subspaces', token2, { name: 'Клуб', handle, subspace: null });
  check(made.status === 200, `a subspace to mark: ${made.status}`);
  // A Матия first: nobody goes into a room without one.
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    if (a.character.get()) return;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Клуб' }, { kind: 'home' });
  });
  await sleep(800);
  await page.evaluate((h) => void window.__antiVoid.requestEnter(h, null), handle).catch(() => undefined);
  const inRoom = await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game', { timeout: 60000 }).then(() => true, () => false);
  check(inRoom, 'the owner enters the room (protocol 14, the new settings)');
  if (inRoom) {
    await sleep(3000);
    // The room's menu and its settings window: the 18+ switch is there for the owner.
    await clickText('.hud-br button', 'Меню');
    await sleep(700);
    const opened = await clickText('button', 'Настройки сабспейса');
    await sleep(900);
    const toggle = await page.evaluate(() => {
      const label = [...document.querySelectorAll('label.toggle')].find((l) => l.textContent.includes('Сабспейс 18+'));
      const input = label?.querySelector('input');
      if (input) input.click();
      return { opened: !!label, note: label?.nextElementSibling?.textContent ?? null };
    });
    log('settings window', JSON.stringify({ opened, ...toggle }));
    if (toggle.opened) {
      await sleep(900);
      await shot('11-room-18');
    } else {
      await page.evaluate(() => window.__antiVoid.screen.get().session.client.updateSettings({ adult: true }));
    }
    await page.evaluate(() => window.__antiVoid.screen.get().session.client.updateSettings({ access: 'public' }));
    await sleep(1200);
    const marked = await page.evaluate(() => window.__antiVoid.screen.get().session.client.settings.get()?.adult);
    check(marked === true, `the owner marks the room 18+${toggle.opened ? ' with the switch in its settings' : ' (through the client)'}`);
  }
  const young = await api('POST', '/auth/register', null, { consent: 1, username: `kid_${tag}`, password, age: 14 });
  const list = await api('GET', '/subspaces', young.body.token);
  const sees = (list.body.public ?? []).some((s) => s.handle === handle);
  check(inRoom && !sees, `an account of 14 does not see the 18+ room in the list (${sees})`);
  const grown = await api('POST', '/auth/register', null, { consent: 1, username: `big_${tag}`, password, age: 18 });
  const seesIt = ((await api('GET', '/subspaces', grown.body.token)).body.public ?? []).some((s) => s.handle === handle);
  check(seesIt, `an account of 18 sees it (${seesIt})`);

  check(errors.length === 0, `no page errors: ${errors.slice(0, 3).join(' | ') || 'none'}`);
} finally {
  await browser.close().catch(() => undefined);
}
log(failed ? `${failed} check(s) FAILED` : 'all checks passed');
process.exit(failed ? 1 : 0);

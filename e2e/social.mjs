// Accounts, admin, hospitality, chat and guestbooks — the social layer of the server edition, in
// real Firefox with separate browser contexts (= separate people). Needs a server with a fresh
// DATA_DIR (so @faygooich can be registered and is admin by default):
//   npm run build && PORT=8090 DATA_DIR=<empty dir> npm run server
//   node e2e/social.mjs                                  BASE, HEADED=1
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8090/';
const OUT = 'e2e/out';
mkdirSync(OUT, { recursive: true });
const url = () => `${BASE}?e2e=1`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

async function newPage(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => log(`[${name}] PAGEERROR`, e.message));
  page.__name = name;
  return page;
}

const waitScreen = (page, name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const waitText = (page, text, timeout = 20000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
const waitGame = async (page) => {
  await waitScreen(page, 'game', 40000);
  await sleep(1500);
};

async function clickText(page, text, selector = 'button') {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 20000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(250);
}

async function typeInto(page, labelText, value) {
  await page.evaluate((l) => {
    const label = [...document.querySelectorAll('label.field')].find((e) => e.querySelector('span')?.textContent.trim() === l);
    const el = label.querySelector('input, textarea');
    el.focus();
    el.select?.();
  }, labelText);
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type(value);
  await sleep(150);
}

/** Registers through the controller and makes a quick Матия with that name. */
async function signUp(page, username, matia) {
  await page.goto(url());
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  if (!matia) return;
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
}

const bubbles = (p) => p.evaluate(() => [...document.querySelectorAll('.bubble')].map((b) => b.textContent));

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 5);

  log('== admin, owner and guest sign up');
  const admin = await newPage('admin');
  await signUp(admin, 'faygooich', null);
  check(await admin.evaluate(() => document.body.innerText.includes('Админка')), 'the admin link is shown to @faygooich');
  const owner = await newPage('owner');
  await signUp(owner, `host_${sfx}`, 'Хозяйка');
  const guest = await newPage('guest');
  await signUp(guest, `guest_${sfx}`, 'Гостья');
  check(!(await guest.evaluate(() => document.body.innerText.includes('Админка'))), 'and not to anyone else');

  await owner.evaluate(() => window.__antiVoid.createSubspace('Дом', `dom_${Math.random().toString(36).slice(2, 6)}`, null));
  await waitGame(owner);
  const handle = await owner.evaluate(() => window.__antiVoid.screen.get().session.client.room.get().handle);

  log('== hospitality off: closed while the owner is away');
  await clickText(owner, 'Меню');
  await clickText(owner, 'Настройки сабспейса');
  await clickText(owner, 'Постоянная гостеприимность', 'label.toggle');
  await clickText(owner, 'Гостевая книга включена', 'label.toggle');
  await sleep(600);
  const st = await owner.evaluate(() => window.__antiVoid.screen.get().session.client.settings.get());
  check(!st.openWhenAway && st.guestbookEnabled, 'hospitality off, guestbook on');
  await clickText(owner, 'Поставить книгу в комнату');
  await sleep(1000);
  await owner.evaluate(() => window.__antiVoid.leaveGame());
  await waitScreen(owner, 'worlds');

  await guest.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
  await guest.waitForFunction(() => window.__antiVoid.screen.get().error === 'join_ownerAway', { timeout: 20000 });
  check(true, 'the guest is told the owner is away');
  await owner.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
  await waitGame(owner);
  await guest.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
  await waitGame(guest);
  check(true, 'the guest gets in once the owner is home');

  log('== chat: "/" to type, Enter to send');
  await guest.bringToFront();
  await guest.keyboard.press('/');
  await sleep(300);
  await guest.keyboard.type('Привет, хозяйка!');
  await guest.keyboard.press('Enter');
  await sleep(900);
  const ownerLog = await owner.evaluate(() => document.querySelector('.chat-log')?.innerText ?? '');
  check(ownerLog.includes('Гостья: Привет, хозяйка!'), 'the owner reads it in the chat window');
  check((await bubbles(owner)).includes('Привет, хозяйка!'), 'and sees it as a bubble over the guest');
  check(/зашёл/.test(ownerLog), 'a system line says the guest joined');
  await owner.screenshot({ path: `${OUT}/12-chat.png` });

  log('== the guestbook object: walk up, press E, sign');
  await guest.evaluate(() => {
    const app = window.__antiVoid;
    const book = app.screen.get().session.client.state.subspace.objects.find((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
    app.game.teleport(book.position.x + 0.7, book.position.z + 0.7);
  });
  await sleep(400);
  await guest.keyboard.press('KeyE');
  await waitText(guest, 'Оставить запись');
  await guest.type('.dialog textarea', 'Очень уютно, спасибо!');
  await clickText(guest, 'Оставить запись');
  await waitText(guest, 'Спасибо! Запись в книге.', 30000);
  await guest.screenshot({ path: `${OUT}/10-guestbook.png` });
  const entries = await owner.evaluate(async () => {
    const c = window.__antiVoid.screen.get().session.client;
    const got = new Promise((res) => {
      const off = c.events.on('guestbook', (g) => {
        off();
        res(g.entries);
      });
    });
    c.openGuestbook();
    return (await got).map((e) => ({ text: e.text, portrait: !!e.portrait, name: e.matiaName }));
  });
  check(entries.length === 1 && entries[0].text === 'Очень уютно, спасибо!' && entries[0].portrait && entries[0].name === 'Гостья', `an entry with the Матия's portrait (${JSON.stringify(entries)})`);
  await guest.keyboard.press('Escape');

  log('== the guestbook on the main page');
  await guest.evaluate(() => window.__antiVoid.leaveGame());
  await waitScreen(guest, 'worlds');
  await guest.evaluate(() => window.__antiVoid.openGuestbook());
  await waitText(guest, 'Оставьте след');
  await guest.type('textarea', 'Первая запись на главной');
  await clickText(guest, 'Оставить запись');
  await waitText(guest, 'Спасибо! Запись в книге.', 30000);
  await guest.evaluate(() => window.__antiVoid.home());
  await waitText(guest, 'Первая запись на главной');
  check(true, 'the main page previews the latest guestbook entries');

  log('== account: new password (other devices signed out), new username');
  const other = await newPage('guest-2');
  await other.goto(url());
  await waitScreen(other, 'auth');
  await other.evaluate((u) => window.__antiVoid.authenticate('login', u, 'secret-pass'), `guest_${sfx}`);
  await waitScreen(other, 'home');
  await guest.evaluate(() => window.__antiVoid.openAccount());
  await typeInto(guest, 'Текущий пароль', 'secret-pass');
  await typeInto(guest, 'Новый пароль', 'new-pass-1');
  await typeInto(guest, 'Пароль ещё раз', 'new-pass-1');
  await clickText(guest, 'Сменить пароль', '.btn-primary');
  await waitText(guest, 'Пароль изменён');
  await other.evaluate(() => window.__antiVoid.refreshSubspaces());
  const signedOut = await other.waitForFunction(() => window.__antiVoid.screen.get().name === 'auth', { timeout: 5000 }).then(() => true, () => false);
  check(signedOut, 'the other device was signed out');
  await other.close();
  const renamed = `gost_${sfx}2`;
  const renameError = await guest.evaluate((n) => window.__antiVoid.changeUsername(n, 'new-pass-1'), renamed);
  check(renameError === null, `renamed to @${renamed}`);
  await guest.evaluate(() => window.__antiVoid.logout());
  await waitScreen(guest, 'auth');
  const relog = await guest.evaluate((n) => window.__antiVoid.authenticate('login', n, 'new-pass-1'), renamed);
  check(relog === null, 'signs in with the new name and password');

  log('== admin bans the guest for a day');
  await admin.bringToFront();
  await admin.evaluate(() => window.__antiVoid.openAdmin());
  await admin.waitForSelector('input.input');
  await admin.type('input.input', renamed);
  await sleep(900);
  await clickText(admin, 'Заблокировать');
  await typeInto(admin, 'Причина', 'спам');
  await admin.evaluate(() => {
    const s = document.querySelector('.dialog select');
    s.value = 'd';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(200);
  await clickText(admin, 'Заблокировать', '.dialog button');
  await sleep(1000);
  await admin.screenshot({ path: `${OUT}/11-admin.png` });
  await guest.evaluate(() => window.__antiVoid.refreshSubspaces());
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'auth', { timeout: 10000 });
  const refused = await guest.evaluate((n) => window.__antiVoid.authenticate('login', n, 'new-pass-1'), renamed);
  check(
    refused?.error === 'auth_accountBanned' && refused.ban?.reason === 'спам' && refused.ban.until > Date.now() + 23 * 3600e3,
    `the banned account can't sign in, and sees why and until when (${JSON.stringify(refused)})`,
  );
}

try {
  await scenario();
} catch (err) {
  failures++;
  log('FAILED:', err.message);
  for (const ctx of browser.browserContexts()) for (const p of await ctx.pages()) if (p.__name) await p.screenshot({ path: `${OUT}/fail-${p.__name}.png` }).catch(() => undefined);
}
await browser.close();
log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);

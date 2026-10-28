// The password meter on «Регистрация» and in «Аккаунт», and the password hint at login: screenshots
// of each state, and the server refusing a weak password or a hint holding the password.
// Needs the local server and the dev server pointed at it:
//   PORT=8091 DATA_DIR=<dir> npm run server
//   DEV_API=http://127.0.0.1:8091 npx vite --port 5197 --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ node e2e/password-meter.mjs          HEADED=1 to watch, PHONE=1 for a phone
// GIF=1 also films the typing; then: python e2e/frames2gif.py e2e/out/password-meter
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = process.env.OUT ?? 'e2e/out/password-meter';
const PHONE = process.env.PHONE === '1';
const ONLY = process.env.ONLY ?? 'meter,hint';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  log(ok ? 'ok  ' : 'FAIL', what);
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
await page.setViewport(PHONE ? { width: 844, height: 390 } : { width: 1280, height: 800 });

const tag = Math.random().toString(36).slice(2, 6);
const shot = async (name, wait = 600) => {
  await sleep(wait);
  await page.screenshot({ path: `${OUT}/${PHONE ? 'phone-' : ''}${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button, label') => {
  const ok = await page.evaluate(
    (t, sel) => {
      const els = [...document.querySelectorAll(sel)].filter((e) => e.textContent.trim() === t && !e.disabled && e.getClientRects().length);
      const el = sel.includes('btn') ? els.at(-1) : els[0];
      if (!el) return false;
      el.click();
      return true;
    },
    text,
    selector,
  );
  if (!ok) throw new Error(`no button "${text}"`);
  await sleep(350);
};
/** Clears the n-th input matching `sel` and types `text` into it like a person. */
const typeInto = async (sel, text, n = 0) => {
  const els = await page.$$(sel);
  const el = els[n];
  await el.click();
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  if (text) await el.type(text, { delay: 25 });
};
/** Whether the form's own button (the last one with this text, not the tab above) is off. */
const buttonOff = (text) => page.evaluate((t) => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === t).at(-1)?.disabled ?? null, text);
const meterText = () => page.evaluate(() => [...document.querySelectorAll('.pw-meter-label')].map((e) => e.textContent.trim()));
/**
 * GIF=1: films `sel` (its box) while `fn` runs, frame by frame with their times, into
 * OUT/frames/<name>/; tools in e2e/frames2gif.py turn them into OUT/<name>.gif.
 */
const film = async (name, sel, fn, pad = 8) => {
  if (process.env.GIF !== '1') return fn();
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const clip = await page.evaluate((s, p) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: Math.floor(r.x) - p, y: Math.max(0, Math.floor(r.y) - p), width: Math.ceil(r.width) + 2 * p, height: Math.ceil(r.height) + 2 * p };
  }, sel, pad);
  const times = [];
  let on = true;
  const loop = (async () => {
    while (on) {
      const t = Date.now();
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png`, clip });
      times.push(t);
    }
  })();
  await fn();
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
};
const waitScreen = (n, timeout = 40000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => !!document.querySelector('input[autocomplete="username"]'), { timeout: 90000 });
log('auth screen');
const name = `pw_${tag}`;

if (ONLY.includes('meter')) {
  await clickText('Регистрация');
  await typeInto('input[autocomplete="username"]', name);
  await shot('1-register-empty');
  // Typed by hand: red, then yellow at 8, green at 12, and back down with Backspace.
  await film('register', '.card', async () => {
    await sleep(500);
    await page.click('input[type="password"]');
    await page.keyboard.type('kotik-v-shlyape', { delay: 170 });
    await sleep(900);
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press('Backspace');
      await sleep(170);
    }
    await sleep(1000);
  });
  await typeInto('input[type="password"]', 'abc12', 0);
  check((await meterText())[0] === 'Слабый', 'abc12 is «Слабый»');
  check((await buttonOff('Регистрация')) === true, 'a weak password cannot register');
  await shot('2-register-weak');
  await typeInto('input[type="password"]', 'secret-pass', 0);
  check((await meterText())[0] === 'Средний', 'secret-pass is «Средний»');
  await shot('3-register-medium');
  await typeInto('input[type="password"]', 'Secret-pass-24', 0);
  check((await meterText())[0] === 'Надёжный', 'Secret-pass-24 is «Надёжный»');
  await typeInto('input[type="password"]', 'Secret-pass-24', 1);
  await shot('4-register-strong');

  // The server refuses a weak password even past the form.
  const weak = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'abcdefgh'), `${name}w`);
  check(weak?.error === 'auth_weakPassword', `server refuses a weak password (${JSON.stringify(weak)})`);

  await clickText('Регистрация', 'button.btn');
  await waitScreen('home');
  log('registered', name);
  await page.evaluate(() => window.__antiVoid.openAccount());
  await waitScreen('account');
  await typeInto('input[autocomplete="current-password"]', 'Secret-pass-24', 0);
  await typeInto('input[autocomplete="new-password"]', 'qwerty123', 0);
  check((await buttonOff('Сменить пароль')) === true, 'a weak new password cannot be set in «Аккаунт»');
  await shot('5-account-weak');
  await typeInto('input[autocomplete="new-password"]', 'kotik-v-shlyape', 0);
  await shot('6-account-strong');
  await typeInto('input[autocomplete="new-password"]', '', 0);
  await film('account', '.card section', async () => {
    await sleep(500);
    await page.click('input[autocomplete="new-password"]');
    await page.keyboard.type('qwerty123', { delay: 170 });
    await sleep(900);
    await page.keyboard.type('-Kot', { delay: 170 });
    await sleep(1200);
  });
}

if (ONLY.includes('hint')) {
  // Still in «Аккаунт» as the player registered above (password Secret-pass-24).
  const hintInput = 'input[maxlength="60"]';
  const notes = () => page.evaluate(() => [...document.querySelectorAll('.note')].map((e) => e.textContent.trim()).join(' | '));
  await typeInto(hintInput, 'пароль: «Secret-pass-24»');
  await clickText('Сохранить');
  await sleep(800);
  check((await notes()).includes('В подсказке сам пароль'), `a hint holding the password is refused (${await notes()})`);
  await shot('7-account-hint-refused');
  await film('account-hint', '.card section:nth-of-type(2)', async () => {
    await sleep(400);
    await typeInto(hintInput, '');
    await page.keyboard.type('кот в шляпе и год, когда мы переехали', { delay: 70 });
    await sleep(500);
    await clickText('Сохранить');
    await sleep(1400);
  });
  check((await notes()).includes('Подсказка сохранена'), 'the hint is saved');
  await shot('8-account-hint-saved');

  await page.evaluate(() => window.__antiVoid.logout());
  await page.waitForFunction(() => !!document.querySelector('input[autocomplete="username"]'), { timeout: 40000 });
  await clickText('Войти');
  const askVisible = () => page.evaluate(() => !!document.querySelector('.pw-hint-ask'));
  await typeInto('input[autocomplete="username"]', `nobody_${tag}`);
  await sleep(1200);
  check(!(await askVisible()), 'no «Подсказка?» for a name without a hint');
  await film('login-hint', '.card', async () => {
    await typeInto('input[autocomplete="username"]', '');
    await sleep(300);
    await page.keyboard.type(name, { delay: 110 });
    await page.waitForSelector('.pw-hint-ask', { timeout: 5000 });
    await sleep(900);
    await page.click('.pw-hint-ask');
    await sleep(1600);
  }, 40);
  check(await askVisible() === false && (await page.evaluate(() => document.querySelector('.pw-hint')?.textContent)) === 'Подсказка: кот в шляпе и год, когда мы переехали', 'the hint shows on «Подсказка?»');
  await shot('9-login-hint');
  await typeInto('input[type="password"]', 'Secret-pass-24');
  await clickText('Войти', 'button.btn');
  await waitScreen('home');
  check(true, 'logs in after reading the hint');
}

check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
await browser.close();
log(failed ? `${failed} FAILED` : 'all ok');
process.exit(failed ? 1 : 0);

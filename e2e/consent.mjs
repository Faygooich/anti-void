// «Правила» + «Согласие» (model/consent.ts) in the real game against a local server that serves the built game:
//   npx vite build --outDir <dir>/dist && esbuild server/index.ts … (npm run build:server)
//   PORT=8153 DATA_DIR=<data> STATIC_DIR=<dir>/dist NODE_ENV=production node dist-server/server.mjs
//   BASE=http://127.0.0.1:8153/ DB=<data>/anti-void.db node e2e/consent.mjs
// 1. Registration: the button waits for both ticks, the underlined words open the texts and leave the tick alone.
// 2. An account from before (its consent set back to 0 in the database): the consent window instead of the menu,
//    nothing else until «Принимаю», then on to the menu as usual.
import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8153/';
const API = BASE.replace(/\/$/, '');
const DB = process.env.DB;
const OUT = process.env.OUT ?? 'e2e/out/consent';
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
const fresh = `new_${tag}`;
const old = `old_${tag}`;
const password = 'Secret-pass-24';

// The account from before the consent: made with it, then set back to none, as every account on the live site is.
const reg = await api('POST', '/auth/register', null, { consent: 1, username: old, password, age: 14 });
check(reg.status === 200, `old account made: ${reg.status}`);
const db = new DatabaseSync(DB);
db.prepare('UPDATE users SET consent_version = 0, consent_ms = NULL WHERE username = ?').run(old);
db.close();
check((await api('GET', '/matias', reg.body.token)).body.error === 'consentNeeded', 'the server shuts the old account out');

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
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 }).catch((e) => log('goto:', e.message));
  await page.waitForFunction(() => !!window.__antiVoid && !!document.querySelector('input[autocomplete="username"]'), { timeout: 120000 });
  const screen = () => page.evaluate(() => window.__antiVoid.screen.get().name);
  const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 40000 }, n);
  const shot = (file) => page.screenshot({ path: `${OUT}/${file}.png` });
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
  const ticks = () => page.evaluate(() => [...document.querySelectorAll('.consent-tick input')].map((i) => i.checked));
  const type = async (sel, text) => {
    await page.click(sel, { count: 3 });
    await page.type(sel, text);
  };

  // ── 1. Registration ──
  await clickText('.segmented button', 'Регистрация');
  await sleep(400);
  await type('input[autocomplete="username"]', fresh);
  await type('input[autocomplete="new-password"]', password);
  await type('input[aria-label="Пароль ещё раз"]', password);
  await clickText('.age-pick button', 'Мне есть 14');
  check((await ticks()).length === 2, `two ticks on the form: ${JSON.stringify(await ticks())}`);
  // «Регистрация» is both the tab and the button under the form.
  const submitBtn = "[...document.querySelectorAll('.card button')].find((b) => b.textContent.trim() === 'Регистрация' && !b.closest('.segmented'))";
  const submitDisabled = () => page.evaluate(`${submitBtn}?.disabled ?? null`);
  check((await submitDisabled()) === true, 'no ticks: «Зарегистрироваться» is shut');
  await shot('1-form');
  // The underlined «Правила» opens the text; the tick stays as it was.
  await clickText('.consent-link', 'Правила');
  await sleep(700);
  const dialogTitle = await page.evaluate(() => document.querySelector('.sup-doc-body .h3')?.textContent ?? null);
  check(dialogTitle === 'Правила', `the link opens «Правила»: ${dialogTitle}`);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.sup-doc .segmented button')].map((b) => b.textContent.trim()));
  check(tabs.join('|') === 'Правила|Конфиденциальность|Согласие|Оферта', `its tabs: ${tabs.join('|')}`);
  await shot('2-rules');
  await clickText('.sup-doc .segmented button', 'Согласие');
  await sleep(500);
  await shot('3-consent-text');
  await clickText('.sup-doc button', 'Закрыть');
  await sleep(600);
  check(JSON.stringify(await ticks()) === '[false,false]', `the link left the ticks alone: ${JSON.stringify(await ticks())}`);
  await page.click('.consent-tick:nth-of-type(1) input');
  await sleep(300);
  check((await submitDisabled()) === true, 'one tick: still shut');
  await page.click('.consent-tick:nth-of-type(2) input');
  await sleep(500);
  check((await submitDisabled()) === false, 'both ticks: open');
  await shot('4-ticked');
  await page.evaluate(`${submitBtn}.click()`);
  await waitScreen('home').catch(() => undefined);
  check(['home', 'matiaChoice', 'editor'].includes(await screen()), `registered into the game: ${await screen()}`);

  // ── 2. The old account ──
  await page.evaluate(() => window.__antiVoid.logout());
  await waitScreen('auth');
  await sleep(500);
  await type('input[autocomplete="username"]', old);
  await type('input[autocomplete="current-password"]', password);
  await page.evaluate(() => [...document.querySelectorAll('.card button')].find((b) => b.textContent.trim() === 'Войти' && !b.closest('.segmented'))?.click());
  await waitScreen('consent').catch(() => undefined);
  check((await screen()) === 'consent', `the old account gets the consent window: ${await screen()}`);
  await sleep(1200);
  await shot('5-consent-screen');
  const accept = () => page.evaluate(() => [...document.querySelectorAll('.card button')].find((b) => b.textContent.trim() === 'Принимаю')?.disabled ?? null);
  check((await accept()) === true, '«Принимаю» waits for the ticks');
  await page.click('.consent-tick:nth-of-type(1) input');
  await page.click('.consent-tick:nth-of-type(2) input');
  await sleep(400);
  check((await accept()) === false, 'both ticked: «Принимаю» opens');
  await clickText('.card button', 'Принимаю');
  await waitScreen('home').catch(() => undefined);
  check((await screen()) === 'home', `accepted: into the menu: ${await screen()}`);
  await sleep(1500);
  await shot('6-home');
  const me = await page.evaluate(() => window.__antiVoid.backend.get()?.account.consent);
  check(me === 1, `the account now holds edition 1: ${me}`);
} catch (e) {
  failed += 1;
  log('FAIL', e.message);
} finally {
  if (errors.length) log('page errors:', errors.slice(0, 5));
  await browser.close();
}
log(failed ? `${failed} failed` : 'all ok');
process.exit(failed ? 1 : 0);

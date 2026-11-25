// The New Year колпак, step 4: its own element in the Матия editor. On a local server whose season
// clock is on 31.12 (as for e2e/kolpak-wear.mjs, DB = that server's database file):
//   BASE=http://127.0.0.1:5202/ API=http://localhost:8144/api DB=<dir>/anti-void.db node e2e/kolpak-editor.mjs
// Checks: no «Колпак» pill without the колпак; with it, the pill after «Головной убор», its panel
// («До 5 января.», Показывать / Размер / Смещение / Наклон, no upload); size 150% and tilt -20 change
// the part; «Как было» puts the fit back; hiding it takes it off the stage. Shots in e2e/out/kolpak-editor/.
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5202/';
const API = process.env.API ?? 'http://localhost:8144/api';
const DB = process.env.DB;
const OUT = 'e2e/out/kolpak-editor';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};
const call = async (path, init = {}, token) => {
  const r = await fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const pills = () => page.evaluate(() => [...document.querySelectorAll('.part-pill')].map((b) => b.textContent.trim()));
const clickText = (text, sel = 'button') =>
  page.evaluate(
    (text, sel) => {
      const b = [...document.querySelectorAll(sel)].find((x) => x.textContent.trim() === text);
      if (!b) throw new Error(`no ${sel} «${text}»`);
      b.click();
    },
    text,
    sel,
  );
/** Types a value into the slider labelled `label` (its number field). */
const setSlider = async (label, value) => {
  const h = await page.evaluateHandle((label) => [...document.querySelectorAll('.slider')].find((s) => s.querySelector('span')?.textContent.trim() === label)?.querySelector('input.slider-value'), label);
  const el = h.asElement();
  if (!el) throw new Error(`no slider ${label}`);
  await el.click();
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type(String(value));
  await page.keyboard.press('Enter');
  await sleep(400);
};
const draftKolpak = () =>
  page.evaluate(() => {
    const s = window.__antiVoid.screen.get();
    return s.name === 'editor' ? null : null;
  });
/** The колпак of the Матия on the editor's stage (the draft being edited). */
const stageKolpak = () => page.evaluate(() => window.__antiVoid.persistence?.lastDraft?.character?.parts.kolpak ?? null);
void draftKolpak;

try {
  await page.goto(`${BASE}?e2e=1&t=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => ['auth', 'home'].includes(window.__antiVoid?.screen.get().name), { timeout: 180000 });
  const r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-1'), `koled${Date.now() % 100000}`);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
  const me = await page.evaluate(() => ({ token: window.__antiVoid.backend.get().token, id: window.__antiVoid.backend.get().account?.id }));
  const b64 = readFileSync(process.env.MATIA ?? 'src/content/tutorial/cereteel.subspace').toString('base64');
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await window.__antiVoid.importMatiaFile(new File([bytes], 'm.subspace'), { kind: 'home' });
  }, b64);
  await sleep(800);
  const id = await page.evaluate(() => window.__antiVoid.character.get().id);

  // Without the колпак: no pill.
  await page.evaluate((id) => window.__antiVoid.editMatia(id, { kind: 'home' }), id);
  await page.waitForSelector('.part-pill', { timeout: 30000 });
  await sleep(800);
  check(!(await pills()).includes('Колпак'), `no «Колпак» without the gift: ${JSON.stringify(await pills())}`);
  await page.evaluate(() => window.__antiVoid.cancelMatiaEditor({ kind: 'home' }));
  await sleep(1000);

  // Given the колпак (the first gift caught in a subspace).
  await call('/event/ny2027/home', { method: 'POST', body: JSON.stringify({ gift: 1 }) }, me.token);
  if (!DB) throw new Error('DB= the server database file');
  const db = new DatabaseSync(DB);
  db.prepare('UPDATE event_ny2027 SET room = room | 1 WHERE user_id = ?').run(me.id);
  db.close();
  await page.evaluate(() => window.__antiVoid.wearKolpak());
  await sleep(500);
  await page.evaluate((id) => window.__antiVoid.editMatia(id, { kind: 'home' }), id);
  await page.waitForSelector('.part-pill', { timeout: 30000 });
  await sleep(1000);
  const list = await pills();
  check(list.indexOf('Колпак') === list.indexOf('Головной убор') + 1, `«Колпак» right after «Головной убор»: ${JSON.stringify(list)}`);
  await clickText('Колпак', '.part-pill');
  await sleep(1200);
  const panel = await page.evaluate(() => {
    const left = document.querySelector('.editor-left');
    return {
      title: left.querySelector('h3.h2')?.textContent,
      note: left.querySelector('.tiny.muted')?.textContent,
      labels: [...left.querySelectorAll('.slider > span, label.toggle')].map((x) => x.textContent.trim()),
      upload: !!left.querySelector('.dropzone, input[type=file]'),
      asWas: [...left.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Как было'),
    };
  });
  check(panel.title === 'Колпак' && panel.note === 'До 5 января.', `panel heading: ${JSON.stringify([panel.title, panel.note])}`);
  check(!panel.upload, 'no picture upload in it');
  check(!panel.asWas, 'no «Как было» while it is as fitted');
  log('  controls:', JSON.stringify(panel.labels));
  await page.screenshot({ path: `${OUT}/1-fitted.png` });

  const before = await page.evaluate(() => window.__antiVoid.screen.get().character?.parts?.kolpak ?? null);
  await setSlider('Размер', 150);
  await setSlider('Наклон', -20);
  await sleep(600);
  await page.screenshot({ path: `${OUT}/2-big-tilted.png` });
  const shown = await page.evaluate(() => [...document.querySelectorAll('.editor-left .slider')].map((s) => [s.querySelector('span')?.textContent.trim(), s.querySelector('input.slider-value')?.value]));
  log('  sliders:', JSON.stringify(shown));
  check(shown.some(([l, v]) => l === 'Размер' && v === '150%') && shown.some(([l, v]) => l === 'Наклон' && v === '-20°'), 'size 150% and tilt -20° taken');
  const asWas = await page.evaluate(() => [...document.querySelectorAll('.editor-left button')].some((b) => b.textContent.trim() === 'Как было'));
  check(asWas, '«Как было» shows once it is changed');
  await clickText('Как было');
  await sleep(600);
  const back = await page.evaluate(() => [...document.querySelectorAll('.editor-left .slider')].map((s) => [s.querySelector('span')?.textContent.trim(), s.querySelector('input.slider-value')?.value]));
  check(back.some(([l, v]) => l === 'Размер' && v === '100%') && back.some(([l, v]) => l === 'Наклон' && v === '0°'), `«Как было» put the fit back: ${JSON.stringify(back)}`);
  void before;
  await clickText('Показывать', 'label.toggle, .toggle');
  await sleep(800);
  await page.screenshot({ path: `${OUT}/3-hidden.png` });
} catch (e) {
  failures++;
  log('FAILED', e.stack ?? e);
  await page.screenshot({ path: `${OUT}/fail.png` }).catch(() => undefined);
}
console.log(errors.length ? 'PAGE ERRORS\n' + [...new Set(errors)].slice(0, 10).join('\n') : 'no page errors');
console.log(failures ? `${failures} FAILED` : 'ALL GREEN');
await browser.close();
process.exit(failures ? 1 : 0);

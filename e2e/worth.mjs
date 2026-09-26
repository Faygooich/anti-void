// A subspace's worth and visits: guests who left a drawing in the guestbook (one each, never the
// owner), unique visits (one per account, never the owner), and the three orders of the lists —
// by value, by visits, by who is playing now (and nothing else: no name or date order).
// Needs a server with a fresh DATA_DIR:
//   npm run build && PORT=8090 DATA_DIR=<empty dir> npm run server
//   node e2e/worth.mjs                                   BASE, HEADED=1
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
  return page;
}

const waitScreen = (page, name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout, polling: 200 }, name);
const waitGame = async (page) => {
  const t0 = Date.now();
  await waitScreen(page, 'game', 60000).catch(async (e) => {
    const s = await page.evaluate(() => JSON.stringify(window.__antiVoid.screen.get(), (k, v) => (k === 'session' || k === 'character' ? '…' : v)).slice(0, 300));
    throw new Error(`stuck on ${s}`, { cause: e });
  });
  if (Date.now() - t0 > 5000) log(`  (slow entry: ${Date.now() - t0} ms)`);
  await sleep(1200);
};

async function signUp(page, username, matia) {
  await page.goto(url());
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
}

const enter = async (page, handle) => {
  await page.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
  await waitGame(page);
};
const leave = async (page) => {
  await page.evaluate(() => window.__antiVoid.leaveGame());
  await waitScreen(page, 'worlds');
};

/** Posts to the room's guestbook and waits for the answer. */
const sign = (page, drawing, text = '') =>
  page.evaluate(
    async (d, t) => {
      const c = window.__antiVoid.screen.get().session.client;
      const got = new Promise((res) => {
        const off = c.events.on('guestbookResult', (r) => {
          off();
          res(r);
        });
        setTimeout(() => res({ ok: 'timeout' }), 8000);
      });
      c.postGuestbook({ text: t, portrait: null, drawing: d, link: null });
      return got;
    },
    drawing,
    text,
  );

const hex = (c) => c.repeat(64);

/** The lists as the server orders them (straight from the API, with this account's token). */
const lists = (page, sort) =>
  page.evaluate(async (s) => {
    const b = window.__antiVoid.backend.get();
    return b.listSubspaces(s);
  }, sort);

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 5);
  log('== owner and three guests sign up');
  const owner = await newPage('owner');
  await signUp(owner, `own_${sfx}`, 'Хозяйка');
  const [g1, g2, g3] = [await newPage('g1'), await newPage('g2'), await newPage('g3')];
  await signUp(g1, `ga_${sfx}`, 'Гость А');
  await signUp(g2, `gb_${sfx}`, 'Гость Б');
  await signUp(g3, `gc_${sfx}`, 'Гость В');

  log('== two public subspaces with guestbooks');
  const handles = {};
  for (const [key, name] of [
    ['art', 'Галерея'],
    ['hub', 'Площадь'],
  ]) {
    const h = `${key}_${sfx}`;
    await owner.evaluate((n, hh) => window.__antiVoid.createSubspace(n, hh, null), name, h);
    await waitGame(owner);
    await owner.evaluate(() => window.__antiVoid.screen.get().session.client.updateSettings({ access: 'public', guestbookEnabled: true }));
    await sleep(700);
    // The owner's drawing in their own book is not worth anything.
    const r = await sign(owner, hex('a'));
    check(r.ok === true, `the owner signs their own book in @${h}`);
    await leave(owner);
    handles[key] = h;
  }

  log('== Галерея: two guests draw (one twice-worth of trying), one only writes');
  await enter(g1, handles.art);
  check((await sign(g1, hex('b'))).ok === true, 'guest A leaves a drawing');
  const again = await sign(g1, hex('c'));
  check(again.ok === false, 'a second drawing right away is held back by the cooldown');
  await leave(g1);
  await enter(g2, handles.art);
  check((await sign(g2, hex('d'))).ok === true, 'guest B leaves a drawing');
  await leave(g2);

  log('== Площадь: three guests visit, one of them twice; nobody draws');
  for (const p of [g1, g2, g3]) {
    await enter(p, handles.hub);
    check((await sign(p, null, 'привет')).ok === true, 'a text-only entry');
    await leave(p);
  }
  await enter(g3, handles.hub);
  await leave(g3);
  await enter(owner, handles.hub);
  await leave(owner);

  const byHandle = (l) => Object.fromEntries(l.public.map((s) => [s.handle, s]));
  let pub = byHandle(await lists(owner, 'value'));
  check(pub[handles.art]?.drawings === 2, `Галерея is worth 2 — guests who drew, not the owner (${pub[handles.art]?.drawings})`);
  check(pub[handles.hub]?.drawings === 0, `Площадь is worth 0 — text entries don't count (${pub[handles.hub]?.drawings})`);
  check(pub[handles.art]?.visits === 2, `Галерея: 2 visits (${pub[handles.art]?.visits})`);
  check(pub[handles.hub]?.visits === 3, `Площадь: 3 visits — one per account, the owner not counted (${pub[handles.hub]?.visits})`);

  const order = async (sort) => (await lists(owner, sort)).public.map((s) => s.handle).filter((h) => h === handles.art || h === handles.hub);
  check((await order('value')).join() === [handles.art, handles.hub].join(), 'by value: Галерея first');
  check((await order('visits')).join() === [handles.hub, handles.art].join(), 'by visits: Площадь first');
  const mine = (await lists(owner, 'visits')).mine.map((s) => s.handle);
  check(mine.join() === [handles.hub, handles.art].join(), 'the "Mine" tab follows the chosen order too');

  log('== playing now');
  await enter(g1, handles.art);
  await enter(g2, handles.art);
  check((await order('online')).join() === [handles.art, handles.hub].join(), 'by players now: Галерея (2 inside) first');
  await leave(g2);
  await enter(g2, handles.hub);
  await enter(g3, handles.hub);
  await leave(g1);
  check((await order('online')).join() === [handles.hub, handles.art].join(), 'and Площадь once they move over');

  log('== the list screen');
  // A tab in the background doesn't run its transitions: the pressed buttons would look stale.
  await owner.bringToFront();
  await owner.evaluate(() => window.__antiVoid.refreshSubspaces());
  await owner.waitForSelector('.world-sort');
  const ui = await owner.evaluate(() => ({
    sorts: [...document.querySelectorAll('.world-sort .segmented button')].map((b) => b.textContent.trim()),
    pressed: document.querySelector('.world-sort .segmented button[aria-pressed="true"]')?.textContent.trim(),
  }));
  check(ui.sorts.join('|') === 'По ценности|По посещениям|Сейчас играют', `exactly three orders, none by name or date (${ui.sorts.join(', ')})`);
  check(ui.pressed === 'По ценности', 'by value is the default');
  const rows = () =>
    owner.evaluate(() =>
      [...document.querySelectorAll('.world-row')].map((r) => ({
        name: r.querySelector('strong')?.textContent,
        worth: r.querySelector('.world-worth')?.textContent.trim(),
        meta: r.querySelector('.tiny.muted:not(.mono)')?.textContent,
      })),
    );
  let r = await rows();
  check(r[0]?.name === 'Галерея' && r[0]?.worth === '2' && r[1]?.worth === '0', `the worth shows next to each subspace (${JSON.stringify(r)})`);
  check(/посещений: 2/.test(r[0]?.meta ?? '') && /посещений: 3/.test(r[1]?.meta ?? ''), 'and the visits in its line');
  await owner.screenshot({ path: `${OUT}/worth-value.png` });
  await owner.evaluate(() => [...document.querySelectorAll('.world-sort button')].find((b) => b.textContent.includes('По посещениям')).click());
  await sleep(700);
  r = await rows();
  check(r[0]?.name === 'Площадь', 'switching to "by visits" reorders the list');
  check((await owner.evaluate(() => document.querySelector('.world-sort button[aria-pressed="true"]')?.textContent.trim())) === 'По посещениям', 'and marks it chosen');
  await owner.screenshot({ path: `${OUT}/worth-visits.png` });
  await owner.evaluate(() => [...document.querySelectorAll('.segmented button')].find((b) => b.textContent.includes('Публичные')).click());
  await owner.evaluate(() => [...document.querySelectorAll('.world-sort button')].find((b) => b.textContent.includes('Сейчас играют')).click());
  await sleep(700);
  r = await rows();
  check(r[0]?.name === 'Площадь', 'the public tab by players now');
  await owner.screenshot({ path: `${OUT}/worth-online.png` });
  await owner.reload();
  await waitScreen(owner, 'home', 30000).catch(() => {});
  check((await owner.evaluate(() => window.__antiVoid.subspaceSort.get())) === 'online', 'the chosen order is remembered on the device');
}

try {
  await scenario();
} catch (err) {
  failures++;
  log('FAILED', err);
} finally {
  await browser.close();
}
log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);

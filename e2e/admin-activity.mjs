// Who plays where: the public list says how many are inside each subspace; the admin sees who is
// playing now and where (a moderator sees closed subspaces unnamed), the week's numbers, a play
// history per player, and can send a player out.
// Needs a server with a fresh DATA_DIR and "boss" as the admin:
//   npm run build && PORT=8093 DATA_DIR=<empty dir> ADMINS=boss npm run server
//   BASE=http://localhost:8093/ node e2e/admin-activity.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8093/';
const OUT = process.env.OUT ?? 'e2e/out/admin-activity';
mkdirSync(OUT, { recursive: true });
const url = () => `${BASE}?e2e=1`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = Math.random().toString(36).slice(2, 6);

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
  page.on('console', (m) => m.type() === 'error' && log(`[${name}] console.error`, m.text().slice(0, 300)));
  return page;
}

const waitScreen = (page, name, timeout = 90000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout, polling: 300 }, name);
const bodyText = (page) => page.evaluate(() => document.body.textContent);
const waitText = (page, text, timeout = 45000) => page.waitForFunction((t) => document.body.textContent.includes(t), { timeout, polling: 300 }, text);

async function clickText(page, text) {
  await page.waitForFunction((t) => [...document.querySelectorAll('button')].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 20000, polling: 300 }, text);
  await page.evaluate((t) => {
    const els = [...document.querySelectorAll('button')].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
    els.sort((a, b) => a.textContent.length - b.textContent.length);
    els[0].click();
  }, text);
  await sleep(300);
}

async function signUp(page, username) {
  await page.goto(url());
  await page.evaluate(() => localStorage.setItem('anti-void.lang', 'ru'));
  await page.goto(url());
  await waitScreen(page, 'auth');
  let r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  // The admin's name is fixed, so on a second run it is already there.
  if (r && username === 'boss') r = await page.evaluate((u) => window.__antiVoid.authenticate('login', u, 'secret-pass'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, username);
  await waitScreen(page, 'home');
}

/** A fresh subspace of `page`'s account, entered; the access is set through the server API. */
async function ownSubspace(page, name, handle, access) {
  await page.evaluate((n, h) => window.__antiVoid.createSubspace(n, h, null), name, handle);
  await waitScreen(page, 'game');
  await page.evaluate((a) => window.__antiVoid.screen.get().session.client.updateSettings({ access: a }), access);
  await sleep(800);
}

try {
  const boss = await newPage('boss');
  await signUp(boss, 'boss');
  const moder = await newPage('moder');
  await signUp(moder, `moder${tag}`);
  const alice = await newPage('alice');
  await signUp(alice, `alice${tag}`);
  const bob = await newPage('bob');
  await signUp(bob, `bob${tag}`);
  const carol = await newPage('carol');
  await signUp(carol, `carol${tag}`);

  log('alice opens a public subspace, bob a private one');
  await ownSubspace(alice, 'Сад Алисы', `sad${tag}`, 'public');
  await ownSubspace(bob, 'Тайник Боба', `taj${tag}`, 'private');
  await sleep(1500);

  log('the public list says how many are inside');
  await carol.evaluate(() => window.__antiVoid.openWorlds());
  await waitScreen(carol, 'worlds');
  await clickText(carol, 'Публичные');
  await waitText(carol, 'в игре: 1');
  check((await bodyText(carol)).includes('в игре: 1'), 'the public row of @sad shows "в игре: 1"');
  await carol.bringToFront();
  await sleep(600);
  await carol.screenshot({ path: `${OUT}/public-list.png` });

  log('boss appoints a moderator');
  const users0 = await boss.evaluate(async (u) => (await window.__antiVoid.adminApi().adminUsers(u)).users, `moder${tag}`);
  await boss.evaluate((id) => window.__antiVoid.adminApi().adminSetModerator(id, true), users0[0].id);

  log('admin: who plays where');
  await boss.evaluate(() => window.__antiVoid.openAdmin());
  await waitScreen(boss, 'admin');
  await waitText(boss, `играет в @sad${tag}`).catch(async (e) => {
    await boss.bringToFront();
    await sleep(600);
    await boss.screenshot({ path: `${OUT}/admin-users-fail.png` });
    log('screen', await boss.evaluate(() => `${window.__antiVoid.screen.get().name} html=${document.body.innerHTML.length} ${document.body.innerText.split("@alice")[1]?.slice(0, 200)}`));
    log('api says', JSON.stringify((await boss.evaluate(async (u) => (await window.__antiVoid.adminApi().adminUsers(u)).users, `alice${tag}`))));
    throw e;
  });
  const bossText = await bodyText(boss);
  check(bossText.includes(`играет в @sad${tag}`), 'admin sees alice in @sad');
  check(bossText.includes(`играет в @taj${tag}`), 'admin sees bob in the private @taj by name');
  check(bossText.includes('сейчас играют: 2'), 'the top says two are playing now');
  check(bossText.includes('ещё не заходил(а) в сабспейсы'), 'someone who never entered is marked so');
  await boss.bringToFront();
  await sleep(600);
  await boss.screenshot({ path: `${OUT}/admin-users.png` });

  log('moderator: the private one is unnamed');
  await moder.reload();
  await waitScreen(moder, 'home');
  await moder.evaluate(() => window.__antiVoid.openAdmin());
  await waitScreen(moder, 'admin');
  await waitText(moder, `играет в @sad${tag}`);
  const modText = await bodyText(moder);
  check(modText.includes('играет в закрытом сабспейсе'), 'moderator sees bob "в закрытом сабспейсе"');
  check(!modText.includes(`@taj${tag}`), 'moderator never sees @taj');
  const modPlays = await moder.evaluate(async (u) => {
    const a = window.__antiVoid.adminApi();
    const [row] = (await a.adminUsers(u)).users;
    return a.adminPlays(row.id);
  }, `bob${tag}`);
  check(modPlays.length === 1 && modPlays[0].place.hidden && modPlays[0].place.handle === null, 'moderator history hides the private subspace too');

  log('admin: history of alice');
  await boss.evaluate(() => {
    const row = [...document.querySelectorAll('.world-row')].find((r) => r.textContent.includes('alice'));
    [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'История').click();
  });
  await waitText(boss, 'Где и когда играл(а)');
  await sleep(500);
  const hist = await bodyText(boss);
  check(hist.includes(`@sad${tag}`) && hist.includes('-сейчас'), 'the history shows the stay in @sad going on now');
  await boss.bringToFront();
  await sleep(600);
  await boss.screenshot({ path: `${OUT}/admin-history.png` });
  await clickText(boss, 'Закрыть');

  log('admin: subspaces tab lists who is inside');
  await clickText(boss, 'Сабспейсы');
  await waitText(boss, `внутри: @alice${tag}`).catch(async (e) => {
    log("dom", await boss.evaluate(() => { const l = document.querySelector(".world-list"); return l ? `${l.children.length} ${getComputedStyle(l).display} ${l.innerHTML.slice(0, 600)}` : "no list"; }));
    log("api", JSON.stringify(await boss.evaluate(async () => (await window.__antiVoid.adminApi().adminSubspaces("")).slice(0, 3).map((s) => [s.handle, s.online, s.players]))));
    throw e;
  });
  check((await bodyText(boss)).includes(`внутри: @bob${tag}`), 'admin sees who is inside the private one');
  await boss.bringToFront();
  await sleep(600);
  await boss.screenshot({ path: `${OUT}/admin-subspaces.png` });
  await clickText(moder, 'Сабспейсы');
  await waitText(moder, `внутри: @alice${tag}`);
  check((await bodyText(moder)).includes('кто внутри - видно только админу'), 'moderator does not see who is in the private one');

  log('admin sends alice out');
  await clickText(boss, 'Игроки');
  await waitText(boss, `играет в @sad${tag}`);
  await boss.evaluate(() => {
    const row = [...document.querySelectorAll('.world-row')].find((r) => r.textContent.includes('alice'));
    [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Выгнать').click();
  });
  await waitText(alice, 'Модерация попросила вас выйти', 15000).catch(() => {});
  check((await bodyText(alice)).includes('Модерация попросила вас выйти'), 'alice is told the moderators asked her out');
  await alice.bringToFront();
  await sleep(600);
  await alice.screenshot({ path: `${OUT}/alice-kicked.png` });
  await sleep(1500);
  const after = await boss.evaluate(async (u) => (await window.__antiVoid.adminApi().adminUsers(u)).users[0], `alice${tag}`);
  check(after.playingIn.length === 0 && after.lastPlayedAt !== null && after.weekMs > 0, 'alice is no longer playing; last play and the week are counted');
  const stats = await boss.evaluate(() => window.__antiVoid.adminApi().adminStats());
  check(stats.playersOnline === 1 && stats.activeUsers >= 2 && stats.newUsers >= 5, `stats ${JSON.stringify(stats)}`);
} catch (err) {
  failures++;
  log('FAILED', err);
} finally {
  await browser.close();
  log(failures ? `${failures} check(s) failed` : 'all good');
  process.exit(failures ? 1 : 0);
}

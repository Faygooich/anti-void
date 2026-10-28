// A tour of every screen and window of the server edition, one screenshot each: for comparing the
// look before and after a restyle (OUT=e2e/out/ui-before, then ui-after) and for catching a screen
// that broke. A step that cannot be reached is logged and skipped, never fatal.
// Needs the local server and the dev server pointed at it:
//   PORT=8081 DATA_DIR=<dir> npm run server
//   DEV_API=http://127.0.0.1:8081 npx vite --port 5193 --host 127.0.0.1
//   BASE=http://127.0.0.1:5193/ OUT=e2e/out/ui-after node e2e/ui-tour.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5193/';
const OUT = process.env.OUT ?? 'e2e/out/ui-tour';
const USER = process.env.TOUR_USER ?? 'faygooich';
const PASS = 'secret-pass';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
await page.setViewport({ width: 1440, height: 900 });

const app = (fn, ...a) => page.evaluate(fn, ...a);
let count = 0;
const shot = async (name, wait = 700) => {
  await sleep(wait);
  count += 1;
  await page.screenshot({ path: `${OUT}/${String(count).padStart(2, '0')}-${name}.png` });
  log('shot', name);
};
const step = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    log('SKIP', name, '-', String(e.message ?? e).split('\n')[0].slice(0, 120));
  }
};
const waitScreen = (n, timeout = 40000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);
/** Clicks the visible button/label whose text contains `text` (the shortest such one). */
const clickText = async (text, selector = 'button, label, [role="menuitem"], summary') => {
  const ok = await page.evaluate(
    (t, sel) => {
      const els = [...document.querySelectorAll(sel)].filter((e) => e.textContent.trim().includes(t) && !e.disabled && e.getClientRects().length);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      if (!els[0]) return false;
      els[0].click();
      return true;
    },
    text,
    selector,
  );
  if (!ok) throw new Error(`no button "${text}"`);
  await sleep(450);
};
const key = async (k) => {
  await page.keyboard.press(k);
  await sleep(350);
};

// ── signed out ──────────────────────────────────────────────────────────────────────────────
await page.goto(`${BASE}?e2e=1`);
await waitScreen('auth');
await shot('auth');
await step('auth-register-tab', async () => {
  await clickText('Регистрация');
  await shot('auth-register', 300);
});

// ── account ─────────────────────────────────────────────────────────────────────────────────
const login = await app((u, p) => window.__antiVoid.authenticate('login', u, p), USER, PASS);
if (login) {
  const reg = await app((u, p) => window.__antiVoid.authenticate('register', u, p), USER, PASS);
  if (reg) throw new Error(`cannot sign in as ${USER}: ${JSON.stringify(reg)}`);
}
await waitScreen('home');
await sleep(1500);

// A Матия: the editor, its character step, then home.
const hasMatia = await app(() => !!window.__antiVoid.character.get());
if (!hasMatia) {
  await shot('home-no-matia');
  await app(() => window.__antiVoid.createMatia({ kind: 'home' }));
  await waitScreen('editor');
  await shot('editor-parts', 1500);
  await step('editor-character-step', async () => {
    await clickText('Дальше');
    await shot('editor-character');
  });
  await app(async () => {
    const a = window.__antiVoid;
    await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  });
  await waitScreen('home');
} else {
  await app(() => window.__antiVoid.editMatia(window.__antiVoid.character.get().id, { kind: 'home' }));
  await waitScreen('editor');
  await shot('editor-parts', 1500);
  await step('editor-character-step', async () => {
    await clickText('Дальше');
    await shot('editor-character');
  });
  await step('editor-parts-panel', async () => {
    await page.evaluate(() => window.__antiVoid.home());
    await waitScreen('home');
  });
}
await sleep(1500);
await step('home-news-closed', async () => {
  await page.click('.whats-new-x').catch(() => undefined);
  await sleep(900);
});
await shot('home');
await step('home-keys-dialog', async () => {
  await clickText('Настройки');
  await shot('settings-dialog');
  await clickText('Клавиши');
  await shot('keys-dialog');
  await key('Escape');
  await key('Escape');
});
await step('home-profile-menu', async () => {
  await clickText(`@${USER}`);
  await shot('home-nick-menu', 300);
  await key('Escape');
  await page.mouse.click(20, 20);
});

for (const [name, open, screen] of [
  ['matias', () => window.__antiVoid.openMatias(), 'matias'],
  ['worlds', () => window.__antiVoid.openWorlds(), 'worlds'],
  ['account', () => window.__antiVoid.openAccount(), 'account'],
  ['admin', () => window.__antiVoid.openAdmin(), 'admin'],
  ['guestbook', () => window.__antiVoid.openGuestbook(), 'guestbook'],
  ['join', () => window.__antiVoid.startJoin(), 'join'],
]) {
  await step(name, async () => {
    await app(open);
    await waitScreen(screen, 8000);
    await shot(name, 1100);
  });
  await app(() => window.__antiVoid.home());
  await sleep(300);
}
await step('matia-choice', async () => {
  await app(() => window.__antiVoid.screen.set({ name: 'matiaChoice', intent: { kind: 'home' } }));
  await waitScreen('matiaChoice', 8000);
  await shot('matia-choice', 900);
  await app(() => window.__antiVoid.home());
  await sleep(300);
});
await step('worlds-create', async () => {
  await app(() => window.__antiVoid.openWorlds());
  await waitScreen('worlds', 8000);
  await clickText('Создать');
  await shot('worlds-create-dialog');
  await key('Escape');
});
await step('matias-card', async () => {
  await app(() => window.__antiVoid.openMatias());
  await waitScreen('matias', 8000);
  await page.hover('.profile-card, .world-row').catch(() => undefined);
  await shot('matias-hover', 300);
});
await app(() => window.__antiVoid.home());

// ── profile ─────────────────────────────────────────────────────────────────────────────────
await step('profile', async () => {
  await app((u) => window.__antiVoid.openProfile(u), USER);
  await page.waitForSelector('.pf-theme, .profile-card, .pf-panel', { timeout: 15000 });
  await shot('profile', 1500);
  await clickText('Редактировать');
  await shot('profile-edit', 1000);
  await step('profile-add-block', async () => {
    await clickText('Блок');
    await shot('profile-add-block', 400);
    await key('Escape');
  });
  await step('profile-look', async () => {
    await clickText('Оформление');
    await shot('profile-look', 600);
  });
  await app(() => window.__antiVoid.closeProfile());
});
await app(() => window.__antiVoid.home());
await waitScreen('home');

// ── the room ────────────────────────────────────────────────────────────────────────────────
const handle = `tour_${Math.random().toString(36).slice(2, 7)}`;
const made = await app((h) => window.__antiVoid.createSubspace('Дом экскурсии', h, null), handle);
if (made) throw new Error(`cannot create a subspace: ${made}`);
await waitScreen('game');
await sleep(3500);
await shot('game', 500);
await step('game-chat', async () => {
  await key('Enter');
  await page.keyboard.type('Привет! Это проверка чата');
  await key('Enter');
  await app(() => window.__antiVoid.screen.get().session.client.sendChat?.('Ещё одно сообщение'));
  await shot('game-chat', 900);
  await key('Escape');
});
await step('game-emotes', async () => {
  await clickText('Эмоции');
  await shot('game-emotes', 500);
  await clickText('Эмоции');
});
await step('game-music', async () => {
  await clickText('Музыка');
  await shot('game-music', 800);
  await clickText('Готово');
});
const menuOpen = () => page.evaluate(() => !!document.querySelector('.hud-br .menu-pop button'));
const openMenu = async () => {
  if (!(await menuOpen())) await clickText('Меню');
};
await step('game-menu', async () => {
  await openMenu();
  await shot('game-menu', 400);
});
await step('game-room-settings', async () => {
  await openMenu();
  await clickText('Настройки');
  await shot('room-settings', 900);
  await step('room-settings-more', async () => {
    for (const [label, name] of [['Атмосфера', 'room-ambience'], ['Поверхности', 'room-surfaces'], ['Игроки', 'room-players'], ['Доступ', 'room-access']]) {
      await clickText(label).then(() => shot(name, 500), () => undefined);
    }
  });
  await key('Escape');
  await sleep(300);
});
await step('game-code-dialog', async () => {
  await page.evaluate(() => document.querySelector('.hud-tl button')?.click());
  await shot('game-code-dialog', 500);
  await key('Escape');
});
await step('game-screenshot-dialog', async () => {
  await openMenu();
  await clickText('криншот');
  await shot('screenshot-dialog', 1200);
  await key('Escape');
});
await step('game-tablist', async () => {
  await page.keyboard.down('Tab');
  await sleep(500);
  await shot('game-tablist', 200);
  await page.keyboard.up('Tab');
});

// the object editor
await step('editor-open', async () => {
  await clickText('Редактор');
  await shot('obj-editor-choose', 900);
  for (const [label, name] of [['Стена', 'obj-wall'], ['Постер', 'obj-wall'], ['Предмет', 'obj-spatial']]) {
    const ok = await clickText(label).then(() => true, () => false);
    if (ok) {
      await shot(name, 1100);
      break;
    }
  }
});
await step('editor-sections', async () => {
  const titles = await page.evaluate(() => [...document.querySelectorAll('.section > button')].map((b) => b.textContent.trim()));
  log('sections', titles.join(' | '));
  for (const [i, title] of titles.slice(0, 6).entries()) {
    await page.evaluate((n) => document.querySelectorAll('.section > button')[n]?.click(), i);
    await sleep(350);
    if (i === 1 || i === 3) await shot(`obj-section-${i}`, 300);
  }
});
await step('editor-rules', async () => {
  await page.evaluate(() => [...document.querySelectorAll('.section > button')].find((b) => /Взаимодействие/.test(b.textContent))?.click());
  await sleep(500);
  await shot('obj-rules', 700);
});
await step('editor-room-tab', async () => {
  await clickText('Комната');
  await shot('obj-room-tab', 900);
  await page.evaluate(() => [...document.querySelectorAll('.section > button')].slice(0, 2).forEach((b) => b.click()));
  await shot('obj-room-tab-open', 500);
  await clickText('Объекты');
});
await step('editor-close', async () => {
  await clickText('Готово');
  await sleep(500);
});

// guestbook object in the room, the entry dialog and the drawing editor
await step('game-guestbook', async () => {
  await app(() => {
    const s = window.__antiVoid.screen.get().session;
    s.client.updateSettings({ guestbookEnabled: true });
    window.__antiVoid.game.placeGuestbook('Книга');
  });
  await sleep(1200);
  await app(() => {
    const app = window.__antiVoid;
    const book = app.screen.get().session.client.state.subspace.objects.find((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
    app.game.teleport(book.position.x + 0.7, book.position.z + 0.7);
  });
  await sleep(600);
  await key('KeyE');
  await sleep(900);
  await shot('guestbook-dialog', 400);
  await clickText('Нарисовать').catch(() => clickText('Рисунок'));
  await shot('drawing-editor', 1200);
  await step('drawing-full', async () => {
    await page.click('.draw-expand');
    await shot('drawing-full', 1200);
    await page.click('.draw-expand').catch(() => key('Escape'));
  });
  await key('Escape');
});

// ── a narrow screen (a phone's width, still a mouse) ────────────────────────────────────────
await step('phone', async () => {
  await page.setViewport({ width: 390, height: 844 });
  await sleep(900);
  await shot('phone-game', 600);
  await clickText('Меню');
  await shot('phone-game-menu', 500);
  await key('Escape');
  await app(() => window.__antiVoid.leaveGame());
  await waitScreen('worlds', 20000);
  await app(() => window.__antiVoid.home());
  await waitScreen('home', 20000);
  await sleep(1800);
  await page.click('.whats-new-x').catch(() => undefined);
  await shot('phone-home', 900);
  for (const [name, open, screen] of [
    ['phone-worlds', () => window.__antiVoid.openWorlds(), 'worlds'],
    ['phone-matias', () => window.__antiVoid.openMatias(), 'matias'],
    ['phone-account', () => window.__antiVoid.openAccount(), 'account'],
  ]) {
    await app(open);
    await waitScreen(screen, 8000);
    await shot(name, 900);
    await app(() => window.__antiVoid.home());
    await sleep(300);
  }
  await app(() => window.__antiVoid.openProfile('faygooich'));
  await page.waitForSelector('.pf-theme', { timeout: 15000 });
  await shot('phone-profile', 1200);
});

log('done;', count, 'shots; page errors:', JSON.stringify(errors.slice(0, 5)));
await browser.close();

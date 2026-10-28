// An NPC's dialogue in the real game: E starts it, the line is typed out letter by letter in the
// card (and a bubble over the NPC's head), E shows the rest, an answer leads to the next line, the
// last line's button says «Пока» and closes it. Frames are saved for the author.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/npc-talk.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/npc-talk';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  // Firefox here takes 45-140 s to start.
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Лиса' }, { kind: 'home' });
  await a.createSubspace('Разговор', `talk${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const press = async (code) => {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.down(code);
  await sleep(80);
  await page.keyboard.up(code);
  await sleep(250);
};
const card = () =>
  page.evaluate(() => {
    const c = document.querySelector('.prompt-card');
    if (!c) return null;
    return {
      title: c.querySelector('.prompt-title')?.textContent ?? '',
      shown: [...(c.querySelector('.prompt-text')?.childNodes ?? [])].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(''),
      typing: c.querySelector('.prompt-text')?.hasAttribute('data-typing') ?? false,
      buttons: [...c.querySelectorAll('.prompt-label')].map((b) => b.textContent),
    };
  });

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const a = window.__antiVoid;
  const client = a.screen.get().session.client;
  const npc = m.createNpcObject({ ...a.matias.get()[0], name: 'Бариста' }, 0, -1);
  npc.id = 'o_npc';
  npc.npc.brain.dialogues = [
    {
      id: 'd1',
      name: 'Привет',
      start: 'l1',
      lines: [
        {
          id: 'l1',
          text: 'Привет! Сегодня у нас свежий кофе и очень вкусные булочки с корицей. Чего желаешь?',
          emote: 'wave',
          button: '',
          next: null,
          answers: [
            { id: 'a1', text: 'Кофе, пожалуйста', conditions: [], actions: [], next: 'l2', toState: null },
            { id: 'a2', text: 'Купить всё', conditions: [{ type: 'variable', scope: 'subspace', name: 'монеты', op: 'gte', value: 100 }], actions: [], next: null, toState: null },
            { id: 'a3', text: 'Просто смотрю', conditions: [], actions: [], next: null, toState: null },
          ],
        },
        { id: 'l2', text: 'Держи!', emote: null, answers: [], button: '', next: null },
      ],
    },
  ];
  npc.rules = [{ id: 'talk', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'startDialogue', dialogue: 'd1' }], cooldown: 0 }];
  client.createObject(npc);
  await new Promise((r) => setTimeout(r, 600));
  a.game.player.teleportFree(1.2, 0.3);
  await new Promise((r) => setTimeout(r, 600));
});

await press('KeyE');
await sleep(400);
let c = await card();
log('typing:', JSON.stringify(c));
if (!c) fail('no card');
else {
  if (c.title !== 'Бариста') fail(`title ${c.title}`);
  if (!c.typing) fail('the line is not being typed');
  if (c.buttons.includes('Купить всё')) fail('an answer whose condition fails is shown');
}
await shot('01-typing');
// E while typing: the whole line at once, no answer taken.
await press('KeyE');
c = await card();
log('all:', JSON.stringify(c));
if (c?.typing) fail('E did not show the rest');
if (!c?.shown.endsWith('Чего желаешь?')) fail('the line is not whole');
await shot('02-whole');
await press('Enter');
await sleep(1200);
c = await card();
log('next:', JSON.stringify(c));
if (c?.shown !== 'Держи!') fail(`second line: ${c?.shown}`);
if (c?.buttons[0] !== 'Пока') fail(`button: ${c?.buttons}`);
// The room sees the new line over the NPC's head (in place of the first one).
const bubbles = await page.evaluate(() => [...document.querySelectorAll('.bubble-wrap')].map((b) => ({ text: b.textContent.trim(), shown: b.style.opacity === '1' })));
log('bubbles:', JSON.stringify(bubbles));
if (!bubbles.some((b) => b.text === 'Держи!' && b.shown)) fail('no «Держи!» bubble');
await shot('03-second');
await press('Enter');
await sleep(500);
if (await card()) fail('the card did not close');
const talk = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('o_npc').npc.live?.talk);
if (talk) fail('the NPC still talks');
await shot('04-closed');

log('errors:', errors.length ? errors.join('\n') : 'none');
if (errors.length) fail('page errors');
await browser.close();

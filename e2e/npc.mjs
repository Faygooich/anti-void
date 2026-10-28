// NPCs as their own kind of object: made from «+ Новый объект → NPC» in «Простой», a card of two
// tabs («Сущность», «Поведение») with none of a picture's settings, the name in grey over the head,
// a size, the limit of six, and an NPC of 26w42b (a spatial object with `npc`) loading as an NPC.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/npc.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/npc';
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
await page.evaluate(() => localStorage.removeItem('anti-void.editorMode'));
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Лиса' }, { kind: 'home' });
  await a.createSubspace('Жители', `npc${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await sleep(350);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(600);
};
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const objects = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects);

// An NPC of 26w42b: a spatial object wearing a Матия, with a rule. It must load as an NPC.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const a = window.__antiVoid;
  const client = a.screen.get().session.client;
  const old = m.createSpatialObject('Старый бариста', 1.6, -1.2);
  old.id = 'o_old';
  old.npc = { character: structuredClone(a.matias.get()[0]) };
  old.size = { w: 0.7, h: 1.7 };
  old.collision = { ...old.collision, enabled: false };
  old.rules = [{ id: 'hi', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'npcEmote', emote: 'wave' }], cooldown: 0 }];
  client.createObject(old);
  await new Promise((r) => setTimeout(r, 600));
});
const old = (await objects()).find((o) => o.id === 'o_old');
if (old?.kind !== 'npc') fail(`old NPC loaded as ${old?.kind}`);
if (!old?.npc?.showName) fail('old NPC has no name over its head');
if (old?.rules?.length !== 1) fail('old NPC lost its rule');

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
if (!(await page.$('.object-panel[data-editor-mode="simple"]'))) fail('the editor did not start in «Простой»');

// «+ Новый объект → NPC → Лиса».
await clickText('Новый объект');
await clickText('NPC', '[data-editor-view="add"] .profile-card');
await shot('01-add-npc');
await clickText('Лиса', '.npc-pick');
await sleep(1200);
const made = (await objects()).filter((o) => o.kind === 'npc');
if (made.length !== 2) fail(`NPCs after making one: ${made.length}`);
const tabs = await texts('.editor-tabs-row .segmented button');
log('tabs:', tabs.join(' | '));
if (tabs.join('|') !== 'Сущность|Поведение') fail(`tabs: ${tabs.join(',')}`);
const labels = await texts('.object-panel .field-label, .object-panel .toggle');
log('fields:', labels.join(' | '));
for (const gone of ['Картинка', 'Пиксель', 'Хитбокс', 'Тень', 'Свет', 'Тип объекта', 'Коллизия'])
  if (labels.some((l) => l.includes(gone))) fail(`a picture's setting in the NPC card: ${gone}`);
await shot('02-card-resident');

// The size: 2× makes the figure (and the box that takes clicks) twice as tall.
const npcId = made.find((o) => o.id !== 'o_old').id;
await page.evaluate((id) => {
  const c = window.__antiVoid.screen.get().session.client;
  c.updateObject({ ...c.state.getObject(id), scale: 2, name: 'Великан' });
}, npcId);
await sleep(900);
await clickText('Поведение', '.editor-tabs-row button');
await shot('03-card-behavior');

// Out of the editor: the names over the heads, in grey.
await clickText('Готово');
await sleep(1500);
const names = await page.evaluate(() =>
  [...document.querySelectorAll('.label.npc-name')].map((e) => ({ text: e.textContent.trim(), shown: e.style.opacity === '1', color: getComputedStyle(e).color })),
);
log('npc names:', JSON.stringify(names));
if (!names.some((n) => n.text === 'Великан' && n.shown)) fail('no «Великан» over the head');
if (!names.some((n) => n.text === 'Старый бариста' && n.shown)) fail('no name over the old NPC');
const ink = await page.evaluate(() => getComputedStyle(document.querySelector('.label.matia-name:not(.npc-name)')).color);
if (names[0] && names[0].color === ink) fail('NPC name in the same ink as a player');
await shot('04-names');

// Six at most: the seventh is refused.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const a = window.__antiVoid;
  const client = a.screen.get().session.client;
  for (let i = 0; i < 6; i++) client.createObject(m.createNpcObject({ ...a.matias.get()[0], name: `Житель ${i}` }, -2 + i * 0.7, 1.5));
  await new Promise((r) => setTimeout(r, 1200));
});
const count = (await objects()).filter((o) => o.kind === 'npc').length;
log('NPCs after asking for 8:', count);
if (count !== 6) fail(`NPCs: ${count}`);
await shot('05-six');

log('errors:', errors.length ? errors.join('\n') : 'none');
if (errors.length) fail('page errors');
await browser.close();

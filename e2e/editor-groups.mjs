// Grouping objects in the room editor: Ctrl+click several in the room, Ctrl+G, a click on a member
// picks the group and a second one the object alone, the group's X/Y/Z move every member (a poster
// only along its wall) and stop at the room's edge, rename, Ctrl+D copies the group, Ctrl+Shift+G
// takes it apart, «Выбрать несколько» without Ctrl, Delete for several. Uses the Pages edition:
//   npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/editor-groups.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/editor-groups';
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
  protocolTimeout: 180000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Группы', `grp${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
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
const objects = () =>
  page.evaluate(() =>
    window.__antiVoid.screen.get().session.client.state.subspace.objects.map((o) => ({
      id: o.id,
      name: o.name,
      group: o.group ?? null,
      x: o.kind === 'spatial' ? o.position.x : o.local.x,
      y: o.kind === 'spatial' ? o.position.y : o.local.y,
      z: o.kind === 'spatial' ? o.position.z : null,
      visible: o.visible,
    })),
  );
const editor = () => page.evaluate(() => window.__antiVoid.game.stores.editor.get());
const combo = async (...keys) => {
  for (const k of keys) await page.keyboard.down(k);
  for (const k of [...keys].reverse()) await page.keyboard.up(k);
  await sleep(800);
};
const blur = () => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
/** Where an object's picture is on the screen. */
const screenOf = (id) =>
  page.evaluate((id) => {
    const g = window.__antiVoid.game;
    const v = new g.engine.camera.position.constructor();
    if (!g.objects.centerOf(id, v)) return null;
    v.project(g.engine.camera);
    const r = g.engine.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }, id);
const clickObject = async (id, ctrl = false) => {
  const p = await screenOf(id);
  if (!p) return fail(`no view for ${id}`);
  if (ctrl) await page.keyboard.down('Control');
  await page.mouse.click(p.x, p.y);
  if (ctrl) await page.keyboard.up('Control');
  await sleep(600);
};
const field = (label, root = '.object-panel') =>
  page.evaluateHandle((l, root) => [...document.querySelectorAll(`${root} label.field`)].find((f) => f.querySelector('span')?.textContent.trim() === l)?.querySelector('input'), label, root);
const typeInto = async (handle, text) => {
  await handle.click();
  await handle.evaluate((el) => el.select());
  await handle.type(text);
  await blur();
  await sleep(900);
};

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const add = (o, id) => {
    o.id = id;
    client.createObject(o);
  };
  add(m.createSpatialObject('стол', -2, -1), 'o_a');
  add(m.createSpatialObject('стул', -0.5, -1), 'o_b');
  add(m.createWallObject('картина', 'north', -1, 2), 'o_p');
  add(m.createSpatialObject('шкаф', 2.5, 0.5), 'o_c');
  await new Promise((r) => setTimeout(r, 600));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1500);
await page.evaluate(() => window.__antiVoid.game.setCameraLocked(true));
await shot('01-editor');

// Ctrl+click three objects in the room.
await clickObject('o_a', true);
await clickObject('o_b', true);
await clickObject('o_p', true);
let e = await editor();
if (JSON.stringify([...(e.multi ?? [])].sort()) !== JSON.stringify(['o_a', 'o_b', 'o_p'])) fail(`Ctrl+click picked ${JSON.stringify(e)}`);
if (!(await page.evaluate(() => document.querySelector('.object-panel').textContent.includes('Выбрано: 3 объекта')))) fail('no «Выбрано: 3 объекта»');
await shot('02-three-picked');
// Ctrl+click again takes one away, and back.
await clickObject('o_b', true);
e = await editor();
if (e.multi?.length !== 2) fail(`Ctrl+click did not take one away: ${JSON.stringify(e.multi)}`);
await clickObject('o_b', true);

await blur();
await combo('Control', 'KeyG');
let o = await objects();
const gid = o.find((b) => b.id === 'o_a')?.group?.id;
if (!gid || o.filter((b) => b.group?.id === gid).length !== 3) fail(`Ctrl+G did not group: ${JSON.stringify(o)}`);
if (o.find((b) => b.id === 'o_c').group) fail('the object left out got grouped');
if (o.find((b) => b.id === 'o_a').group.name !== 'Группа 1') fail(`group name ${o.find((b) => b.id === 'o_a').group.name}`);
e = await editor();
if (e.groupId !== gid || e.selectedId) fail(`the new group is not open: ${JSON.stringify(e)}`);
await shot('03-grouped');
log('grouped');

// A click elsewhere, then on a member: the whole group; again: that object alone.
await clickObject('o_c');
if ((await editor()).selectedId !== 'o_c') fail('a plain click did not pick the loose object');
await clickObject('o_b');
e = await editor();
if (e.groupId !== gid) fail(`a click on a member did not pick the group: ${JSON.stringify(e)}`);
await clickObject('o_b');
e = await editor();
if (e.selectedId !== 'o_b' || e.groupId) fail(`the second click did not open the member: ${JSON.stringify(e)}`);
if (!(await page.evaluate(() => document.querySelector('.group-note')?.textContent.includes('Группа 1')))) fail('no «В группе» note on the member');
await shot('04-member-open');
await clickText('Выбрать группу');
if ((await editor()).groupId !== gid) fail('«Выбрать группу» did not go back to the group');
log('pick group / member ok');

// Move the group by X: every member moves; the poster slides along its (north) wall.
const before = await objects();
const xNow = Number(await page.evaluate(() => [...document.querySelectorAll('.object-panel label.field')].find((f) => f.querySelector('span')?.textContent.trim() === 'X').querySelector('input').value));
await typeInto(await field('X'), String(xNow + 1));
o = await objects();
for (const id of ['o_a', 'o_b', 'o_p']) {
  const d = o.find((b) => b.id === id).x - before.find((b) => b.id === id).x;
  if (Math.abs(d - 1) > 1e-6) fail(`${id} moved by ${d}, not 1`);
}
if (o.find((b) => b.id === 'o_c').x !== before.find((b) => b.id === 'o_c').x) fail('the loose object moved with the group');
// Z moves the standing ones; the poster can't leave its wall.
await typeInto(await field('Z'), '1');
o = await objects();
const pBefore = before.find((b) => b.id === 'o_p');
if (o.find((b) => b.id === 'o_p').y !== pBefore.y) fail('Z moved the poster up or down its wall');
if (Math.abs(o.find((b) => b.id === 'o_a').z - o.find((b) => b.id === 'o_b').z) > 1e-6) fail('the standing members lost their spacing');
// Far past the wall: stops where the first member reaches the edge, and keeps the shape.
const beforeEdge = await objects();
await typeInto(await field('X'), '99');
o = await objects();
const room = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.room);
const maxX = Math.max(o.find((b) => b.id === 'o_a').x, o.find((b) => b.id === 'o_b').x);
if (Math.abs(maxX - room.width / 2) > 1e-6) fail(`the group did not stop at the wall: ${maxX} vs ${room.width / 2}`);
const gap = o.find((b) => b.id === 'o_b').x - o.find((b) => b.id === 'o_a').x;
if (Math.abs(gap - 1.5) > 1e-6) fail(`the group got squashed at the wall: gap ${gap}`);
if (!(await page.evaluate(() => document.querySelector('.object-panel').textContent.includes('упёрлась в край')))) fail('no hint about the edge');
await shot('05-moved-to-edge');
// One Ctrl+Z takes the whole group's move back, one Ctrl+Y redoes it.
await blur();
await combo('Control', 'KeyZ');
o = await objects();
for (const id of ['o_a', 'o_b', 'o_p']) if (o.find((b) => b.id === id).x !== beforeEdge.find((b) => b.id === id).x) fail(`one Ctrl+Z did not move ${id} back`);
await combo('Control', 'KeyY');
o = await objects();
if (Math.abs(Math.max(o.find((b) => b.id === 'o_a').x, o.find((b) => b.id === 'o_b').x) - room.width / 2) > 1e-6) fail('Ctrl+Y did not redo the group move');
await page.evaluate((id) => window.__antiVoid.game.selectGroup(id), gid);
await sleep(500);
log('move ok');

// Rename.
await typeInto(await field('Название группы'), 'Столовая');
await sleep(600);
o = await objects();
if (!o.filter((b) => ['o_a', 'o_b', 'o_p'].includes(b.id)).every((b) => b.group?.name === 'Столовая')) fail(`rename: ${JSON.stringify(o.map((b) => b.group))}`);
if (!(await page.evaluate(() => [...document.querySelectorAll('.object-group-row')].some((r) => r.textContent.includes('Столовая'))))) fail('the group row does not show the new name');

// Hide all, show all.
await clickText('Поведение');
await page.evaluate(() => [...document.querySelectorAll('.object-panel label')].find((l) => l.textContent.trim() === 'Видимый')?.click());
await sleep(800);
o = await objects();
if (o.filter((b) => b.group?.id === gid).some((b) => b.visible)) fail('hiding the group left a member visible');
await page.evaluate(() => [...document.querySelectorAll('.object-panel label')].find((l) => l.textContent.trim() === 'Видимый')?.click());
await sleep(800);

// Ctrl+D copies the group as a new group and opens it.
await blur();
await combo('Control', 'KeyD');
o = await objects();
const groups = new Set(o.filter((b) => b.group).map((b) => b.group.id));
if (o.length !== 7 || groups.size !== 2) fail(`Ctrl+D on a group: ${o.length} objects, ${groups.size} groups`);
e = await editor();
if (!e.groupId || e.groupId === gid) fail(`the copy is not open: ${JSON.stringify(e)}`);
await shot('06-group-copied');
const copyId = e.groupId;

// Ctrl+Shift+G takes the copy apart; its objects stay picked, then Delete removes them.
await combo('Control', 'Shift', 'KeyG');
o = await objects();
if (o.some((b) => b.group?.id === copyId)) fail('Ctrl+Shift+G left marks');
e = await editor();
if (e.multi?.length !== 3) fail(`after ungrouping the objects are not picked: ${JSON.stringify(e)}`);
// It asks once for all three; «Больше не спрашивать» turns the question off for good.
await combo('Delete');
const question = await page.evaluate(() => document.querySelector('[data-delete-confirm] h2')?.textContent);
if (question !== 'Удалить 3 объекта?') fail(`the question for three: ${question}`);
await page.evaluate(() => document.querySelector('[data-delete-confirm] .toggle input')?.click());
await page.evaluate(() => document.querySelector('[data-delete-confirm] .btn-quiet-danger')?.click());
await sleep(800);
if ((await page.evaluate(() => localStorage.getItem('anti-void.confirmDelete'))) !== 'off') fail('«Больше не спрашивать» did not stick');
o = await objects();
if (o.length !== 4) fail(`Delete on three picked: ${o.length} left`);
await combo('Control', 'KeyZ');
o = await objects();
if (o.length !== 7) fail(`one Ctrl+Z after deleting three: ${o.length} objects`);
await combo('Control', 'KeyY');
o = await objects();
if (o.length !== 4) fail(`Ctrl+Y after that: ${o.length} objects`);
log('copy / ungroup / delete ok');

// «Выбрать несколько» without Ctrl (as on a phone): the loose object joins the group's objects.
await clickText('Выбрать несколько');
await clickObject('o_c');
await clickObject('o_a');
e = await editor();
if (e.multi?.length !== 4) fail(`«Выбрать несколько»: ${JSON.stringify(e.multi)}`);
await shot('07-pick-many');
await clickText('Сгруппировать');
o = await objects();
const g2 = o.find((b) => b.id === 'o_c').group;
if (!g2 || o.some((b) => b.group?.id !== g2.id)) fail(`regrouping with a group inside: ${JSON.stringify(o.map((b) => b.group))}`);
await clickText('Закончить выбор');
if ((await editor()).multiMode) fail('«Закончить выбор» did not turn it off');

// Taking a member out of a two-member group dissolves it.
await clickText('Разгруппировать');
await page.evaluate(() => window.__antiVoid.game.select(null));
await page.evaluate(() => window.__antiVoid.game.pickMany(['o_a', 'o_c']));
await blur();
await combo('Control', 'KeyG');
await page.evaluate(() => window.__antiVoid.game.select('o_a'));
await sleep(500);
await clickText('Убрать из группы');
o = await objects();
if (o.some((b) => b.group)) fail(`a group of one is left: ${JSON.stringify(o.map((b) => b.group))}`);
await shot('08-done');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'all ok');
await browser.close();

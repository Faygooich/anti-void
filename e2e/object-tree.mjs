// Groups as folders and the «Стопки» object list, in the real game (Pages edition):
//  - a room with old group marks (two or more objects carrying `group: { id, name }`) is replaced in
//    and comes back with group objects, members naming them as `parent`;
//  - the list shows shut stacks with counts, «Развернуть всё» opens them, a group inside a group;
//  - a click in the room goes from the outside in (Столики > Столик у окна > стул), a double click
//    straight to the object, and the list opens down to what is picked;
//  - a row dragged onto a stack goes into that group; «В группе» in the form takes it out again;
//  - hiding a group ghosts what is inside, each keeping its own eye.
// Films a few GIF frames under OUT/frames/<name>/ (python e2e/frames2gif.py e2e/out/object-tree 0.6).
//   BASE=http://127.0.0.1:5190/ node e2e/object-tree.mjs        (a `vite --mode pages` must be running)
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const OUT = 'e2e/out/object-tree';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const fail = (msg) => {
  failed++;
  console.error('FAIL', msg);
  process.exitCode = 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: false,
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
try {
  const page = await browser.newPage();
  // A dev server's first load of every module can take minutes on this machine.
  page.setDefaultNavigationTimeout(300000);
  page.setDefaultTimeout(300000);
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 300000 });
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
    await a.createSubspace('Кафе', `tree${Math.random().toString(36).slice(2, 8)}`, null);
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  await sleep(1500);
  log('in the room');

  const shot = async (name) => {
    await page.screenshot({ path: `${OUT}/${name}.png` });
    log('shot', name);
  };
  /** A few frames of what happens next, for a GIF. */
  const film = async (name, act, frames = 10, every = 120) => {
    const dir = `${OUT}/frames/${name}`;
    mkdirSync(dir, { recursive: true });
    const times = [];
    const t0 = Date.now();
    const done = act();
    for (let i = 0; i < frames; i++) {
      await page.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.png` });
      times.push(Date.now() - t0);
      await sleep(every);
    }
    await done;
    writeFileSync(`${dir}/times.json`, JSON.stringify(times));
    log('filmed', name);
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
    page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.map((o) => ({ id: o.id, name: o.name, kind: o.kind, parent: o.parent ?? null, visible: o.visible, group: o.group ?? null })));
  const editor = () => page.evaluate(() => window.__antiVoid.game.stores.editor.get());
  const screenOf = (id) =>
    page.evaluate((id) => {
      const g = window.__antiVoid.game;
      const v = new g.engine.camera.position.constructor();
      if (!g.objects.centerOf(id, v)) return null;
      v.project(g.engine.camera);
      const r = g.engine.canvas.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    }, id);
  const clickObject = async (id, wait = 700) => {
    const p = await screenOf(id);
    if (!p) return fail(`no view for ${id}`);
    await page.mouse.click(p.x, p.y);
    await sleep(wait);
  };
  const rowBox = (id, part = '', scroll = true) =>
    page.evaluate(
      (id, part, scroll) => {
        const row = document.querySelector(`[data-tree-row="${id}"]`);
        const el = part ? row?.querySelector(part) : row;
        if (!el) return null;
        if (scroll) el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
      },
      id,
      part,
      scroll,
    );
  /** Every stack shut: open them all first if only some are, then fold them all. */
  const shutAll = async () => {
    const label = await page.evaluate(() => document.querySelector('.tree-tools .btn')?.textContent.trim() ?? '');
    if (label.includes('Развернуть')) await clickText('Развернуть всё');
    await clickText('Свернуть всё');
  };

  // ── an old room: groups were marks on their members ─────────────────────────
  await page.evaluate(async () => {
    const m = await import('/src/model/subspace.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const s = structuredClone(client.state.subspace);
    const at = (o, id, mark) => Object.assign(o, { id }, mark ? { group: mark } : {});
    const bar = { id: 'g_bar', name: 'Барная стойка' };
    const win = { id: 'g_win', name: 'Столик у окна' };
    const corner = { id: 'g_corner', name: 'Столик в углу' };
    const light = { id: 'g_light', name: 'Свет' };
    s.objects = [
      at(m.createSpatialObject('стойка', -3.5, -3), 'o_counter', bar),
      at(m.createSpatialObject('табурет 1', -4.2, -2), 'o_stool1', bar),
      at(m.createSpatialObject('табурет 2', -3, -2), 'o_stool2', bar),
      at(m.createSpatialObject('стол', 2.5, -2.5), 'o_table1', win),
      at(m.createSpatialObject('стул', 1.6, -2.4), 'o_chair1', win),
      at(m.createSpatialObject('стул', 3.4, -2.4), 'o_chair2', win),
      at(m.createSpatialObject('стол', 2.5, 2.5), 'o_table2', corner),
      at(m.createSpatialObject('стул', 1.6, 2.6), 'o_chair3', corner),
      at(m.createSpatialObject('лампа 1', -1, -4), 'o_lamp1', light),
      at(m.createSpatialObject('лампа 2', 1, -4), 'o_lamp2', light),
      at(m.createSpatialObject('дверь', -5, 3), 'o_door'),
      at(m.createWallObject('вывеска', 'north', 0, 2.4), 'o_sign'),
      at(m.createSpatialObject('кот', 0, 1), 'o_cat'),
    ];
    client.replaceRoom(s);
    await new Promise((r) => setTimeout(r, 1200));
  });
  let o = await objects();
  const groups = o.filter((x) => x.kind === 'group');
  if (groups.map((g) => g.id).sort().join() !== 'g_bar,g_corner,g_light,g_win') fail(`old marks did not become groups: ${JSON.stringify(groups)}`);
  if (o.some((x) => x.group)) fail('a group mark was left on an object');
  if (o.find((x) => x.id === 'o_chair1')?.parent !== 'g_win') fail('a member does not name its group');
  log('old groups turned into group objects');

  // A group of the two tables, made the way the editor makes one (a group object, the tables in it).
  await page.evaluate(async () => {
    const t = await import('/src/model/tree.ts');
    const client = window.__antiVoid.screen.get().session.client;
    client.createObject(t.newGroupObject('g_tables', 'Столики', { x: 2.5, y: 0, z: 0 }));
    await new Promise((r) => setTimeout(r, 400));
    for (const id of ['g_win', 'g_corner']) client.updateObject({ ...client.state.getObject(id), parent: 'g_tables' });
    client.moveObject('g_tables', 3);
    await new Promise((r) => setTimeout(r, 600));
  });
  o = await objects();
  if (o.find((x) => x.id === 'g_win')?.parent !== 'g_tables') fail('a group did not go into a group');

  await clickText('Меню');
  await clickText('Редактор');
  await sleep(1500);
  await page.evaluate(() => {
    localStorage.clear();
    window.__antiVoid.game.setCameraLocked(true);
  });
  await sleep(500);
  await shot('01-stacks-shut');
  const stacks = await page.evaluate(() => [...document.querySelectorAll('.stack .stack-card')].map((c) => c.textContent.trim()));
  log('stacks', JSON.stringify(stacks));
  if (stacks.length !== 3) fail(`expected 3 shut stacks at the top, got ${stacks.length}`);
  if (!stacks.some((s) => s.includes('Столики') && s.includes('5'))) fail('«Столики» does not count its 5 objects');

  await clickText('Развернуть всё');
  await sleep(700);
  await shot('02-stacks-open');
  if ((await page.$$('.stack-open')).length !== 5) fail('«Развернуть всё» did not open every group');
  await clickText('Свернуть всё');
  await sleep(500);

  // ── outside in: Столики > Столик у окна > стул ───────────────────────────────
  await film('click-outside-in', async () => {
    await sleep(300);
    await clickObject('o_chair1', 900);
    await clickObject('o_chair1', 900);
    await clickObject('o_chair1', 900);
  }, 26, 110);
  let e = await editor();
  if (e.selectedId !== 'o_chair1') fail(`three clicks did not reach the chair: ${JSON.stringify(e)}`);
  await shot('03-chair-picked');
  // Back to the list: the stacks around the chair opened while its form covered the list.
  await page.evaluate(() => window.__antiVoid.game.select(null));
  await sleep(800);
  if (!(await page.evaluate(() => !!document.querySelector('[data-tree-row="o_chair1"]')))) fail('the list did not open down to the picked chair');
  await shot('03b-list-opened-to-chair');
  await shutAll();

  await clickObject('o_door');
  // Double click: straight to the chair in the corner, past both groups.
  const p = await screenOf('o_chair3');
  // Two quick clicks sent inside the page: the driver's own mouse steps can take longer than a hand's.
  await page.evaluate(({ x, y }) => {
    const c = window.__antiVoid.game.engine.canvas;
    for (let i = 0; i < 2; i++) {
      for (const type of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerdown' ? 1 : 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    }
  }, p);
  await sleep(800);
  e = await editor();
  if (e.selectedId !== 'o_chair3') fail(`a double click did not go straight to the object: ${JSON.stringify(e)}`);

  // ── drag «кот» onto the «Свет» stack ────────────────────────────────────────
  await page.evaluate(() => window.__antiVoid.game.select(null));
  await sleep(600);
  await shutAll();
  const grip = await rowBox('o_cat', '.object-list-grip');
  const light = await rowBox('g_light', '', false);
  if (!grip || !light) fail('no grip or stack to drag to');
  else {
    await film('drag-into-stack', async () => {
      await page.mouse.move(grip.x, grip.y);
      await page.mouse.down();
      const steps = 14;
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(grip.x, grip.y + ((light.y - grip.y) * i) / steps);
        await sleep(45);
      }
      await sleep(500);
      await page.mouse.up();
      await sleep(900);
    }, 22, 110);
    o = await objects();
    if (o.find((x) => x.id === 'o_cat')?.parent !== 'g_light') fail(`the cat did not go into «Свет»: ${JSON.stringify(o.find((x) => x.id === 'o_cat'))}`);
    await shot('04-dropped-into-light');
  }

  // ── «В группе» in the object's form: out again ──────────────────────────────
  await page.evaluate(() => window.__antiVoid.game.select('o_cat'));
  await sleep(900);
  await shot('05-in-group-field');
  await page.evaluate(() => [...document.querySelectorAll('.member-note label.field button')][0]?.click());
  await sleep(600);
  await clickText('Без группы');
  await sleep(900);
  o = await objects();
  if (o.find((x) => x.id === 'o_cat')?.parent) fail('«Без группы» did not take the cat out');

  // ── hiding a group ghosts what is inside ────────────────────────────────────
  await page.evaluate(() => window.__antiVoid.game.select(null));
  await sleep(500);
  const eye = await rowBox('g_bar', '.object-list-toggle');
  if (eye) await page.mouse.click(eye.x, eye.y);
  await sleep(900);
  o = await objects();
  if (o.find((x) => x.id === 'g_bar')?.visible !== false) fail('the eye on a stack did not hide the group');
  if (o.find((x) => x.id === 'o_counter')?.visible !== true) fail('hiding the group changed a member\'s own eye');
  await shot('06-bar-hidden');

  // ── search and filters ──────────────────────────────────────────────────────
  const rowsShown = () => page.evaluate(() => [...document.querySelectorAll('[data-tree-row]')].map((r) => r.dataset.treeRow));
  await shutAll();
  const search = await page.$('.tree-search input');
  await film('search', async () => {
    await sleep(200);
    await search.type('стул', { delay: 120 });
    await sleep(700);
  }, 14, 110);
  let rows = await rowsShown();
  log('search стул', JSON.stringify(rows));
  if (JSON.stringify([...rows].sort()) !== JSON.stringify(['g_corner', 'g_tables', 'g_win', 'o_chair1', 'o_chair2', 'o_chair3'])) fail(`search «стул» shows ${JSON.stringify(rows)}`);
  if ((await page.$$('.tree-mark')).length !== 3) fail('the found words are not marked');
  await shot('07-search-chair');
  await page.click('.tree-search-clear');
  await sleep(400);
  await clickText('Скрытые');
  rows = await rowsShown();
  if (JSON.stringify(rows) !== JSON.stringify(['g_bar'])) fail(`«Скрытые» shows ${JSON.stringify(rows)}`);
  await shot('08-chip-hidden');
  await clickText('Только группы');
  rows = await rowsShown();
  if (JSON.stringify([...rows].sort()) !== JSON.stringify(['g_bar', 'g_corner', 'g_light', 'g_tables', 'g_win'])) fail(`«Только группы» shows ${JSON.stringify(rows)}`);
  await shot('09-chip-groups');
  await clickText('Только группы');
  await sleep(300);
  // Back to the shut stacks as they were: three stacks and three loose things.
  if ((await rowsShown()).length !== 6) fail(`turning the chip off did not bring the list back: ${JSON.stringify(await rowsShown())}`);

  // ── «Кому: другой объект» in a rule: the same stacks, with a search, a group can be picked whole ──
  await page.evaluate(async () => {
    const client = window.__antiVoid.screen.get().session.client;
    const cat = client.state.getObject('o_cat');
    client.updateObject({ ...cat, rules: [{ id: 'r_cat', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'setVisibility', mode: 'toggle', target: { kind: 'object', id: 'o_lamp1' } }], cooldown: 0.5 }] });
    (await import('/src/editor/object/editorMode.ts')).setEditorMode('full');
  });
  await sleep(700);
  await page.evaluate(() => window.__antiVoid.game.select('o_cat'));
  await sleep(900);
  await clickText('Поведение');
  await sleep(600);
  // The full editor shows a rule as its sentence: a click opens it in the logic window.
  if (!(await page.$('.object-picker'))) {
    await clickText('Когда по объекту кликнут', 'button, [role="button"], .rule-sentence, div, p');
    await sleep(1500);
  }
  await shot('10-rule-target');
  if (!(await page.$('.object-picker .action-picker-btn'))) fail('no object picker in the rule');
  else {
    await page.evaluate(() => document.querySelector('.object-picker .action-picker-btn').click());
    await sleep(700);
    await shot('11-picker-open');
    await film('picker-search', async () => {
      await sleep(200);
      await page.type('.object-picker .tree-search input', 'стол', { delay: 110 });
      await sleep(600);
    }, 12, 110);
    await shot('12-picker-search');
    await page.evaluate(() => [...document.querySelectorAll('.object-picker .pick-group-name')].find((b) => b.textContent.includes('Столик в углу'))?.click());
    await sleep(900);
    const target = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('o_cat').rules[0].actions[0].target);
    if (target?.id !== 'g_corner') fail(`picking «Столик в углу» set the target to ${JSON.stringify(target)}`);
    await shot('13-picked-group');
  }

  // ── a group's own form: «Место | Поведение | Ещё», turn round its point, rules in «Логика» ──
  await page.evaluate(() => window.__antiVoid.game.selectGroup('g_tables'));
  await sleep(1000);
  if (!(await page.$('[data-editor-view="group"]'))) fail('picking a group did not open its form');
  await shot('14-group-place');
  const chairBefore = (await objects()).find((x) => x.id === 'o_chair1');
  const range = await page.evaluateHandle(() => [...document.querySelectorAll('.slider')].find((l) => l.textContent.includes('Поворот'))?.querySelector('input[type="range"]'));
  if (!range.asElement()) fail('no «Поворот» slider in the group form');
  else {
    await range.asElement().focus();
    for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight');
    await sleep(1200);
    const g = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('g_tables'));
    if (Math.round(g.rotation) !== 30) fail(`the group turned by ${g.rotation}°, not 30°`);
    const chairPos = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('o_chair1').position);
    log('chair', JSON.stringify(chairBefore), '->', JSON.stringify(chairPos));
    await shot('15-group-turned');
  }
  await clickText('Поведение');
  await sleep(600);
  await shot('16-group-behavior');
  await clickText('Ещё');
  await sleep(600);
  await shot('17-group-more');
  await clickText('Поведение');
  await sleep(500);
  // «+ правило» in «Взаимодействие» opens «Логика» for the group; «+ Добавить правило» there gives it one.
  await page.evaluate(() => {
    const view = document.querySelector('[data-editor-view="group"]');
    const b = [...view.querySelectorAll('button')].find((x) => /правил/i.test(x.textContent));
    b?.click();
  });
  await sleep(1200);
  await clickText('Добавить правило').catch(() => fail('no «Добавить правило» in the group\'s «Логика»'));
  await sleep(1200);
  const rules = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('g_tables').rules.length);
  if (rules !== 1) fail(`the group has ${rules} rules after «Добавить правило»`);
  await shot('18-group-logic');

  // ── in play: a click on a lamp sets off the «Свет» group's rule, which turns «Столики» whole ──
  await page.evaluate(() => {
    const client = window.__antiVoid.screen.get().session.client;
    const light = client.state.getObject('g_light');
    client.updateObject({ ...light, rules: [{ id: 'r_light', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'turnObject', relative: true, degrees: 45, seconds: 1.2, ease: 'smooth', target: { kind: 'object', id: 'g_tables' } }, { type: 'setVar', scope: 'group', name: 'clicks', op: 'add', value: 1 }], cooldown: 0.5 }] });
  });
  await sleep(600);
  const turnedBefore = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('g_tables').rotation);
  await clickText('Готово');
  await sleep(1500);
  await page.evaluate(() => window.__antiVoid.game.setCameraLocked?.(true));
  await film('play-click-lamp', async () => {
    await sleep(300);
    await clickObject('o_lamp1', 2200);
  }, 24, 110);
  const after = await page.evaluate(() => {
    const s = window.__antiVoid.screen.get().session.client.state;
    return { rot: s.getObject('g_tables').rotation, clicks: s.getObject('g_light').localVars.clicks };
  });
  log('play click', JSON.stringify({ turnedBefore, ...after }));
  if (Math.round(after.rot - turnedBefore) !== 45) fail(`a click on a lamp did not turn «Столики» by 45°: ${turnedBefore} -> ${after.rot}`);
  if (after.clicks !== 1) fail(`the «Свет» group's variable is ${after.clicks}`);
  await shot('19-play-turned');

  // The double click's events are made up in the page: no real pointer to capture, which is fine.
  const real = errors.filter((m) => !m.includes('setPointerCapture'));
  if (real.length) fail(`page errors: ${real.slice(0, 5).join(' | ')}`);
  log(failed ? `${failed} failed` : 'all good');
} finally {
  await browser.close();
}

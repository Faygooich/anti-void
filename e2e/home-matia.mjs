// The live Матия of the home screen: looks at the cursor, flinches from pokes, reacts by zone,
// sulks after ten pokes and makes up after a stroke, gets squeezed, gives a high five, climbs the
// idle ladder (bored → impatient → asleep → gone → back) on a sped-up clock, stretches limbs,
// is picked up and thrown, goes out onto the page and has guests, gets caught doing its
// own things; the chip shows the usual avatar. Screenshots of the stage in e2e/out/home-matia.
// Uses the Pages edition: npx vite --mode pages --port 5191
//   BASE=http://localhost:5191/ node e2e/home-matia.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5191/';
const CLOCK = 10;
const OUT = 'e2e/out/home-matia';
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
});
const errors = [];
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const stageRect = () =>
  page.evaluate(() => {
    const r = document.querySelector('.home-matia').getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
/** The stage and a margin around it, so a Матия walking off is seen leaving. */
const shot = async (name) => {
  const r = await stageRect();
  await page.screenshot({ path: `${OUT}/${name}.png`, clip: { x: r.x + r.w / 2 - 210, y: r.y - 10, width: 420, height: r.h + 70 } });
  log('shot', name);
};
const state = () =>
  page.evaluate(() => {
    const c = window.__homeMatia;
    return { stage: c.stage, away: c.away, sulk: !!c.sulk, playing: c.playing?.id ?? null, emote: c.renderer.emote, privately: !!c.privately, x: c.pos.x, y: c.pos.y, mode: c.mode, on: c.on.kind, level: c.pokes.level, lying: !!c.lying, outing: c.outing?.place ?? null, guests: c.guests.map((g) => g.state) };
  });
/** Screen point of a part: the neck, the chest, a hand, a foot. */
const handle = (name) =>
  page.evaluate((n) => {
    const c = window.__homeMatia;
    return c.screenOf(c.renderer.handles()[n]);
  }, name);
const setTemper = (id) =>
  page.evaluate((p) => {
    const c = window.__homeMatia;
    c.setCharacter({ ...c.renderer.data, profileId: p, customProfile: null });
    c.resetHost();
    c.pos.copy(c.view.homePoint());
    // Outings and visits only when a step asks for them.
    c.nextOuting = 1e9;
    c.nextGuest = 1e9;
  }, id);
/** The whole page, for the Матия out on it. */
const page_ = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const waitStage = async (want, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await state();
    if (want(s)) return s;
    await sleep(200);
  }
  return null;
};
const tap = async (p) => {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await sleep(60);
  await page.mouse.up();
};
const headPoint = async () => {
  const neck = await handle('neck');
  const top = await handle('headTop');
  return { x: (neck.x + top.x) / 2, y: (neck.y + top.y) / 2 };
};
const bellyPoint = async () => {
  const neck = await handle('neck');
  const hips = await handle('hips');
  return { x: (neck.x + hips.x) / 2, y: neck.y + (hips.y - neck.y) * 0.55 };
};

await page.goto(`${BASE}?e2e=1&matiaClock=${CLOCK}`).catch(() => page.goto(`${BASE}?e2e=1&matiaClock=${CLOCK}`));
await page.waitForFunction(() => window.__homeMatia && document.querySelector('.home-matia'), { timeout: 60000 });
await sleep(1500);
await shot('01-start');

// ── Gaze: the head follows the cursor up-left and down-right, the body turns to it.
const r = await stageRect();
await page.mouse.move(r.x - 250, r.y - 60);
await sleep(900);
await shot('02-look-up-left');
const faceL = await page.evaluate(() => window.__homeMatia.facing);
await page.mouse.move(r.x + r.w + 250, r.y + r.h + 40);
await sleep(900);
await shot('03-look-down-right');
const faceR = await page.evaluate(() => window.__homeMatia.facing);
if (faceL === faceR) fail(`facing did not follow the cursor (${faceL} / ${faceR})`);

// ── The chip shows the same avatar as the guestbook and "Мои Матии" (a tile with the head or a letter).
if (!(await page.evaluate(() => !!document.querySelector('.matia-chip .matia-chip-avatar')))) fail('no avatar on the chip');
{
  const chip = await page.evaluate(() => {
    const r = document.querySelector('.matia-chip').getBoundingClientRect();
    return { x: r.left - 6, y: r.top - 6, width: r.width + 12, height: r.height + 12 };
  });
  await page.screenshot({ path: `${OUT}/03b-chip-avatar.png`, clip: chip });
}

// ── Pokes on the calm temperament: a flinch, an emote, the zone reaction. (A poke is forgotten
// every 3 s; the driver can be slower than that between taps, so forgetting waits for this part.)
await page.evaluate(() => {
  const l = window.__homeMatia.pokes;
  l.__decay = l.decay;
  l.decay = () => {};
});
await setTemper('calm');
await sleep(400);
const head = await headPoint();
const part = await page.evaluate((p) => window.__homeMatia.partAt(p.x, p.y), head);
log('part under head point', part);
if (part !== 'head') fail(`hit test found ${part} instead of head`);
await tap(head);
await sleep(120);
await shot('04-poke-flinch');
await tap(head);
await sleep(200);
log('after 2 pokes', await state());
await tap(head);
await sleep(300);
const s3 = await state();
log('after 3 pokes', s3);
if (s3.level !== 3) fail(`poke ladder at ${s3.level}`);

// ── Tragic: ten pokes → faint, then a sulk turned away; a stroke on the head makes up.
await setTemper('tragic');
await sleep(300);
for (let i = 0; i < 10; i++) {
  await tap(await bellyPoint());
  await sleep(150);
}
await sleep(1300);
await shot('05-tragic-finale-faint');
await page.waitForFunction(() => window.__homeMatia.sulk, { timeout: 8000 }).catch(() => fail('tragic did not sulk after ten pokes'));
await sleep(600);
await shot('06-tragic-sulk');
// The sulker lies or stands turned away; stroke its head gently back and forth.
const hp = await headPoint();
log('under head while sulking', await page.evaluate((p) => window.__homeMatia.partAt(p.x, p.y), hp));
await page.mouse.move(hp.x, hp.y);
await page.mouse.down();
for (let i = 0; i <= 24; i++) {
  await page.mouse.move(hp.x + 8 * Math.sin(i * 0.8), hp.y + 2 * Math.cos(i));
  await sleep(40);
}
await page.mouse.up();
await sleep(400);
const madeUp = await state();
log('after stroke', madeUp);
if (madeUp.sulk) fail('a stroke did not end the sulk');
await sleep(500);
await shot('07-tragic-made-up');

await page.evaluate(() => {
  const l = window.__homeMatia.pokes;
  l.decay = l.__decay;
});

// ── Squeeze: held still on the body it flattens, and hops on release.
await setTemper('energetic');
await sleep(400);
const belly = await bellyPoint();
await page.mouse.move(belly.x, belly.y);
await page.mouse.down();
await sleep(1000);
await shot('08-squeezed');
await page.mouse.up();
await sleep(150);
await shot('09-squeeze-release');

// ── High five: hover beside a hand, the palm rises; a click claps.
await setTemper('calm');
await sleep(600);
const hand = await handle('handR');
await page.mouse.move(hand.x + 30, hand.y + 5);
await sleep(300);
// Hovering beside the hand (a tiny jiggle, as a real hand on a mouse does, so it doesn't nod off).
// The Матия turns to the cursor, so the hand is looked up again each time.
for (let i = 0; i < 25 && !(await page.evaluate(() => window.__homeMatia.highFive.up)); i++) {
  const h = await handle('handR');
  const l = await handle('handL');
  const out = h.x >= l.x ? h : l;
  await page.mouse.move(out.x + (h.x >= l.x ? 26 : -26) + (i % 2), out.y + 4);
  await sleep(200);
}
await sleep(500);
await shot('10-high-five-ready');
const up = await page.evaluate(() => window.__homeMatia.highFive.up);
log('high five', await page.evaluate((h) => {
  const c = window.__homeMatia;
  const hands = c.renderer.handles();
  return { up: c.highFive.up, near: c.highFive.near, under: c.partAt(h.x + 32, h.y + 6), stage: c.stage, playing: c.playing?.id ?? null, handR: c.screenOf(hands.handR), handL: c.screenOf(hands.handL), ptr: c.pointer };
}, hand));
if (!up) fail('the palm did not rise for a high five');
else {
  await page.mouse.down();
  await page.mouse.up();
  await sleep(250);
  await shot('11-high-five-clap');
}

// ── The idle ladder on a ×10 clock: bored 1.5 s, impatient 3 s, asleep 6 s, gone 18 s.
await setTemper('grandpa');
await page.mouse.move(r.x + r.w + 200, r.y + 30);
await page.evaluate(() => (window.__homeMatia.idleFor = 0));
const waitStage_ = async (want, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await state();
    if (want(s)) return s;
    await sleep(200);
  }
  return null;
};
if (!(await waitStage((s) => s.stage === 'impatient', 8000))) fail('never got impatient');
await sleep(1500);
await shot('12-grandpa-impatient');
if (!(await waitStage((s) => s.stage === 'asleep', 10000))) fail('never fell asleep');
await sleep(2500);
await shot('13-grandpa-asleep');
if (!(await waitStage((s) => s.away === 'leaving' || s.away === 'gone', 20000))) fail('never left');
await sleep(2500);
await shot('14-grandpa-leaving');
if (!(await waitStage((s) => s.away === 'gone', 20000))) fail('never got out of the frame');
await shot('15-grandpa-gone');
await page.mouse.move(r.x + r.w / 2, r.y - 80);
await sleep(100);
await page.mouse.move(r.x + r.w / 2 + 10, r.y - 80);
if (!(await waitStage((s) => s.away === 'no', 25000))) fail('never came back');
await sleep(500);
await shot('16-grandpa-back');

// ── Void Spirit leaves by thinning out; the mime walks down into the floor.
for (const [id, name] of [['voidSpirit', 'spirit'], ['mime', 'mime']]) {
  await setTemper(id);
  await page.evaluate(() => {
    const c = window.__homeMatia;
    c.idleFor = 0;
    c.stage = 'awake';
  });
  if (!(await waitStage((s) => s.away === 'leaving', 30000))) fail(`${name} never left`);
  await sleep(id === 'mime' ? 1100 : 450);
  await shot(`17-${name}-leaving`);
  if (!(await waitStage((s) => s.away === 'gone', 10000))) fail(`${name} never vanished`);
  await page.mouse.move(r.x + r.w / 2 + 40, r.y - 70);
  await page.mouse.move(r.x + r.w / 2 + 60, r.y - 70);
  if (!(await waitStage((s) => s.away === 'no', 15000))) fail(`${name} never came back`);
  await sleep(300);
  await shot(`18-${name}-back`);
}

// ── Caught doing its own thing: the grandpa exercises like a young man, then grabs his back.
await setTemper('grandpa');
await page.evaluate(() => window.__homeMatia.startPrivate());
await sleep(1500);
await shot('19-grandpa-privately');
await sleep(300);
await page.mouse.move(r.x + 30, r.y + 30);
await page.mouse.move(r.x + 40, r.y + 40);
await sleep(700);
await shot('20-grandpa-caught');
const caught = await state();
log('caught', caught);
if (caught.privately) fail('was not caught');

// ── Keys 1–4 play the own emotes, as in the game.
await setTemper('diva');
await page.keyboard.press('Digit1');
await sleep(200);
const key = await state();
if (key.playing !== 'airKiss') fail(`key 1 played ${key.playing}`);

// ══ Stage 4: pulling a limb stretches it like rubber; too far and it slips out and whips back. ══
await setTemper('calm');
await sleep(500);
{
  const hand = await handle('handR');
  const neck = await handle('neck');
  const dir = hand.x >= neck.x ? 1 : -1;
  await page.mouse.move(hand.x, hand.y - 2);
  await page.mouse.down();
  // An arm is short: 3 px steps, stopping well before it slips (×2.2).
  for (let i = 1; i <= 9; i++) {
    await page.mouse.move(hand.x + dir * i * 3, hand.y - 2 + i);
    await sleep(40);
  }
  await sleep(250);
  await shot('25-stretch-arm');
  const st = await page.evaluate(() => ({ active: window.__homeMatia.stretch?.active, scale: window.__homeMatia.stretch?.scale.value }));
  log('stretched', st);
  if (!st.active || !(st.scale > 1.3)) fail(`arm did not stretch (${JSON.stringify(st)})`);
  await page.mouse.up();
  await sleep(90);
  await shot('26-stretch-snapback');
  await sleep(1500);
  if (await page.evaluate(() => !!window.__homeMatia.stretch)) fail('the stretch never settled');
  // Too far: slips out.
  const hand2 = await handle('handR');
  await page.mouse.move(hand2.x, hand2.y - 2);
  await page.mouse.down();
  let slipped = false;
  for (let i = 1; i <= 16 && !slipped; i++) {
    await page.mouse.move(hand2.x + dir * i * 14, hand2.y + i * 2);
    await sleep(30);
    slipped = await page.evaluate(() => !!window.__homeMatia.stretch && !window.__homeMatia.stretch.active);
  }
  await page.mouse.up();
  log('slipped', slipped);
  if (!slipped) fail('an overstretched arm did not slip out');
}
// The head pulls the whole body up like a spring.
await sleep(1500);
{
  const hp = await headPoint();
  await page.mouse.move(hp.x, hp.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(hp.x, hp.y - i * 6);
    await sleep(40);
  }
  await sleep(200);
  await shot('27-head-pulled');
  await page.mouse.up();
  await sleep(1200);
}

// ══ Stage 5: picked up by the body, dangling, thrown; lands on the page's floors. ══
await setTemper('funny');
await sleep(500);
{
  const b = await bellyPoint();
  await page.mouse.move(b.x, b.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(b.x + i * 25, b.y - i * 12);
    await sleep(40);
  }
  await sleep(300);
  const held = await state();
  if (held.mode !== 'carried') fail(`not picked up (${held.mode})`);
  await page_('28-carried-airplane');
  for (let i = 1; i <= 5; i++) {
    await page.mouse.move(b.x + 200 + i * 60, b.y - 96 - i * 10);
    await sleep(16);
  }
  await page.mouse.up();
  await sleep(250);
  await page_('29-thrown');
  const landed = await page
    .waitForFunction(() => window.__homeMatia.mode === 'ground', { timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  const s = await state();
  log('landed', s.on, s.mode);
  if (!landed) fail('never landed');
  await sleep(300);
  await page_('30-landed');
  if (!(await waitStage((x) => x.on === 'home' && Math.abs(x.x) < 1.5 && x.mode === 'ground' && !x.lying, 20000))) fail('never came home after the throw');
}
// The tragic one, dropped from high up, stays flat until comforted.
await setTemper('tragic');
await sleep(300);
await page.evaluate(() => {
  const c = window.__homeMatia;
  c.pos.y += 6;
  c.mode = 'fly';
  c.vel.set(0, -8, 0);
});
await page.waitForFunction(() => window.__homeMatia.mode === 'ground', { timeout: 8000 }).catch(() => {});
await sleep(1200);
const flat = await state();
log('tragic after a fall', flat.lying);
await page_('31-tragic-flat');
if (!flat.lying) fail('the tragic one did not stay down');
else {
  const cp = await page.evaluate(() => {
    const c = window.__homeMatia;
    return c.screenOf(c.renderer.handles().chestTop);
  });
  await page.mouse.move(cp.x, cp.y);
  await page.mouse.down();
  for (let i = 0; i <= 24; i++) {
    await page.mouse.move(cp.x + 8 * Math.sin(i * 0.8), cp.y);
    await sleep(40);
  }
  await page.mouse.up();
  await sleep(900);
  if ((await state()).lying) fail('a stroke did not get the tragic one up');
}
// The spirit floats where it's let go; the mime finds an invisible step.
for (const id of ['voidSpirit', 'mime']) {
  await setTemper(id);
  await sleep(500);
  const b = await bellyPoint();
  await page.mouse.move(b.x, b.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(b.x + i * 15, b.y - i * 14);
    await sleep(50);
  }
  await page.mouse.up();
  await sleep(400);
  const s = await state();
  log(id, 'let go:', s.mode);
  if (s.mode !== 'float') fail(`${id} fell instead of ${id === 'mime' ? 'stepping down' : 'floating'}`);
  await page_(`32-${id}-let-go`);
  if (!(await waitStage((x) => x.mode === 'ground', 15000))) fail(`${id} never got down`);
  await sleep(1500);
}

// Dropping in from the top on arrival (?matiaDrop).
await page.goto(`${BASE}?e2e=1&matiaClock=${CLOCK}&matiaDrop=1`);
await page.waitForFunction(() => window.__homeMatia, { timeout: 60000 });
await sleep(350);
await page_('33-drop-in');
if (!(await waitStage((x) => x.mode === 'ground' && x.on === 'home', 6000))) fail('did not land after dropping in');
await sleep(800);
await page_('34-dropped-in-greets');

// ══ Stage 6: out on the page — favourite spots of a few temperaments. ══
for (const [id, place] of [
  ['calm', 'guestbook'],
  ['confident', 'title'],
  ['energetic', 'buttons'],
  ['funny', 'hang'],
  ['mime', 'chair'],
  ['voidSpirit', 'hover'],
  ['butler', 'doorman'],
  ['diva', 'news'],
]) {
  await setTemper(id);
  await page.mouse.move(40, 780);
  await sleep(300);
  await page.evaluate((p) => window.__homeMatia.goTo(p, window.__homeMatia.time + 30), place);
  const ok = await waitStage((x) => x.outing && x.mode !== 'jump', 6000);
  await sleep(1800);
  const s = await state();
  log(`${id} → ${place}:`, s.mode, s.on);
  if (!ok) fail(`${id} did not go to ${place}`);
  await page_(`35-${id}-${place}`);
  if (place === 'hang' && s.mode !== 'hang') fail('funny is not hanging from the button');
  // A click on the empty stage calls it home.
  const r2 = await stageRect();
  await page.mouse.click(r2.x + r2.w / 2, r2.y + 20);
  if (!(await waitStage((x) => x.on === 'home' && x.mode === 'ground' && !x.outing && Math.abs(x.x) < 1.5, 15000))) fail(`${id} did not come home when called`);
}

// ══ Stage 6: the other Матии drop by; a scene of two; clicking a guest makes it the active one. ══
await setTemper('butler');
await page.mouse.move(40, 780);
const came = await page.evaluate(() => {
  const c = window.__homeMatia;
  const base = c.renderer.data;
  const mk = (id, name, profileId) => ({ ...structuredClone(base), id, name, profileId });
  c.setOthers([mk('g-sleepwalker', 'Лунатик', 'sleepwalker'), mk('g-counter', 'Счётчик', 'counter')]);
  window.__chosen = [];
  c.opts.onChoose = (id) => window.__chosen.push(id);
  c.stage = 'awake';
  c.idleFor = 0;
  c.spawnGuest(false);
  return c.guests.length;
});
if (!came) fail('no guest came');
await page.waitForFunction(() => window.__homeMatia.guests.some((g) => g.state === 'scene'), { timeout: 15000 }).catch(() => fail('no scene of two'));
await sleep(700);
await page_('36-guest-scene');
log('scene', await state());
const gp = await page.evaluate(() => {
  const c = window.__homeMatia;
  const g = c.guests[0];
  return c.screenOf(g.renderer.handles().chestTop);
});
await tap(gp);
await sleep(300);
const picked = await page.evaluate(() => window.__chosen);
log('chosen', picked);
if (!picked.length) fail('clicking a guest did not choose it');
else {
  // What the app does on choosing: the guest takes over, the old one walks off.
  await page.evaluate(() => {
    const c = window.__homeMatia;
    c.setCharacter(c.guests.find((g) => g.id === window.__chosen[0]).character);
  });
  await sleep(700);
  await page_('37-guest-takes-over');
  const who = await page.evaluate(() => window.__homeMatia.renderer.data.id);
  if (who !== picked[0]) fail(`active Матия is ${who}`);
}

// ── An unread update: now and then the Матия looks and points at the "What's new" card.
await setTemper('calm');
await page.evaluate(() => {
  const c = window.__homeMatia;
  c.nextNews = 0;
  c.newsUntil = 0;
  c.stage = 'awake';
});
await sleep(1600);
const pointing = await page.evaluate(() => window.__homeMatia.point.value);
log('pointing at news', pointing.toFixed(2));
if (!(await page.evaluate(() => !!document.querySelector('.whats-new')))) log('(no unread update card on this build — skipped)');
else if (pointing < 0.5) fail('did not point at the unread update');
else await shot('21-points-at-news');

// ── Long time no see: found asleep, woken by the mouse, very glad.
await page.evaluate(() => {
  localStorage.setItem('anti-void.homeLastVisit', String(Date.now() - 5 * 86_400_000));
});
await page.reload();
await page.waitForFunction(() => window.__homeMatia && document.querySelector('.home-matia'), { timeout: 60000 });
await sleep(900);
const sleeping = await state();
log('after 5 days away', sleeping.stage);
if (sleeping.stage !== 'asleep') fail('was not found asleep after days away');
await shot('22-found-asleep');
await sleep(900);
await page.mouse.move(300, 300);
await page.mouse.move(320, 310);
await sleep(700);
const woke = await state();
log('woken', woke.stage, woke.playing);
if (woke.stage !== 'awake') fail('did not wake up');
await shot('23-woken-glad');

// ── Phone width: the wide picture must not make the page scroll sideways.
await page.setViewport({ width: 375, height: 740 });
await sleep(600);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
log('phone overflow px', overflow);
if (overflow > 0) fail(`page scrolls sideways on a phone by ${overflow}px`);
await page.screenshot({ path: `${OUT}/24-phone.png` });

if (errors.length) fail(`page errors:\n${errors.join('\n')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();

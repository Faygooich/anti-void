/* global process, fetch, Buffer, console */
// Everything a film needs from outside, into tools/promo/.local:
// - players' active Матии and their stickers (public profiles; av.mjs of the antivoid-site skill
//   signs in as @faygooich, read only),
// - the site's home guestbook and its authors' looks (avatar + frame, /api/looks),
// - rooms: a .subspace file, or a subspace on the site by its @handle (read only),
// - every picture they reference (/api/assets/<id>, public),
// - the CC0 sound packs (Kenney).
// Nothing is ever written to the site.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { LOCAL, REPO } from './paths.mjs';

const SITE = process.env.AV_BASE ?? 'https://anti-void.ru';
const AV = join(REPO, '.claude/skills/antivoid-site/scripts/av.mjs');
const ASSETS = join(LOCAL, 'assets');
const PLAYERS = join(LOCAL, 'players');
const ROOMS = join(LOCAL, 'rooms');

const av = (...args) => JSON.parse(execFileSync(process.execPath, [AV, ...args], { maxBuffer: 1 << 28 }).toString());
const ids = (x) => [...new Set(JSON.stringify(x).match(/[0-9a-f]{64}/g) ?? [])];

async function assets(list) {
  mkdirSync(ASSETS, { recursive: true });
  let n = 0;
  for (const id of list) {
    if (existsSync(join(ASSETS, id))) continue;
    const r = await fetch(`${SITE}/api/assets/${id}`);
    if (!r.ok) continue;
    writeFileSync(join(ASSETS, id), Buffer.from(await r.arrayBuffer()));
    writeFileSync(join(ASSETS, `${id}.mime`), r.headers.get('content-type') ?? 'image/png');
    n++;
  }
  return n;
}

/** The first promo kept its data in .local/matias: moved to the shared layout once. */
function migrate() {
  const old = join(LOCAL, 'matias');
  if (!existsSync(old)) return;
  mkdirSync(ASSETS, { recursive: true });
  mkdirSync(PLAYERS, { recursive: true });
  if (existsSync(join(old, 'assets'))) for (const f of readdirSync(join(old, 'assets'))) if (!existsSync(join(ASSETS, f))) renameSync(join(old, 'assets', f), join(ASSETS, f));
  for (const f of readdirSync(old).filter((f) => f.endsWith('.json'))) if (!existsSync(join(PLAYERS, f))) renameSync(join(old, f), join(PLAYERS, f));
}

export async function fetchAll(plan, { refresh = false } = {}) {
  migrate();
  mkdirSync(PLAYERS, { recursive: true });
  mkdirSync(ROOMS, { recursive: true });
  for (const nick of plan.players) {
    const file = join(PLAYERS, `${nick}.json`);
    if (refresh || !existsSync(file)) writeFileSync(file, JSON.stringify(av('raw', 'GET', `/api/users/${nick}/profile`), null, 1));
    const p = JSON.parse(readFileSync(file, 'utf8'));
    if (!p.matia) throw new Error(`@${nick}: no active Матия on the profile (${p.error ?? 'empty'})`);
    console.log(`@${nick}: ${p.matia.name}, ${await assets(ids({ matia: p.matia, stickers: p.stickers, profile: p.profile }))} new pictures`);
  }
  const gbFile = join(LOCAL, 'guestbook.json');
  if (refresh || !existsSync(gbFile)) writeFileSync(gbFile, JSON.stringify(av('guestbook'), null, 1));
  const gb = JSON.parse(readFileSync(gbFile, 'utf8'));
  const looksFile = join(LOCAL, 'looks.json');
  if (refresh || !existsSync(looksFile)) {
    const authors = [...new Set(gb.map((e) => e.authorId))];
    const r = await fetch(`${SITE}/api/looks?ids=${authors.join(',')}`);
    writeFileSync(looksFile, JSON.stringify(await r.json(), null, 1));
  }
  console.log(`guestbook: ${gb.length} entries, ${await assets([...ids(gb), ...ids(JSON.parse(readFileSync(looksFile, 'utf8')))])} new pictures`);
  for (const [key, room] of Object.entries(plan.rooms)) {
    if (room.file) {
      const to = join(ROOMS, `${key}.subspace`);
      if (refresh || !existsSync(to)) copyFileSync(room.file, to);
      console.log(`room ${key}: ${room.file}`);
    } else if (room.handle) {
      const to = join(ROOMS, `${key}.json`);
      if (refresh || !existsSync(to)) writeFileSync(to, JSON.stringify(av('subspace', `@${room.handle.replace(/^@/, '')}`, '--full').subspace));
      console.log(`room ${key}: @${room.handle}, ${await assets(ids(JSON.parse(readFileSync(to, 'utf8'))))} new pictures`);
    }
  }
  await sounds();
}

const PACKS = {
  'kenney_interface-sounds': 'https://kenney.nl/assets/interface-sounds',
  'kenney_impact-sounds': 'https://kenney.nl/assets/impact-sounds',
  'kenney_rpg-audio': 'https://kenney.nl/assets/rpg-audio',
};

/** Kenney's CC0 packs: the download link is read off the pack's page, the licence checked in the zip. */
async function sounds() {
  for (const [pack, page] of Object.entries(PACKS)) {
    const dir = join(LOCAL, 'sfx', pack);
    if (existsSync(join(dir, 'License.txt'))) continue;
    const html = await (await fetch(page)).text();
    const url = html.match(/https:[^"' ]+\.zip/)?.[0];
    if (!url) throw new Error(`no download on ${page}`);
    const zip = await JSZip.loadAsync(Buffer.from(await (await fetch(url)).arrayBuffer()));
    for (const [name, f] of Object.entries(zip.files)) {
      if (f.dir) continue;
      const out = join(dir, name);
      mkdirSync(join(out, '..'), { recursive: true });
      writeFileSync(out, await f.async('nodebuffer'));
    }
    const lic = readFileSync(join(dir, 'License.txt'), 'utf8');
    if (!/CC0|Creative Commons Zero/i.test(lic)) throw new Error(`${pack}: the licence is not CC0 any more, check ${join(dir, 'License.txt')}`);
    console.log(`sounds: ${pack} (CC0)`);
  }
}

#!/usr/bin/env node
/* global process, console, URL */
// The promo pipeline for Анти-пустота: a film described in tools/promo/films/<name>.ts becomes
// out/<name>.mp4 (1080×1920, 30 fps) — 3D scenes rendered on the game's own code, live scenes played
// in the real game, a hand-drawn paper-and-ink layer, cut on the track's measured beats and hits.
//
//   node tools/promo/promo.mjs analyze <film>          track: tempo, beat grid, hits, loudness map
//   node tools/promo/promo.mjs plan <film>             the film's timeline (checks scenes meet)
//   node tools/promo/promo.mjs fetch <film> [--refresh] players, guestbook, looks, rooms, sounds (read only)
//   node tools/promo/promo.mjs contact <film> <room>   4 views of a room + its objects (ids, places)
//   node tools/promo/promo.mjs draft <film> [--only 03-room,05-live] [--scale 0.5]
//   node tools/promo/promo.mjs final <film>            full 1080×1920 + mix + copy under 30 MB
//   node tools/promo/promo.mjs sheet <film> [--every 15]   contact sheet of the composed film
//   node tools/promo/promo.mjs measure <film> <scene id>   where the figures sit (centring check)
//   node tools/promo/promo.mjs probe <file.mp4>        size, fps, length, streams of a video
//   node tools/promo/promo.mjs stop                    stop the promo's vite servers
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { onRenderer } from './lib/browser.mjs';
import { ffmpeg, probe } from './lib/ffmpeg.mjs';
import { fetchAll } from './lib/fetch.mjs';
import { renderLive } from './lib/live.mjs';
import { mix } from './lib/mix.mjs';
import { BASE, filmDir, PROMO } from './lib/paths.mjs';
import { ensureServers, stopServers } from './lib/servers.mjs';
import { analyze, describe } from './lib/track.mjs';

const [cmd, name, ...rest] = process.argv.slice(2);
const opt = (k, d) => {
  const i = rest.indexOf(`--${k}`);
  return i >= 0 ? rest[i + 1] : d;
};
const flag = (k) => rest.includes(`--${k}`);

/** The film module bundled for Node: its maker, and the same timing and plan the page uses. */
async function load(film) {
  const src = join(PROMO, 'films', `${film}.ts`);
  if (!existsSync(src)) throw new Error(`no ${src}`);
  const dir = filmDir(film);
  mkdirSync(dir, { recursive: true });
  const outfile = join(dir, 'bundle.mjs');
  const esc = (p) => JSON.stringify(p.replace(/\\/g, '/'));
  await build({
    stdin: { contents: `export { default as make } from ${esc(src)}; export { timing, build } from ${esc(join(PROMO, 'src/film.ts'))}; export { plan } from ${esc(join(PROMO, 'src/plan.ts'))};`, resolveDir: PROMO, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
    logLevel: 'error',
  });
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
}

async function trackOf(film) {
  const m = await load(film);
  // Any timing will do to read where the track is.
  const dummy = m.timing({ duration: 600, bpm: 120, beat: 0.5, phase: 0, musicEnd: 600, onsets: [], hits: [], loudness: [] });
  return { m, film: m.make(dummy) };
}

async function getPlan(film) {
  const file = join(filmDir(film), 'track.json');
  if (!existsSync(file)) await doAnalyze(film);
  const m = await load(film);
  const f = m.build(m.make, JSON.parse(readFileSync(file, 'utf8')));
  const p = m.plan(f);
  writeFileSync(join(filmDir(film), 'plan.json'), JSON.stringify(p, null, 1));
  return p;
}

async function doAnalyze(film) {
  const { film: f } = await trackOf(film);
  const info = analyze(f.track.file, { start: f.track.start ?? 0 });
  writeFileSync(join(filmDir(film), 'track.json'), JSON.stringify(info));
  const text = describe(info);
  writeFileSync(join(filmDir(film), 'track.txt'), text);
  return text;
}

function timeline(p) {
  const rows = p.scenes.map((s) => `${s.id.padEnd(14)} ${String(s.f0).padStart(4)}-${String(s.f1).padEnd(4)} ${(s.f0 / p.fps).toFixed(2).padStart(6)}-${(s.f1 / p.fps).toFixed(2).padEnd(6)} ${s.render.padEnd(4)} in: ${s.in}`);
  return [`${p.name}: ${p.frames} frames (${(p.frames / p.fps).toFixed(2)} s), ${p.cues.length} sound cues`, ...rows].join('\n');
}

function sheet(film, every = 15) {
  const dir = join(filmDir(film), 'frames', 'film');
  const out = join(filmDir(film), 'sheet.png');
  const n = readdirSync(dir).length;
  const tiles = Math.ceil(n / every);
  const cols = 12;
  ffmpeg(['-framerate', '30', '-i', join(dir, '%05d.png'), '-vf', `select='not(mod(n\\,${every}))',scale=150:-1,tile=${cols}x${Math.ceil(tiles / cols)}`, '-frames:v', '1', out]);
  return out;
}

/** Where the non-paper pixels of a scene's frames lie (0..1 of the frame): is the figure centred? */
function measure(film, id) {
  const dir = join(filmDir(film), 'frames', id);
  const files = readdirSync(dir).sort();
  const w = 216;
  const h = 384;
  const lines = [];
  for (const k of [0, 0.25, 0.5, 0.75, 1]) {
    const f = files[Math.round(k * (files.length - 1))];
    const px = ffmpeg(['-i', join(dir, f), '-vf', `scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
    let x0 = w;
    let x1 = -1;
    let y0 = h;
    let y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        // Anything that is not the paper (#f4f3f0).
        if (Math.abs(px[i] - 244) + Math.abs(px[i + 1] - 243) + Math.abs(px[i + 2] - 240) > 40) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      }
    const r = (v, d) => (v / d).toFixed(3);
    lines.push(`${f}  x ${r(x0, w)}-${r(x1, w)} centre ${r((x0 + x1) / 2, w)}   y ${r(y0, h)}-${r(y1, h)} centre ${r((y0 + y1) / 2, h)}`);
  }
  return `${id} (paper scenes only; 0.500 = the middle, the template card's middle is y 0.547)\n${lines.join('\n')}`;
}

async function render(film, scale, only) {
  const p = await getPlan(film);
  await fetchAll(p);
  await ensureServers();
  const ids = only ? only.split(',') : null;
  const want = (s) => !ids || ids.some((x) => s.id === x || s.id.startsWith(x));
  console.log(timeline(p));
  const three = p.scenes.filter((s) => s.render === '3d' && want(s)).map((s) => s.id);
  if (three.length) console.log(await onRenderer(BASE, `promo.renderScenes(${JSON.stringify(film)}, ${scale}, ${JSON.stringify(three)})`));
  for (const s of p.live.filter(want)) await renderLive(p, s, scale);
  console.log(await onRenderer(BASE, `promo.renderFilm(${JSON.stringify(film)}, ${scale})`));
  const { out, share } = mix(p, { draft: scale < 1 });
  console.log('sheet:', sheet(film));
  return { out, share };
}

try {
  switch (cmd) {
    case 'analyze':
      console.log(await doAnalyze(name));
      break;
    case 'plan':
      console.log(timeline(await getPlan(name)));
      break;
    case 'fetch':
      await fetchAll(await getPlan(name), { refresh: flag('refresh') });
      break;
    case 'contact': {
      const p = await getPlan(name);
      await fetchAll(p);
      await ensureServers(['render']);
      const json = await onRenderer(BASE, `promo.contact(${JSON.stringify(name)}, ${JSON.stringify(rest[0])})`);
      const dir = join(filmDir(name), 'contact', rest[0]);
      writeFileSync(join(dir, 'objects.json'), json);
      ffmpeg(['-i', join(dir, '%05d.png'), '-vf', 'tile=4x1', '-frames:v', '1', join(dir, 'sheet.png')]);
      console.log(`views: ${join(dir, 'sheet.png')}\nobjects: ${join(dir, 'objects.json')}`);
      break;
    }
    case 'draft':
      await render(name, Number(opt('scale', '0.5')), opt('only'));
      break;
    case 'final':
      await render(name, 1, null);
      break;
    case 'sheet':
      console.log(sheet(name, Number(opt('every', '15'))));
      break;
    case 'measure':
      console.log(await measure(name, rest[0]));
      break;
    case 'probe': {
      const j = probe(name);
      const v = j.streams.find((x) => x.codec_type === 'video');
      const a = j.streams.find((x) => x.codec_type === 'audio');
      console.log(`${(Number(j.format.size) / 1048576).toFixed(1)} MB, ${Number(j.format.duration).toFixed(3)} s, video ${v?.codec_name} ${v?.width}×${v?.height} ${v?.r_frame_rate} fps (${v?.nb_frames} frames), audio ${a ? a.codec_name : 'NONE'}`);
      break;
    }
    case 'stop':
      stopServers();
      break;
    default:
      console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n'));
  }
} catch (e) {
  console.error('FAIL', e.message);
  process.exitCode = 1;
}

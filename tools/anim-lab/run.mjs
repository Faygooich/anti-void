#!/usr/bin/env node
/* global process, console */
/*
 * Animation lab: plays a Матия's animation headless (no Vite, no server, no browser) with the
 * game's own CharacterAnimator and writes a frame sheet, motion trails, channel curves and a lint
 * report. `npm run anim -- help` lists the commands.
 *
 * This file only builds: esbuild bundles tools/anim-lab/src/engine.ts (the game's animation
 * code, with Vite's import.meta.glob replaced by a plain file list) and the lab itself, then runs
 * the lab. With `--vs <git ref>` the engine is bundled a second time from that revision.
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// One folder per run: parallel runs (several worktrees share node_modules) never meet.
const CACHE = join(ROOT, 'node_modules/.cache/anim-lab', `run-${process.pid}-${Date.now().toString(36)}`);
mkdirSync(CACHE, { recursive: true });
process.on('exit', () => rmSync(CACHE, { recursive: true, force: true }));

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

/** import.meta.glob('dir/*.json', { eager: true, import: 'default' }) → a static import list. */
const globPlugin = {
  name: 'glob',
  setup(b) {
    b.onLoad({ filter: /[\\/]keyed[\\/]registry\.ts$/ }, async (args) => {
      let src = readFileSync(args.path, 'utf8');
      let n = 0;
      src = src.replace(/import\.meta\.glob(?:<[^>]*>)?\(\s*'([^']+)'[^)]*\)/g, (_m, pattern) => {
        const dir = resolve(dirname(args.path), dirname(pattern));
        const ext = pattern.slice(pattern.lastIndexOf('.'));
        const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(ext)).sort() : [];
        const entries = files.map((f) => {
          const name = `__g${n++}`;
          src = `import ${name} from ${JSON.stringify(join(dir, f).replace(/\\/g, '/'))};\n` + src;
          return `${JSON.stringify(f)}: ${name}`;
        });
        return `({${entries.join(', ')}})`;
      });
      return { contents: src, loader: 'ts' };
    });
  },
};

async function bundleEngine(srcRoot, out, script) {
  const engine = join(srcRoot, 'tools/anim-lab/src/engine.ts').replace(/\\/g, '/');
  const entry = join(CACHE, `entry-${Date.now()}-${Math.random().toString(36).slice(2)}.ts`);
  const scriptLine = script ? `export * as script from ${JSON.stringify(resolve(script).replace(/\\/g, '/'))};` : 'export const script = null;';
  writeFileSync(entry, `export * from ${JSON.stringify(engine)};\n${scriptLine}\n`);
  try {
    await build({
      entryPoints: [entry],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      outfile: out,
      plugins: [globPlugin],
      logLevel: 'error',
      // The engine never touches the DOM at import time; three is not reached from here.
      external: ['three'],
    });
  } finally {
    rmSync(entry, { force: true });
  }
}

/** Extracts `src/` of a git revision (plus the lab's engine entry) into the cache. */
function checkoutRef(ref) {
  const safe = ref.replace(/[^a-zA-Z0-9._-]/g, '_');
  const dir = join(CACHE, `ref-${safe}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const tar = join(CACHE, `ref-${safe}.tar`);
  execFileSync('git', ['archive', '--format=tar', '-o', tar, ref, 'src'], { cwd: ROOT });
  execFileSync('tar', ['-xf', relative(dir, tar).replace(/\\/g, '/')], { cwd: dir });
  rmSync(tar, { force: true });
  // The engine entry always comes from the working copy (a revision may predate the lab), fitted
  // to what that revision has: before the animation studio there were no emote/style tables.
  mkdirSync(join(dir, 'tools/anim-lab/src'), { recursive: true });
  const has = (f) => existsSync(join(dir, 'src/game/character', f));
  const P = '../../../src/game/character/';
  let entry = readFileSync(join(ROOT, 'tools/anim-lab/src/engine.ts'), 'utf8');
  if (!has('emoteTable.ts')) entry = entry.replace(`export { GAME_EMOTES } from '${P}emoteTable';`, `export { EMOTES as GAME_EMOTES } from '${P}emotes';`);
  if (!has('styleTable.ts')) entry = entry.replace(`export { GAME_STYLES } from '${P}styleTable';`, `export { MOTION_STYLES as GAME_STYLES } from '${P}motionStyles';`);
  if (!has('keyed/registry.ts')) entry = entry.replace(`export { KEYED_EMOTES, KEYED_STYLES } from '${P}keyed/registry';`, 'export const KEYED_EMOTES = []; export const KEYED_STYLES = [];');
  if (!has('activity/index.ts')) entry = entry.replace(`export { ACTIVITY_SETS } from '${P}activity';`, 'export const ACTIVITY_SETS = {};');
  if (!has('rig.ts') || !has('poseKit.ts')) throw new Error(`${ref} is older than the arc-limb rig (1a5b15c); the lab cannot play it`);
  writeFileSync(join(dir, 'tools/anim-lab/src/engine.ts'), entry);
  return dir;
}

const script = opt('--script');
const vs = opt('--vs');
const engineOut = join(CACHE, 'engine.mjs');
const labOut = join(CACHE, 'lab.mjs');
const jobs = [
  bundleEngine(ROOT, engineOut, script),
  build({
    entryPoints: [join(ROOT, 'tools/anim-lab/src/cli.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: labOut,
    logLevel: 'error',
  }),
];
let refOut = null;
if (vs) {
  refOut = join(CACHE, 'engine-ref.mjs');
  try {
    jobs.push(bundleEngine(checkoutRef(vs), refOut, script));
  } catch (e) {
    console.error(`anim-lab: --vs ${vs}: ${String(e.message).split(/\r?\n/)[0]}`);
    process.exit(1);
  }
}
try {
  await Promise.all(jobs);
} catch (e) {
  console.error('anim-lab: build failed —', e.message ?? e);
  process.exit(1);
}
const lab = await import(pathToFileURL(labOut).href + `?t=${Date.now()}`);
const engine = await import(pathToFileURL(engineOut).href + `?t=${Date.now()}`);
const ref = refOut ? await import(pathToFileURL(refOut).href + `?t=${Date.now()}`) : null;
await lab.main(argv, { root: ROOT, engine, ref, refName: vs ?? null });

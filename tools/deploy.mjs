// Deploys Anti-void to Amvera with seconds of downtime instead of minutes.
//
// Amvera stops the running server while it builds a push, and a full build there (npm install,
// typecheck, vite, esbuild) takes about five minutes — five minutes of "503" for everyone. So the
// build happens here instead: the source commit is checked out into a temporary worktree (the
// shared working copy, with other sessions' unfinished edits, is never touched), built and
// type-checked, and a deploy commit is made on top of it that also holds the built game (dist/)
// and the self-contained server bundle (dist-server/server.mjs), with an amvera.yml that builds
// nothing and a package.json without dependencies. Amvera then only has to restart the server.
//
// The deploy commit keeps the whole source tree and has the source commit as its first parent,
// so `git log mia/master..main` and `git show mia/master:src/config/app.ts` keep working.
// When the previous deploy isn't in the source's history it becomes the second parent: every
// push is a fast-forward, never a force push.
//
//   node tools/deploy.mjs [source-ref]      build <source-ref> (default main), push, watch the site
//   node tools/deploy.mjs [source-ref] --no-push   only build and make the deploy commit
/* global process, console, fetch, AbortSignal, setTimeout */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const REMOTE = 'mia';
const SITE = 'https://anti-void.ru';
const args = process.argv.slice(2);
const push = !args.includes('--no-push');
const ref = args.find((a) => !a.startsWith('--')) ?? 'main';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

function run(cmd, cmdArgs, opts = {}) {
  // Through a shell (npm on Windows) the command goes as one string: Node deprecates args + shell.
  const r = spawnSync(opts.shell ? [cmd, ...cmdArgs].join(' ') : cmd, opts.shell ? [] : cmdArgs, { cwd: REPO, encoding: 'utf8', stdio: opts.show ? 'inherit' : 'pipe', shell: opts.shell ?? false, ...opts });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${cmdArgs.join(' ')} failed${r.stderr ? `:\n${r.stderr}` : ''}`);
  }
  return (r.stdout ?? '').trim();
}
const git = (gitArgs, opts) => run('git', gitArgs, opts);

/** What Amvera runs instead of a build: the server bundle as it is, the database on /data. */
const AMVERA_YML = `# Made by tools/deploy.mjs: everything is built before the push, Amvera only starts the server.
meta:
  environment: node
  toolchain:
    name: npm
    version: 24
build:
  artifacts:
    "*": /
run:
  command: node dist-server/server.mjs
  containerPort: 8080
  persistenceMount: /data
`;
const PACKAGE_JSON = `${JSON.stringify({ name: 'anti-void', private: true, scripts: { start: 'node dist-server/server.mjs' } }, null, 2)}\n`;
const PACKAGE_LOCK = `${JSON.stringify({ name: 'anti-void', lockfileVersion: 3, requires: true, packages: { '': { name: 'anti-void' } } }, null, 2)}\n`;

const source = git(['rev-parse', '--verify', `${ref}^{commit}`]);
const subject = git(['log', '-1', '--format=%s', source]);
log(`source ${source.slice(0, 7)} (${ref}): ${subject.slice(0, 100)}`);
git(['fetch', REMOTE], { show: true });
const deployed = git(['rev-parse', '--verify', `${REMOTE}/master`]);

const dir = mkdtempSync(path.join(tmpdir(), 'anti-void-deploy-'));
let deployCommit;
try {
  git(['worktree', 'add', '--detach', dir, source]);
  // The dependencies are the same as the working copy's: link them rather than install again.
  symlinkSync(path.join(REPO, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  // The build scripts call tsc, vite and esbuild; npm finds them in node_modules/.bin, which an
  // install can leave out. These stand-ins on PATH run the same packages when it's missing.
  const shims = path.join(dir, '.deploy-bin');
  mkdirSync(shims);
  for (const [name, file] of Object.entries({ tsc: 'typescript/bin/tsc', vite: 'vite/bin/vite.js', esbuild: 'esbuild/bin/esbuild' })) {
    const target = path.join(REPO, 'node_modules', file);
    writeFileSync(path.join(shims, `${name}.cmd`), `@node "${target}" %*\r\n`);
    writeFileSync(path.join(shims, name), `#!/bin/sh\nexec node "${target}" "$@"\n`, { mode: 0o755 });
  }
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'; // "Path" on Windows
  const env = { ...process.env, [pathKey]: `${process.env[pathKey]}${path.delimiter}${shims}` };

  log('building (typecheck, game, server)…');
  run('npm', ['run', 'build'], { cwd: dir, show: true, shell: true, env });
  run('npm', ['run', 'build:server'], { cwd: dir, show: true, shell: true, env });
  if (!existsSync(path.join(dir, 'dist', 'index.html')) || !existsSync(path.join(dir, 'dist-server', 'server.mjs'))) {
    throw new Error('the build left no dist/index.html or dist-server/server.mjs');
  }

  writeFileSync(path.join(dir, 'amvera.yml'), AMVERA_YML);
  writeFileSync(path.join(dir, 'package.json'), PACKAGE_JSON);
  writeFileSync(path.join(dir, 'package-lock.json'), PACKAGE_LOCK);
  unlinkSync(path.join(dir, 'node_modules')); // only the link, the working copy's modules stay
  // The worktree has an index of its own: nothing here touches the shared working copy's.
  git(['-C', dir, 'add', '--force', 'dist', 'dist-server/server.mjs', 'dist-server/musicCompress.worker.mjs', 'dist-server/imageCompress.worker.mjs', 'dist-server/codecs', 'amvera.yml', 'package.json', 'package-lock.json']);
  const tree = git(['-C', dir, 'write-tree']);

  const parents = ['-p', source];
  const deployedIsAncestor = spawnSync('git', ['merge-base', '--is-ancestor', deployed, source], { cwd: REPO }).status === 0;
  if (!deployedIsAncestor) parents.push('-p', deployed);
  deployCommit = git(['commit-tree', tree, ...parents, '-m', `Deploy ${source.slice(0, 7)}: ${subject}`]);
  log(`deploy commit ${deployCommit.slice(0, 7)} (source ${source.slice(0, 7)}${deployedIsAncestor ? '' : `, previous deploy ${deployed.slice(0, 7)}`})`);
} finally {
  if (existsSync(path.join(dir, 'node_modules'))) unlinkSync(path.join(dir, 'node_modules'));
  spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: REPO });
  rmSync(dir, { recursive: true, force: true });
}

if (!push) {
  log(`not pushed (--no-push). To deploy it: git push ${REMOTE} ${deployCommit}:refs/heads/master`);
  process.exit(0);
}

/** The live server's start time, or why there is none (a status code, "no answer"). */
async function probe() {
  try {
    const res = await fetch(`${SITE}/api/info`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { up: false, what: String(res.status) };
    const info = await res.json();
    return { up: true, started: info.started ?? null, what: `${info.version}` };
  } catch {
    return { up: false, what: 'no answer' };
  }
}

const before = await probe();
git(['push', REMOTE, `${deployCommit}:refs/heads/master`], { show: true });
const pushedAt = Date.now();
log(`pushed; watching ${SITE} until the new server answers (Ctrl+C stops watching, not the deploy)`);
const since = () => `+${Math.round((Date.now() - pushedAt) / 1000)}s`;
let downAt = null;
let downFor = 0;
let last = before.up ? 'up' : before.what;
for (;;) {
  await new Promise((r) => setTimeout(r, 2000));
  const now = await probe();
  const state = now.up ? 'up' : now.what;
  if (state !== last) {
    log(`${since()} ${now.up ? `answers again (${now.what})` : `down: ${now.what}`}`);
    last = state;
  }
  if (!now.up && downAt === null) downAt = Date.now();
  if (now.up && downAt !== null) {
    downFor += Date.now() - downAt;
    downAt = null;
  }
  // A server too old to report its start time counts as new once it's back from being down.
  const fresh = now.started ? now.started !== before.started : downFor > 0;
  if (now.up && fresh) {
    log(`${since()} the new server is up (started ${now.started ?? '?'}); the site was down ${Math.round(downFor / 1000)}s in all`);
    break;
  }
  if (Date.now() - pushedAt > 20 * 60_000) {
    log('no new server after 20 minutes — check the build log in the Amvera panel');
    process.exit(1);
  }
}

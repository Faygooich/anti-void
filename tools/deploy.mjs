// Deploys Anti-void to the Aeza VPS (Paris) with seconds of downtime.
//
// The build happens here: the source commit is checked out into a temporary worktree (the shared
// working copy, with other sessions' unfinished edits, is never touched), built and type-checked,
// and only what the server runs (dist/ and dist-server/) is packed into one archive. It goes over
// SSH into /srv/anti-void/releases/<stamp>-<sha>, the /srv/anti-void/current link is switched to it
// and the anti-void service restarts. The database and uploads live in /srv/anti-void/data and are
// never touched. The last few releases stay on the server, so going back is one link switch:
//
//   ssh aeza-antivoid 'ln -sfn /srv/anti-void/releases/<old> /srv/anti-void/current && systemctl restart anti-void'
//
// What is live is kept as the local ref refs/heads/deploy/aeza (the source commit), so
// `git log deploy/aeza..main` shows what isn't deployed yet, and on the server in current/DEPLOYED.
//
//   node tools/deploy.mjs [source-ref]            build <source-ref> (default main), upload, restart, watch the site
//   node tools/deploy.mjs [source-ref] --no-push  only build and pack (the archive is left in the temp folder)
//   --hotfix        a silent hotfix: the players are told "26w43hotfix" instead of "26w43b"
//   --no-announce   don't warn the players with /sayall right before the restart
//
// The server is reached as the SSH host "aeza-antivoid" (~/.ssh/config, key ~/.ssh/anti-void-aeza).
/* global process, console, fetch, AbortSignal, setTimeout */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const HOST = process.env.DEPLOY_HOST ?? 'aeza-antivoid';
const ROOT = '/srv/anti-void';
const KEEP_RELEASES = 5;
const DEPLOY_REF = 'refs/heads/deploy/aeza';
const SITE = 'https://anti-void.ru';
const args = process.argv.slice(2);
const push = !args.includes('--no-push');
const hotfix = args.includes('--hotfix');
const announce = !args.includes('--no-announce');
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
/** Runs a shell script on the server as root. */
const remote = (script, opts) => run('ssh', ['-o', 'BatchMode=yes', HOST, 'bash -s'], { input: script, ...opts });

const source = git(['rev-parse', '--verify', `${ref}^{commit}`]);
const short = source.slice(0, 7);
const subject = git(['log', '-1', '--format=%s', source]);
log(`source ${short} (${ref}): ${subject.slice(0, 100)}`);

const work = mkdtempSync(path.join(tmpdir(), 'anti-void-deploy-'));
const dir = path.join(work, 'src');
const archive = path.join(work, 'release.tar.gz');
let version;
let failed = null;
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
  version = /APP_VERSION = '([^']+)'/.exec(readFileSync(path.join(dir, 'src', 'config', 'app.ts'), 'utf8'))?.[1];
  writeFileSync(path.join(dir, 'DEPLOYED'), `${source}\n${version ?? '?'}\n${subject}\n`);
  // Only what the server runs. Relative paths: GNU tar (Git Bash) reads "D:\…" as a remote host.
  run('tar', ['-czf', 'release.tar.gz', '-C', 'src', 'dist', 'dist-server', 'DEPLOYED'], { cwd: work });
  log(`packed ${(readFileSync(archive).length / 1024 / 1024).toFixed(1)} MB (version ${version ?? '?'})`);
} catch (e) {
  failed = e;
} finally {
  // The node_modules junction goes first: removing the folder with it still in place would wipe
  // the working copy's own node_modules.
  if (existsSync(path.join(dir, 'node_modules'))) unlinkSync(path.join(dir, 'node_modules'));
  spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: REPO });
}
if (failed) {
  rmSync(work, { recursive: true, force: true });
  throw failed;
}

if (!push) {
  log(`not uploaded (--no-push). The archive: ${archive}`);
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13); // 20261201T0215
const release = `${ROOT}/releases/${stamp}-${short}`;
log(`uploading to ${HOST}:${release}`);
run('scp', ['-q', '-o', 'BatchMode=yes', archive, `${HOST}:/tmp/anti-void-release.tar.gz`]);
remote(`set -e
mkdir -p ${release}
tar -xzf /tmp/anti-void-release.tar.gz -C ${release}
rm -f /tmp/anti-void-release.tar.gz
chown -R antivoid:antivoid ${release}
test -f ${release}/dist-server/server.mjs
`);
rmSync(work, { recursive: true, force: true });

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
// Uploaded and unpacked, so the restart is seconds away: warn everyone in every subspace now. A
// failed warning doesn't stop the deploy.
if (announce && version && before.up) {
  const r = spawnSync(process.execPath, [path.join(REPO, '.claude/skills/changelogger/scripts/announce.mjs'), version, ...(hotfix ? ['--hotfix'] : [])], { cwd: REPO, encoding: 'utf8' });
  log(r.status === 0 ? r.stdout.trim() : `the /sayall warning failed (deploying anyway): ${(r.stderr || r.stdout).trim()}`);
}
const previous = remote(`readlink ${ROOT}/current || true`);
remote(`set -e
ln -sfn ${release} ${ROOT}/current
systemctl restart anti-void
# Keep the newest ${KEEP_RELEASES} releases and whatever was live before this one.
cd ${ROOT}/releases
ls -1d */ | sed 's#/$##' | sort | head -n -${KEEP_RELEASES} | while read -r old; do
  [ "${ROOT}/releases/$old" = "${previous}" ] || rm -rf "$old"
done
`);
git(['update-ref', DEPLOY_REF, source]);
const restartedAt = Date.now();
log(`switched current -> ${path.posix.basename(release)} (was ${previous ? path.posix.basename(previous) : 'nothing'}); watching ${SITE}`);
const since = () => `+${Math.round((Date.now() - restartedAt) / 1000)}s`;
let downAt = null;
let downFor = 0;
let last = before.up ? 'up' : before.what;
for (;;) {
  await new Promise((r) => setTimeout(r, 1000));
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
  const fresh = now.started ? now.started !== before.started : downFor > 0;
  if (now.up && fresh) {
    log(`${since()} the new server is up (started ${now.started ?? '?'}); the site was down ${Math.round(downFor / 1000)}s in all`);
    break;
  }
  if (Date.now() - restartedAt > 3 * 60_000) {
    log(`no new server after 3 minutes. Its log: ssh ${HOST} 'journalctl -u anti-void -n 80'`);
    log(previous ? `to go back: ssh ${HOST} 'ln -sfn ${previous} ${ROOT}/current && systemctl restart anti-void'` : '');
    process.exit(1);
  }
}

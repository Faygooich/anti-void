/* global fetch, AbortSignal, setTimeout, process, console */
// The two pages the promo renders through: the renderer (vite.config.ts, :5195) and the real game
// on the virtual clock for live shots (vite.live.config.ts --mode pages, :5297). Started detached
// when not up, their PIDs kept in .local/servers.json so `stop` ends only them.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, LIVE_BASE, LIVE_PORT, LOCAL, PORT, REPO } from './paths.mjs';

const PORTS = [PORT, LIVE_PORT];

const FILE = join(LOCAL, 'servers.json');
const SERVERS = [
  { name: 'render', url: BASE, args: ['--config', 'tools/promo/vite.config.ts'] },
  { name: 'live', url: LIVE_BASE, args: ['--config', 'tools/promo/vite.live.config.ts', '--mode', 'pages'] },
];

async function up(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    return r.ok;
  } catch {
    return false;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function ensureServers(which = ['render', 'live']) {
  mkdirSync(LOCAL, { recursive: true });
  const pids = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  for (const s of SERVERS.filter((x) => which.includes(x.name))) {
    if (await up(s.url)) continue;
    const log = openSync(join(LOCAL, `server-${s.name}.log`), 'a');
    // vite's own node process (not npx through a shell): its PID is the server's, so stop ends it.
    const child = spawn(process.execPath, [join(REPO, 'node_modules/vite/bin/vite.js'), ...s.args], { cwd: REPO, detached: true, stdio: ['ignore', log, log], windowsHide: true });
    child.unref();
    pids[s.name] = child.pid;
    writeFileSync(FILE, JSON.stringify(pids));
    process.stdout.write(`starting ${s.name} server`);
    // The first request after a config change re-optimises dependencies: give it time.
    const until = Date.now() + 180000;
    while (Date.now() < until && !(await up(s.url))) {
      await sleep(1000);
      process.stdout.write('.');
    }
    console.log(await up(s.url) ? ' up' : ' FAILED (see .local/server-*.log; a port taken by another session?)');
  }
}

/**
 * Also finds a promo vite left listening on our ports by an earlier run (its npx parent gone, so
 * not in servers.json) — only processes whose command line is one of our two configs.
 */
function orphans() {
  if (process.platform !== 'win32') return [];
  const script = `foreach ($p in ${PORTS.join(',')}) { foreach ($c in Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue) { $x = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"; if ($x.CommandLine -match 'tools/promo/vite') { $c.OwningProcess } } }`;
  try {
    return execFileSync('powershell', ['-NoProfile', '-Command', script]).toString().split(/\s+/).filter(Boolean).map(Number);
  } catch {
    return [];
  }
}

export function stopServers() {
  for (const pid of orphans()) {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      console.log('stopped promo vite', pid);
    } catch {
      /* gone */
    }
  }
  if (!existsSync(FILE)) return;
  const pids = JSON.parse(readFileSync(FILE, 'utf8'));
  for (const [name, pid] of Object.entries(pids)) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(-pid);
      console.log('stopped', name, pid);
    } catch {
      /* already gone */
    }
  }
  writeFileSync(FILE, '{}');
}

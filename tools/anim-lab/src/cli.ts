import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { AnimationProfile, CharacterData, CharacterProportions, BodyTune, MotionPart, PartTune, TunePart } from '../../../src/types/character';
import { buildFigures, figureKit, type Figure, type FigureKit } from './figure';
import { GIFT_HELP, giftAll, giftRun, giftSteps } from './gift';
import { lint, type Lint } from './lint';
import { curves, gif, motion, sheet } from './render';
import { parseSteps, simulate, type Sim } from './sim';
import type { Engine } from './types';

const HELP = `anim-lab — play a Матия's animation headless and look at it.

  npm run anim -- emote <id>            one emote from a standstill (+ how it ends)
  npm run anim -- gait <profile>        stand → walk → run → stop → jump
  npm run anim -- idle <profile> [s]    standing still (breathing, the style's idle)
  npm run anim -- activity <kind>       a busy loop (build|write|read|type): in, 9 s of it, out
  npm run anim -- seq "<steps>"         any scenario: stand|walk|run [s], jump, turn, emote <id> [s],
                                        activity <kind|off> [s] (stays on through the next steps)
                                        e.g. seq "walk 1.5, emote wave, run 1, stand 1"
  npm run anim -- all                   lint every emote and every temperament's gait (no pictures)
  npm run anim -- list                  emotes, temperaments and styles
${GIFT_HELP}

options
  --profile <id>        temperament (default: the first one that has the emote, else calm);
                        mix:idle=butler,walk=grandpa,run=mime,jump=diva[,activity=..][,home=..][,lefty] puts one together from parts
  --vs <git ref>        also play it on that revision (e.g. HEAD) and compare side by side
  --frames <n>          frames on the sheet (default 20)      --at 0.5,0.8,1.2   exact times instead
  --window a-b          seconds shown on the pictures (default: the emote ±, else everything)
  --gif                 also write anim.gif (for a human; 20 fps)
  --lint                report only, no pictures (fastest)
  --mirror              art drawn looking left (checks the F sign)
  --prop k=v,…          proportions, e.g. headSize=1.4,armLength=1.3,height=0.8
  --script <file.ts>    steps / a pose overlay / per-frame hooks (see tools/anim-lab/src/types.ts)
  --gags                let random idle gags play          --seed <n>   --fps <n> (default 60)
  --out <dir>           default e2e/out/anim-lab/<name>

files: sheet.png (frames + ghost of the previous one, red time = a warning there),
motion.png (paths of hands/feet/head, dot per 1/30 s, key poses as ghosts),
curves.png (every channel that moves; red = warnings, amber = hints), report.txt (= what is printed).`;

interface Ctx {
  root: string;
  engine: Engine;
  ref: Engine | null;
  refName: string | null;
}

interface Opts {
  profile?: string;
  frames: number;
  at?: number[];
  window?: [number, number];
  gif: boolean;
  lintOnly: boolean;
  mirror: boolean;
  prop: Partial<CharacterProportions>;
  /** --tune head.walk.lag=1,tail.idle.amp=2: «Анимации» → «Части» over the temperament (tilt in degrees). */
  tune?: BodyTune;
  gags: boolean;
  seed: number;
  fps: number;
  out?: string;
  script?: string;
  /** gift: px/s for walk/run steps. */
  speed?: number;
}

function parseOpts(argv: string[]): { pos: string[]; o: Opts } {
  const o: Opts = { frames: 20, gif: false, lintOnly: false, mirror: false, prop: {}, gags: false, seed: 7, fps: 60 };
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case '--profile':
        o.profile = next();
        break;
      case '--frames':
        o.frames = Math.max(2, Math.min(60, Number(next())));
        break;
      case '--at':
        o.at = next().split(',').map(Number);
        break;
      case '--window': {
        const [x, y] = next().split('-').map(Number);
        o.window = [x!, y!];
        break;
      }
      case '--gif':
        o.gif = true;
        break;
      case '--lint':
        o.lintOnly = true;
        break;
      case '--mirror':
        o.mirror = true;
        break;
      case '--tune': {
        const t: BodyTune = (o.tune ??= {});
        for (const kv of next().split(',')) {
          const [path, v] = kv.split('=');
          const [part, state, key] = (path ?? '').trim().split('.') as [TunePart, MotionPart, keyof PartTune];
          if (!part || !state || !key || v === undefined) throw new Error(`--tune: "${kv}" - write part.state.key=value (key: amp tilt lag jitter speed)`);
          const states = (t[part] ??= {});
          (states[state] ??= {})[key] = key === 'tilt' ? (Number(v) * Math.PI) / 180 : Number(v);
        }
        break;
      }
      case '--prop':
        for (const kv of next().split(',')) {
          const [k, v] = kv.split('=');
          (o.prop as Record<string, number>)[k!.trim()] = Number(v);
        }
        break;
      case '--gags':
        o.gags = true;
        break;
      case '--seed':
        o.seed = Number(next());
        break;
      case '--fps':
        o.fps = Math.max(10, Math.min(240, Number(next())));
        break;
      case '--out':
        o.out = next();
        break;
      case '--vs':
        i++; // handled by run.mjs
        break;
      case '--script':
        o.script = next(); // bundled by run.mjs; kept here for the run's name
        break;
      default:
        if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
        pos.push(a);
    }
  }
  return { pos, o };
}

function character(E: Engine, o: Opts): CharacterData {
  const c = E.createDefaultCharacter('lab');
  c.id = 'm_lab';
  if (o.mirror) c.artFacing = 'left';
  for (const [k, v] of Object.entries(o.prop)) {
    if (!(k in c.proportions)) throw new Error(`no proportion "${k}". Known: ${Object.keys(c.proportions).join(' ')}`);
    (c.proportions as unknown as Record<string, number>)[k] = v;
  }
  E.script?.character?.(c);
  return c;
}

/**
 * `mix:idle=butler,walk=grandpa,run=mime,jump=diva,activity=counter,lefty` — a home-made
 * temperament put together from parts (AnimationProfile.parts); parts left out are the standing one.
 */
function mixProfile(all: readonly AnimationProfile[], spec: string): AnimationProfile {
  const find = (id: string) => {
    const p = all.find((x) => x.id === id);
    if (!p) throw new Error(`no temperament "${id}" in ${spec}. Known: ${all.map((x) => x.id).join(' ')}`);
    return p;
  };
  const parts: Record<string, { from: string }> = {};
  let leftHanded = false;
  for (const bit of spec.slice(4).split(',').filter(Boolean)) {
    if (bit === 'lefty') {
      leftHanded = true;
      continue;
    }
    const [part, from] = bit.split('=');
    if (!part || !from || !['idle', 'walk', 'run', 'jump', 'activity', 'home'].includes(part)) throw new Error(`mix: "${bit}" - write part=temperament (idle, walk, run, jump, activity, home) or lefty`);
    parts[part] = { from: find(from).id };
  }
  const idle = find(parts.idle?.from ?? 'calm');
  // As composeProfile has it: the standing part's numbers and style, the walking part's walk speed.
  return { ...idle, id: 'mix', name: { ru: spec, en: spec }, walkSpeed: find(parts.walk?.from ?? idle.id).walkSpeed, parts, leftHanded };
}

function pickProfile(E: Engine, o: Opts, emote?: string): AnimationProfile {
  const p = pickBase(E, o, emote);
  return o.tune ? { ...p, bodyTune: o.tune } : p;
}

function pickBase(E: Engine, o: Opts, emote?: string): AnimationProfile {
  const all = E.BUILTIN_PROFILES;
  if (o.profile?.startsWith('mix:')) return mixProfile(all, o.profile);
  if (o.profile) {
    const p = all.find((x) => x.id === o.profile);
    if (!p) throw new Error(`no temperament "${o.profile}". Known: ${all.map((x) => x.id).join(' ')}`);
    return p;
  }
  if (emote) {
    const p = all.find((x) => x.emotes.includes(emote as never) || x.idleGags?.includes(emote as never));
    if (p) return p;
  }
  return all.find((x) => x.id === 'calm') ?? all[0]!;
}

interface Run {
  E: Engine;
  kit: FigureKit;
  profile: AnimationProfile;
  sim: Sim;
  figs: Figure[];
  lint: Lint;
}

function play(E: Engine, o: Opts, steps: string, emote?: string): Run {
  const profile = pickProfile(E, o, emote);
  const kit = figureKit(E, character(E, o));
  const ids = Object.keys(E.GAME_EMOTES);
  const parsed = parseSteps(E.script?.steps ?? steps, ids);
  const simOpts = { fps: o.fps, seed: o.seed, gags: o.gags, script: E.script };
  const sim = simulate(E, kit, profile, parsed, simOpts);
  const figs = buildFigures(kit, sim.frames, !!profile.leftHanded);
  const L = lint(sim, figs, kit);
  // The same run with every emote replaced by standing still for as long: what shows up there
  // too comes from the gait or the style, not from the emote.
  const busy = (s: { emote?: string; label: string }) => !!s.emote || s.label.startsWith('activity');
  if (sim.steps.some(busy)) {
    const plain = sim.steps
      .map((s) => (busy(s) ? (s.to > s.from ? `stand ${s.to - s.from}` : '') : s.label === 'jump' || s.label === 'turn' ? s.label : `${s.label} ${s.to - s.from}`))
      .filter(Boolean)
      .join(', ');
    const bsim = simulate(E, kit, profile, parseSteps(plain, ids), { ...simOpts, script: E.script ? { ...E.script, onFrame: undefined } : null });
    const bl = lint(bsim, buildFigures(kit, bsim.frames, !!profile.leftHanded), kit);
    const near = 2.5 / o.fps;
    for (const n of L.notes) {
      if (n.level === 'HINT') continue;
      if (bl.notes.some((b) => b.kind === n.kind && Math.abs(b.t - n.t) <= near)) {
        n.base = true;
        n.text += ' [also without the emote: the gait/style does it]';
      }
    }
  }
  return { E, kit, profile, sim, figs, lint: L };
}

const f2 = (x: number) => x.toFixed(2);
const GAIT = 'stand 1.5, walk 2.5, run 2.5, stand 2, jump, stand 1';

function windowOf(r: Run, o: Opts): [number, number] {
  const last = r.sim.frames.length - 1;
  const at = (t: number) => Math.max(0, Math.min(last, Math.round(t * r.sim.fps)));
  if (o.window) return [at(o.window[0]), at(o.window[1])];
  const emotes = r.sim.steps.filter((s) => s.emote);
  if (emotes.length === 1 && r.sim.steps.length <= 3) return [at(emotes[0]!.from - 0.15), at(emotes[0]!.to + 0.6)];
  const acts = r.sim.steps.filter((s) => s.activity);
  if (acts.length === 1 && !emotes.length && r.sim.steps.length <= 4) return [at(acts[0]!.from - 0.15), last];
  return [0, last];
}

function describe(r: Run, name: string, win: [number, number]): string[] {
  const out: string[] = [];
  const { sim, lint: L, profile } = r;
  const dur = sim.frames.length / sim.fps;
  out.push(`anim-lab · ${name} · temperament ${profile.id}${profile.style ? ` (style ${profile.style})` : ''} · ${sim.fps} fps · ${f2(dur)}s`);
  for (const s of sim.steps.filter((x) => x.emote)) {
    const def = r.E.GAME_EMOTES[s.emote!];
    const fr = sim.frames.filter((f) => f.t >= s.from && f.t < s.to + 1);
    const full = fr.filter((f) => f.emote === s.emote && f.k >= 0.99);
    const flags = [def.loop ? 'loop' : '', def.still ? 'still' : '', def.sine ? 'sine envelope' : `ease ${f2(def.ease ?? 0.3)}s`].filter(Boolean).join(', ');
    out.push(`emote ${s.emote}: ${f2(def.seconds)}s (${flags}) from ${f2(s.from)}s` + (full.length ? `; full strength ${f2(full[0]!.t)}–${f2(full[full.length - 1]!.t)}s` : '; never reaches full strength'));
  }
  for (const s of sim.steps.filter((x) => x.activity)) {
    const set = r.E.ACTIVITY_SETS[profile.id];
    const def = (set ?? r.E.ACTIVITY_SETS.calm)?.[s.activity!];
    const fr = sim.frames.filter((f) => f.t >= s.from && f.activity === s.activity && !f.emote);
    const full = fr.filter((f) => f.k >= 0.99);
    const last = sim.frames.filter((f) => f.activity === s.activity).pop();
    out.push(
      `activity ${s.activity}${set ? '' : ' (the calm set: this temperament has none)'}: lap ${f2(def?.seconds ?? 0)}s, ease ${f2(def?.ease ?? 0.3)}s, from ${f2(s.from)}s` +
        (full.length ? `; full strength ${f2(full[0]!.t)}–${f2(full[full.length - 1]!.t)}s` : '; never reaches full strength') +
        (last ? `; gone by ${f2(last.t)}s` : ''),
    );
  }
  // The window comes from the main run; a reference run may be shorter.
  const last = sim.frames.length - 1;
  const keys = L.keys.filter((k) => k.t >= sim.frames[Math.min(win[0], last)]!.t && k.t <= sim.frames[Math.min(win[1], last)]!.t);
  out.push(
    `key poses: ` +
      (keys.length
        ? keys.map((k) => `${f2(k.t)}${k.hold >= 0.05 ? ` hold ${f2(k.hold)}` : ''}${k.contacts.length ? ` [${k.contacts.join(', ')}]` : ''}`).join(' · ')
        : 'none (it never rests)'),
  );
  out.push(`peak speed: ${L.peaks.slice(0, 3).map((p) => `${p.tip} ${p.speed.toFixed(1)} m/s @${f2(p.t)}`).join(' · ')}`);
  const fx = sim.frames.flatMap((f) => f.fx.map((e) => `${f2(f.t)} ${e.kind === 'glyph' ? `"${e.text}"` : 'ring'}`));
  if (fx.length) out.push(`fx: ${fx.slice(0, 12).join(' · ')}${fx.length > 12 ? ` … (${fx.length})` : ''}`);
  for (const n of L.notes) out.push(`${n.level} ${f2(n.t)}${n.t2 !== undefined && n.t2 - n.t > 0.02 ? `–${f2(n.t2)}` : ''} ${n.text}`);
  const count = (lv: string) => L.notes.filter((n) => n.level === lv).length;
  out.push(`→ ${count('WARN')} warnings, ${count('HINT')} hints`);
  return out;
}

/** How the run differs from the same run on the reference revision. */
function compare(cur: Run, ref: Run, name: string, win: [number, number], refName: string): string[] {
  const tips = ['handL', 'handR', 'footL', 'footR', 'headTop'] as const;
  const n = Math.min(cur.figs.length, ref.figs.length);
  let max = 0;
  let at = 0;
  let which = '';
  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i++) {
    for (const tip of tips) {
      const a = cur.figs[i]!.tips[tip];
      const b = ref.figs[i]!.tips[tip];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0.005) {
        if (first < 0) first = i;
        last = i;
      }
      if (d > max) {
        max = d;
        at = i;
        which = tip;
      }
    }
  }
  // Draw order counts too: an arm moved over the head changes the picture without moving.
  const layers: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = cur.figs[i]!.armLayer;
    const b = ref.figs[i]!.armLayer;
    if (a.L !== b.L || a.R !== b.R) layers.push(i);
  }
  const out = [`── vs ${refName}:`];
  if (layers.length) out.push(`   arm draw layers differ on ${layers.length} frames, ${f2(layers[0]! / cur.sim.fps)}–${f2(layers[layers.length - 1]! / cur.sim.fps)}s`);
  if (cur.figs.length !== ref.figs.length) out.push(`   length ${f2(ref.sim.frames.length / ref.sim.fps)}s → ${f2(cur.sim.frames.length / cur.sim.fps)}s`);
  if (max < 0.001) {
    out.push(`   the same motion (no tip moved by more than 1 mm)${layers.length ? '' : ' and the same draw order'}`);
    return out;
  }
  out.push(`   differs ${f2(first / cur.sim.fps)}–${f2(last / cur.sim.fps)}s; most: ${which} ${Math.round(max * 100)}cm apart @${f2(at / cur.sim.fps)}s`);
  const mine = describe(cur, name, win).slice(1);
  const theirs = describe(ref, name, win).slice(1);
  for (const l of theirs) if (!mine.includes(l)) out.push(`   - ${l}`);
  for (const l of mine) if (!theirs.includes(l)) out.push(`   + ${l}`);
  return out;
}

function sheetFrames(r: Run, o: Opts, win: [number, number]): number[] {
  const last = r.sim.frames.length - 1;
  if (o.at) return o.at.map((t) => Math.max(0, Math.min(last, Math.round(t * r.sim.fps))));
  const [a, b] = win;
  const n = Math.min(o.frames, b - a + 1);
  return Array.from({ length: n }, (_, i) => Math.round(a + ((b - a) * i) / Math.max(1, n - 1)));
}

function slug(s: string): string {
  return s.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'run';
}

async function scenario(ctx: Ctx, o: Opts, name: string, steps: string, emote?: string): Promise<void> {
  const cur = play(ctx.engine, o, steps, emote);
  let ref: Run | null = null;
  let refNote = '';
  if (ctx.ref) {
    try {
      ref = play(ctx.ref, o, steps, emote);
    } catch (e) {
      refNote = `REF ${ctx.refName}: cannot play it there (${(e as Error).message.split('\n')[0]})`;
    }
  }
  const win = windowOf(cur, o);
  const lines = describe(cur, name, win);
  if (ref) lines.push(...compare(cur, ref, name, win, ctx.refName!));
  else if (refNote) lines.push(refNote);
  const dir = o.out ?? join(ctx.root, 'e2e/out/anim-lab', slug(name));
  if (!o.lintOnly) {
    mkdirSync(dir, { recursive: true });
    const title = `${name} · ${cur.profile.id}${ref ? ` · vs ${ctx.refName}` : ''}`;
    const refPair = ref ? { sim: ref.sim, figs: ref.figs } : null;
    sheet(join(dir, 'sheet.png'), cur.sim, cur.figs, cur.lint, { frames: sheetFrames(cur, o, win), ref: refPair, title });
    motion(join(dir, 'motion.png'), cur.sim, cur.figs, cur.lint, win, title, refPair);
    curves(join(dir, 'curves.png'), cur.sim, cur.lint, win, title, ref ? { sim: ref.sim, lint: ref.lint } : null);
    if (o.gif) gif(join(dir, 'anim.gif'), cur.sim, cur.figs, win, refPair);
    const rel = relative(ctx.root, dir).replace(/\\/g, '/');
    lines.splice(1, 0, `pictures ${f2(cur.sim.frames[win[0]]!.t)}–${f2(cur.sim.frames[win[1]]!.t)}s → ${rel}/{sheet,motion,curves}.png${o.gif ? ' + anim.gif' : ''}`);
    writeFileSync(join(dir, 'report.txt'), lines.join('\n') + '\n');
  }
  console.log(lines.join('\n'));
}

function list(E: Engine): void {
  const used = new Map<string, string[]>();
  for (const p of E.BUILTIN_PROFILES) for (const id of [...p.emotes, ...(p.idleGags ?? [])]) used.set(id, [...(used.get(id) ?? []), p.id]);
  const keyed = new Set(E.KEYED_EMOTES.map((c) => c.id));
  console.log('emotes (id seconds flags ← temperaments):');
  for (const [id, def] of Object.entries(E.GAME_EMOTES))
    console.log(`  ${id} ${f2(def.seconds)}s${def.loop ? ' loop' : ''}${def.still ? ' still' : ''}${def.sine ? ' sine' : ''}${keyed.has(id) ? ' keyed' : ''} ← ${(used.get(id) ?? ['—']).join(', ')}`);
  console.log('temperaments (id style: emotes | idle gags):');
  for (const p of E.BUILTIN_PROFILES) console.log(`  ${p.id} ${p.style ?? '—'}: ${p.emotes.join(' ')}${p.idleGags?.length ? ` | ${p.idleGags.join(' ')}` : ''}`);
  console.log(`styles: ${Object.keys(E.GAME_STYLES).join(' ')}${E.KEYED_STYLES.length ? ` (keyed: ${E.KEYED_STYLES.map((s) => s.id).join(' ')})` : ''}`);
  console.log('activity loops (temperament: kind lap seconds; "calm" = plays the calm set):');
  for (const p of E.BUILTIN_PROFILES) {
    const set = E.ACTIVITY_SETS[p.id];
    console.log(`  ${p.id}: ${set ? Object.entries(set).map(([k, d]) => `${k} ${f2(d.seconds)}s`).join(' · ') : 'calm'}`);
  }
}

/** A busy loop from a standstill: in, `lapSeconds` of it, out. */
const activitySteps = (kind: string, seconds = 9) => `stand 0.4, activity ${kind} ${seconds}, activity off, stand 1.2`;
const KINDS = ['build', 'write', 'read', 'type'];

/**
 * How much the activity loops shorten the arms (IK foreshortening: a hand closer to its shoulder
 * than the arm's arc reaches draws the arm shorter, which squashes the picture). Per loop, at full
 * strength: the shortest each arm gets and how much of the time it is under `limit`.
 */
function scales(ctx: Ctx, o: Opts, limit = 0.85): void {
  const E = ctx.engine;
  const rows: { name: string; min: number; line: string }[] = [];
  for (const p of E.BUILTIN_PROFILES) {
    if (o.profile && p.id !== o.profile) continue;
    for (const kind of KINDS) {
      const r = play(E, { ...o, profile: p.id }, activitySteps(kind), undefined);
      const fr = r.sim.frames.filter((f) => f.activity && f.k > 0.9);
      if (!fr.length) continue;
      const arm = (key: 'armLScale' | 'armRScale') => {
        let min = Infinity;
        let at = 0;
        let under = 0;
        for (const f of fr) {
          const v = f.pose[key];
          if (v < min) {
            min = v;
            at = f.t;
          }
          if (v < limit) under++;
        }
        return { min, at, share: under / fr.length };
      };
      const L = arm('armLScale');
      const R = arm('armRScale');
      const fmt = (s: string, a: typeof L) => `${s} ${a.min.toFixed(2)} @${f2(a.at)}${a.share > 0 ? ` (${Math.round(a.share * 100)}% under ${limit})` : ''}`;
      rows.push({ name: `${p.id} ${kind}`, min: Math.min(L.min, R.min), line: `${fmt('L', L)} · ${fmt('R', R)}` });
    }
  }
  rows.sort((a, b) => a.min - b.min);
  for (const r of rows) console.log(`${r.min < limit ? '!' : ' '} ${r.name.padEnd(22)} ${r.line}`);
  console.log(`→ ${rows.filter((r) => r.min < limit).length} of ${rows.length} loops shorten an arm under ${limit}`);
}

function sweep(ctx: Ctx, o: Opts): void {
  const E = ctx.engine;
  const rows: string[] = [];
  let warns = 0;
  const one = (name: string, steps: string, emote?: string, profile?: string) => {
    const r = play(E, { ...o, profile: profile ?? o.profile }, steps, emote);
    // An emote row counts only what the emote itself adds; the gait rows cover the rest.
    const w = r.lint.notes.filter((n) => n.level === 'WARN' && !n.base);
    const h = r.lint.notes.filter((n) => n.level === 'HINT');
    warns += w.length;
    if (w.length || h.length) rows.push(`${name} [${r.profile.id}]: ${w.length} warn, ${h.length} hint${w.length ? ` — ${w.slice(0, 2).map((n) => `${f2(n.t)} ${n.text}`).join(' | ')}` : ''}`);
  };
  for (const id of Object.keys(E.GAME_EMOTES)) one(`emote ${id}`, `stand 0.4, emote ${id}, stand 0.8`, id);
  for (const p of E.BUILTIN_PROFILES) one(`gait ${p.id}`, GAIT, undefined, p.id);
  // Only the temperaments with a set of their own; the others play the calm one, counted once.
  let acts = 0;
  for (const p of E.BUILTIN_PROFILES) {
    if (!E.ACTIVITY_SETS[p.id]) continue;
    for (const kind of KINDS) {
      one(`activity ${kind}`, activitySteps(kind), undefined, p.id);
      acts++;
    }
  }
  console.log(rows.join('\n'));
  console.log(`→ ${Object.keys(E.GAME_EMOTES).length} emotes, ${E.BUILTIN_PROFILES.length} gaits, ${acts} activity loops; ${warns} warnings in total`);
}

export async function main(argv: string[], ctx: Ctx): Promise<void> {
  try {
    const { pos, o } = parseOpts(argv);
    const [cmd, a, b] = pos;
    const E = ctx.engine;
    switch (cmd) {
      case 'emote': {
        if (!a) throw new Error('emote <id>');
        await scenario(ctx, o, `emote ${a}`, `stand 0.4, emote ${a}, stand 0.8`, a);
        break;
      }
      case 'gait': {
        const p = a ?? o.profile ?? 'calm';
        o.profile = p;
        await scenario(ctx, o, `gait ${p}`, GAIT);
        break;
      }
      case 'activity': {
        if (!a || !KINDS.includes(a)) throw new Error(`activity <${KINDS.join('|')}> [seconds] (--profile <id>)`);
        o.profile = o.profile ?? 'calm';
        await scenario(ctx, o, `activity ${a} ${o.profile}`, activitySteps(a, b ? Number(b) : 9));
        break;
      }
      case 'idle': {
        const p = a ?? o.profile ?? 'calm';
        o.profile = p;
        await scenario(ctx, o, `idle ${p}`, `stand ${b ?? 6}`);
        break;
      }
      case 'seq': {
        if (!a && !E.script?.steps) throw new Error('seq "<steps>" (or a --script that exports steps)');
        const steps = E.script?.steps ?? a ?? '';
        const emotes = parseSteps(E.script?.steps ?? steps, Object.keys(E.GAME_EMOTES)).filter((s) => s.kind === 'emote');
        const first = emotes[0]?.kind === 'emote' ? emotes[0].id : undefined;
        const name = E.script?.steps && o.script ? `script ${o.script.replace(/^.*[\\/]/, '').replace(/\.ts$/, '')}` : `seq ${steps}`;
        await scenario(ctx, o, name, steps, first);
        break;
      }
      case 'all':
        sweep(ctx, o);
        break;
      case 'scales':
        scales(ctx, o, a ? Number(a) : 0.85);
        break;
      case 'list':
        list(E);
        break;
      case 'gift': {
        const go = { fps: o.fps, seed: o.seed, mirror: o.mirror, lintOnly: o.lintOnly, gif: o.gif, frames: o.frames, speed: o.speed, out: o.out };
        if (a === 'all') giftAll(go);
        else if (a === 'seq') {
          if (!b) throw new Error('gift seq "<steps>"');
          giftRun(ctx.root, `seq ${b}`, b, go);
        } else giftRun(ctx.root, a ?? 'walk', giftSteps(a ?? 'walk'), go);
        break;
      }
      default:
        console.log(HELP);
    }
  } catch (e) {
    console.error(`anim-lab: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}

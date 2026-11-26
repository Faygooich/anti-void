import type { VarScope } from '../types/interaction';
import { exprNames, isCompound, parseExpr } from './expr';

/**
 * The `{…}` a text can hold, one technical system in every language: where the value comes from,
 * a dot, what it is. `{player.nick}`, `{player.name}`, `{player.coins}` (a player's variable),
 * `{room.score}` (the subspace's), `{object.open}` (the object's own), `{time}`, `{time.hours}`,
 * `{time.minutes}`, `{date}` (Moscow), `{player.pos.x}` (where the player stands: x, y, z; the
 * object's own: `{object.pos.x}`). Beyond these a `{…}` may be a sum (src/interaction/expr.ts):
 * `{room.coins * 2}`, `{Random(0, 10)}`. Anything else stays as written.
 */
export type Token =
  | { kind: 'nick' }
  | { kind: 'matia' }
  | { kind: 'time'; part: 'time' | 'hours' | 'minutes' }
  | { kind: 'date' }
  | { kind: 'pos'; who: 'player' | 'object'; axis: 'x' | 'y' | 'z' }
  | { kind: 'var'; scope: VarScope; name: string };

/** The word a variable's scope is written with. */
export const SCOPE_WORD: Record<VarScope, string> = { player: 'player', subspace: 'room', local: 'object', group: 'group' };
const WORD_SCOPE: Record<string, VarScope> = { player: 'player', room: 'subspace', object: 'local', group: 'group' };

/** What the editor offers on «{» besides the variables, in the order it shows them. */
export const BUILTINS = ['player.nick', 'player.name', 'player.pos.x', 'player.pos.y', 'player.pos.z', 'object.pos.x', 'object.pos.y', 'object.pos.z', 'time', 'time.hours', 'time.minutes', 'date'] as const;
export type Builtin = (typeof BUILTINS)[number];

/** Player variables can't be called these: `{player.nick}` and `{player.name}` are taken. */
export const RESERVED_PLAYER_NAMES = ['nick', 'name'];

/** A new variable's name: Latin letters, digits and `_`, not starting with a digit. */
export const VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Whether a name may be given to a new variable of the scope. */
export function validVarName(scope: VarScope, name: string): boolean {
  return VAR_NAME_RE.test(name) && !(scope === 'player' && RESERVED_PLAYER_NAMES.includes(name));
}

export function parseToken(raw: string): Token | null {
  const s = raw.trim();
  if (s === 'time') return { kind: 'time', part: 'time' };
  if (s === 'time.hours') return { kind: 'time', part: 'hours' };
  if (s === 'time.minutes') return { kind: 'time', part: 'minutes' };
  if (s === 'date') return { kind: 'date' };
  if (s === 'player.nick') return { kind: 'nick' };
  if (s === 'player.name') return { kind: 'matia' };
  const pos = /^(player|object)\.pos\.([xyz])$/.exec(s);
  if (pos) return { kind: 'pos', who: pos[1] as 'player' | 'object', axis: pos[2] as 'x' | 'y' | 'z' };
  const dot = s.indexOf('.');
  if (dot < 0) return null;
  // `room.coins * 2` is a sum, not a variable with an odd name.
  const sum = parseExpr(s);
  if (sum && isCompound(sum)) return null;
  const scope = WORD_SCOPE[s.slice(0, dot)];
  const name = s.slice(dot + 1);
  return scope && name ? { kind: 'var', scope, name } : null;
}

/** How a variable is written in a text. */
export const varToken = (scope: VarScope, name: string) => `{${SCOPE_WORD[scope]}.${name}}`;

const TOKEN_RE = /\{([^{}]+)\}/g;

/** Every `{…}` of a text this system knows, where it stands. */
export function scanTokens(text: string): { start: number; end: number; token: Token }[] {
  const out: { start: number; end: number; token: Token }[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const token = parseToken(m[1]!);
    if (token) out.push({ start: m.index!, end: m.index! + m[0].length, token });
  }
  return out;
}

/**
 * Each `{…}` this system knows, replaced by `value(token)`; a sum (`{room.coins * 2}`) by
 * `sum(its text)`. One that can't be filled (undefined) stays as written.
 */
export function replaceTokens(text: string, value: (t: Token) => string | undefined, sum?: (source: string) => string | undefined): string {
  if (!text.includes('{')) return text;
  return text.replace(TOKEN_RE, (whole, raw: string) => {
    const token = parseToken(raw);
    if (token) return value(token) ?? whole;
    if (!sum) return whole;
    const ast = parseExpr(raw);
    return (ast && isCompound(ast) ? sum(raw) : undefined) ?? whole;
  });
}

/** The sum a `{…}` holds, when it is one (not a lone name or number, and not a token of its own). */
export function parseSum(raw: string): ReturnType<typeof parseExpr> {
  if (parseToken(raw)) return null;
  const ast = parseExpr(raw);
  return ast && isCompound(ast) ? ast : null;
}

/** The variables the sums of a text read (`{room.coins * 2}` reads room.coins), where they stand. */
export function sumVars(text: string): { scope: VarScope; name: string }[] {
  const out: { scope: VarScope; name: string }[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const ast = parseSum(m[1]!);
    if (!ast) continue;
    for (const n of exprNames(ast)) {
      const token = parseToken(n);
      if (token?.kind === 'var') out.push({ scope: token.scope, name: token.name });
    }
  }
  return out;
}

/** `raw` (the inside of a `{…}`) with the name `from` read as `to`; the same text when it holds no such name. */
export function renameInSum(raw: string, from: string, to: string): string {
  if (!parseSum(raw)) return raw;
  // A name with a bracket after it is a function: left alone.
  return raw.replace(/[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}\p{N}_]+)*/gu, (name, offset: number, whole: string) => (name === from && !/^\s*\(/.test(whole.slice(offset + name.length)) ? to : name));
}

/**
 * Keys of a rule's step (or condition, or trigger) that are ids, choices or variable names rather
 * than words: they are never filled in. `name` beside a `scope` is a variable's name; everywhere
 * else (a signal, a thing in the hand) it is words.
 */
const FIXED_KEYS = new Set(['type', 'scope', 'from', 'who', 'assetId', 'image', 'texture', 'look', 'achievement', 'template', 'dialogue', 'mode', 'op', 'ease', 'kind', 'pose', 'activity', 'audience', 'id', 'shape', 'edge', 'match', 'emote', 'color', 'tint', 'handle']);

/** Whether any string in `v`, at any depth, holds a «{». */
function hasBrace(v: unknown): boolean {
  if (typeof v === 'string') return v.includes('{');
  if (Array.isArray(v)) return v.some(hasBrace);
  return !!v && typeof v === 'object' && Object.values(v).some(hasBrace);
}

/**
 * A copy of a step (or anything of plain data) with `fill` run over its words, at any depth. The
 * same object comes back when there is nothing in `{…}` in it.
 */
export function fillDeep<T>(value: T, fill: (s: string) => string): T {
  if (!hasBrace(value)) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return fill(v);
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) {
      if (FIXED_KEYS.has(k) || (k === 'name' && 'scope' in o)) out[k] = x;
      else out[k] = walk(x);
    }
    return out;
  };
  return walk(value) as T;
}

// ── Older rooms ─────────────────────────────────────────────

/** Spellings from before 26w43a (Russian, and the old English ones), by what they mean now. */
const OLD_BUILTINS: Record<string, string> = {
  'игрок.ник': 'player.nick',
  'игрок.имя': 'player.name',
  'сейчас.время': 'time',
  'сейчас.часы': 'time.hours',
  'сейчас.минуты': 'time.minutes',
  'now.time': 'time',
  'now.hours': 'time.hours',
  'now.minutes': 'time.minutes',
};

/**
 * A text from before 26w43a in today's words: `{игрок.ник}` → `{player.nick}`, `{сейчас.время}` →
 * `{time}`, `{игрок.X}` → `{player.X}`, and a bare `{X}` → `{object.X}` when the object has a
 * variable X, else `{room.X}` when the subspace has one (else it was never filled and stays).
 */
export function migrateText(text: string, isLocal: (name: string) => boolean, isRoom: (name: string) => boolean): string {
  if (!text.includes('{')) return text;
  return text.replace(TOKEN_RE, (whole, raw: string) => {
    const s = raw.trim();
    if (parseToken(s)) return whole;
    const lower = s.toLowerCase();
    if (OLD_BUILTINS[lower]) return `{${OLD_BUILTINS[lower]}}`;
    const dot = s.indexOf('.');
    if (dot > 0) {
      const head = lower.slice(0, dot);
      if (head === 'игрок') return `{player.${s.slice(dot + 1)}}`;
      return whole;
    }
    if (isLocal(s)) return varToken('local', s);
    if (isRoom(s)) return varToken('subspace', s);
    return whole;
  });
}

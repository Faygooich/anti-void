import { defKey } from '../interaction/context';
import { renameInSum, scanTokens, SCOPE_WORD, sumVars } from '../interaction/substitutions';
import type { VarDef, VarScope, VarValue } from '../types/interaction';
import type { Achievement, SubspaceData, SubspaceObject } from '../types/subspace';

/**
 * Where a variable turns up: a rule's step, condition or trigger (`rule`), a {…} in some words
 * (`text`), a value it holds now (`value`), a leaderboard ranking by it (`board`), an
 * achievement's words, or the owner's list (`list`). `objectId` null: not on an object.
 */
export interface VarPlace {
  objectId: string | null;
  what: 'rule' | 'text' | 'value' | 'board' | 'achievement' | 'list';
  /** The rule it is in, when it is in one. */
  ruleId?: string;
}

export interface VarUse {
  scope: VarScope;
  name: string;
  places: VarPlace[];
}

const SCOPES = new Set<string>(['local', 'subspace', 'player', 'group']);

/**
 * Every variable of the room, found wherever it is used: the one source the list of variables,
 * the «{» hints and the checks are built from. A name turns up once however often it is used.
 */
export function collectVars(s: Readonly<SubspaceData>): Map<string, VarUse> {
  const out = new Map<string, VarUse>();
  const add = (scope: VarScope, name: string, place: VarPlace) => {
    if (!name) return;
    const key = defKey(scope, name);
    const use = out.get(key) ?? { scope, name, places: [] };
    use.places.push(place);
    out.set(key, use);
  };
  const words = (text: string, objectId: string | null, what: VarPlace['what'], ruleId?: string) => {
    for (const { token } of scanTokens(text)) if (token.kind === 'var') add(token.scope, token.name, { objectId, what, ...(ruleId ? { ruleId } : {}) });
    // The sums read variables too: {room.coins * 2}.
    for (const v of sumVars(text)) add(v.scope, v.name, { objectId, what, ...(ruleId ? { ruleId } : {}) });
  };
  // Any record with a `scope` and a `name` is a variable (a step, a condition, a trigger, a step's
  // "from"); any string may hold {…}.
  const walk = (v: unknown, objectId: string | null, what: VarPlace['what'], ruleId?: string): void => {
    if (typeof v === 'string') return words(v, objectId, what === 'rule' ? 'text' : what, ruleId);
    if (Array.isArray(v)) return v.forEach((x) => walk(x, objectId, what, ruleId));
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.name === 'string' && typeof o.scope === 'string' && SCOPES.has(o.scope)) add(o.scope as VarScope, o.name, { objectId, what: what === 'achievement' ? what : 'rule', ...(ruleId ? { ruleId } : {}) });
    for (const [k, x] of Object.entries(o)) if (!(k === 'name' && typeof o.scope === 'string')) walk(x, objectId, what, ruleId);
  };

  for (const d of s.varDefs ?? []) add(d.scope, d.name, { objectId: null, what: 'list' });
  for (const name of Object.keys(s.variables)) add('subspace', name, { objectId: null, what: 'value' });
  for (const o of s.objects) {
    for (const name of Object.keys(o.localVars)) add('local', name, { objectId: o.id, what: 'value' });
    for (const r of o.rules) walk(r, o.id, 'rule', r.id);
    if (o.kind !== 'group' && o.board) add('player', o.board.name, { objectId: o.id, what: 'board' });
    // The rest of the object: its sign, name, board title, an NPC's lines and steps.
    walk({ ...o, rules: [], localVars: {} }, o.id, 'text');
  }
  for (const a of s.achievements ?? []) walk(a, null, 'achievement');
  return out;
}

/** What a variable's rename changes in the room (only what it touches). */
export interface VarRename {
  objects: SubspaceObject[];
  varDefs: VarDef[] | null;
  variables: Record<string, VarValue> | null;
  achievements: Achievement[] | null;
}

/**
 * The room with variable `from` of `scope` called `to` everywhere: its steps, conditions and
 * triggers, the {…} in any words, the values it holds, a leaderboard ranking by it, the list.
 */
export function renameVar(s: Readonly<SubspaceData>, scope: VarScope, from: string, to: string): VarRename {
  const word = SCOPE_WORD[scope];
  const words = (text: string) =>
    text.includes('{')
      ? text.replace(/\{([^{}]+)\}/g, (whole, raw: string) => {
          if (raw.trim() === `${word}.${from}`) return `{${word}.${to}}`;
          const sum = renameInSum(raw, `${word}.${from}`, `${word}.${to}`);
          return sum === raw ? whole : `{${sum}}`;
        })
      : text;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return words(v);
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) out[k] = k === 'name' && typeof o.scope === 'string' ? (o.scope === scope && x === from ? to : x) : walk(x);
    return out;
  };
  const objects: SubspaceObject[] = [];
  for (const o of s.objects) {
    const next = walk(o) as SubspaceObject;
    if (scope === 'local' && Object.hasOwn(o.localVars, from)) {
      const { [from]: value, ...rest } = next.localVars;
      next.localVars = { ...rest, [to]: value! };
    }
    if (scope === 'player' && next.kind !== 'group' && next.board?.name === from) next.board = { ...next.board, name: to };
    if (JSON.stringify(next) !== JSON.stringify(o)) objects.push(next);
  }
  const defs = s.varDefs ?? [];
  const varDefs = defs.some((d) => d.scope === scope && d.name === from) ? defs.map((d) => (d.scope === scope && d.name === from ? { ...d, name: to } : d)) : null;
  let variables: Record<string, VarValue> | null = null;
  if (scope === 'subspace' && Object.hasOwn(s.variables, from)) {
    const { [from]: value, ...rest } = s.variables;
    variables = { ...rest, [to]: value! };
  }
  const was = s.achievements ?? [];
  const now = walk(was) as Achievement[];
  return { objects, varDefs, variables, achievements: JSON.stringify(now) !== JSON.stringify(was) ? now : null };
}

/** One of the room's indicators: a "Показать индикатор" step, by its id. */
export interface RoomHud {
  key: string;
  /** What it says: its caption, or its text as written. */
  caption: string;
  objectId: string;
}

/** Every indicator the room's steps can show (an NPC's too), each id once: what "Убрать индикатор" picks from. */
export function collectHuds(objects: readonly SubspaceObject[]): RoomHud[] {
  const out = new Map<string, RoomHud>();
  const walk = (v: unknown, objectId: string): void => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, objectId));
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (o.type === 'showHud' && typeof o.key === 'string' && !out.has(o.key)) out.set(o.key, { key: o.key, caption: typeof o.label === 'string' ? o.label : '', objectId });
    for (const x of Object.values(o)) walk(x, objectId);
  };
  for (const o of objects) walk(o, o.id);
  return [...out.values()];
}

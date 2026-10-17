import type { WindowLook } from '../model/look';
import type { Fx } from '../core/ops';
import type { Vec3 } from '../types/character';
import type { CompareOp, HeldItem, MenuButton, VarDef, VarOp, VarScope, VarValue } from '../types/interaction';
import type { RoomAmbience, RoomDimensions, SubspaceObject } from '../types/subspace';
import { surfaceFrame, surfacePoint } from '../model/walls';

/** Who triggered the interaction, as the authority knows them. */
export interface InteractionPlayer {
  id: string;
  position: Vec3;
  moving: boolean;
  isOwner: boolean;
  /** The account's @name ("" without one) and the Матия's name, for {игрок.ник} and {игрок.имя}. */
  username?: string;
  name?: string;
  /** What they hold in their hand. */
  item?: HeldItem | null;
  /** On the subspace's staff list. */
  isCrew?: boolean;
  /** The ids of this subspace's achievements they have earned. */
  achievements?: readonly string[];
}

/** A temporary copy a rule asked for: of `template`, at a world point, living `minutes`. */
export interface Spawn {
  template: string;
  at: { x: number; y: number; z: number };
  minutes: number;
}

/** A window a rule opens for one player: a menu, or a question. The authority gives it an id. */
export type Prompt =
  | { kind: 'menu'; playerId: string; objectId: string; depth: number; title: string; text: string; buttons: MenuButton[]; look?: WindowLook }
  | { kind: 'ask'; playerId: string; objectId: string; depth: number; text: string; scope: VarScope; name: string; signal: string; look?: WindowLook };

/** Read-only view for conditions. */
export interface ConditionContext {
  readonly object: SubspaceObject;
  readonly vars: Readonly<Record<string, VarValue>>;
  /** The variables of `player` in this subspace. */
  readonly playerVars: Readonly<Record<string, VarValue>>;
  /** The owner's variable list, by `scope:name`. */
  readonly defs: ReadonlyMap<string, VarDef>;
  readonly player: InteractionPlayer;
  /** Horizontal distance from the player to the object, metres. */
  readonly distance: number;
  /** Authority clock, ms since epoch (for {сейчас.часы}). */
  readonly clock: number;
}

/** Actions mutate working copies; the engine turns the differences into versioned ops. */
export interface ActionContext extends ConditionContext {
  object: SubspaceObject;
  vars: Record<string, VarValue>;
  playerVars: Record<string, VarValue>;
  readonly changedVars: Set<string>;
  /** Names of `player`'s variables this run changed. */
  readonly changedPlayerVars: Set<string>;
  readonly fx: Fx[];
  readonly prompts: Prompt[];
  /** Objects whose waiting pauses are to be stopped. */
  readonly cancels: Set<string>;
  /** Things put in or taken out of hands this run, by player id (null = empty-handed now). */
  readonly items: Map<string, HeldItem | null>;
  readonly spawns: Spawn[];
  /** Temporary copies to remove. */
  readonly deletes: Set<string>;
  /** Achievements given this run (the authority keeps each player's only once). */
  readonly achievements: { playerId: string; id: string }[];
  /** Working copy of the room's ambience; a change becomes one `ambienceSet` op. */
  ambience: RoomAmbience;
  /** The longest glide asked for by the actions that changed the ambience, seconds. */
  ambienceFade: number;
  readonly room: RoomDimensions;
}

export const defKey = (scope: VarScope, name: string) => `${scope}:${name}`;

/** What the player holds now, counting what this run already gave or took. */
export function heldBy(ctx: ConditionContext, player: InteractionPlayer = ctx.player): HeldItem | null {
  const changes = (ctx as Partial<ActionContext>).items;
  if (changes?.has(player.id)) return changes.get(player.id) ?? null;
  return player.item ?? null;
}

/** Whether the player has the achievement, counting what this run already gave. */
export function hasAchievement(ctx: ConditionContext, id: string, player: InteractionPlayer = ctx.player): boolean {
  if (player.achievements?.includes(id)) return true;
  return !!(ctx as Partial<ActionContext>).achievements?.some((a) => a.playerId === player.id && a.id === id);
}

const asNumber = (v: VarValue | undefined): number => (typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : Number(v ?? 0) || 0);

export function applyVarOp(current: VarValue | undefined, op: VarOp, value: VarValue, max?: number, random: () => number = Math.random): VarValue {
  const result = varOpResult(current, op, value, max, random);
  // A counter a rule keeps adding to (or doubling) stays a number the room can be saved with.
  return typeof result === 'number' ? (Number.isNaN(result) ? 0 : Math.min(VAR_NUMBER_MAX, Math.max(-VAR_NUMBER_MAX, result))) : result;
}

/** The numbers a variable holds (varValueSchema). */
const VAR_NUMBER_MAX = 1e9;

function varOpResult(current: VarValue | undefined, op: VarOp, value: VarValue, max: number | undefined, random: () => number): VarValue {
  switch (op) {
    case 'set':
      return value;
    case 'add':
      return asNumber(current) + asNumber(value);
    case 'sub':
      return asNumber(current) - asNumber(value);
    case 'mul':
      return asNumber(current) * asNumber(value);
    case 'toggle':
      return !(current === true || current === 'true' || (typeof current === 'number' && current !== 0));
    case 'random': {
      const a = Math.ceil(Math.min(asNumber(value), max ?? asNumber(value)));
      const b = Math.floor(Math.max(asNumber(value), max ?? asNumber(value)));
      return a + Math.floor(random() * (b - a + 1));
    }
  }
}

/**
 * A variable's value as the rules see it: what it holds, or — never set yet — its starting value
 * from the owner's list. `local` is the object's own, `player` that of whoever the step is about.
 */
export function readVar(ctx: ConditionContext, scope: VarScope, name: string): VarValue | undefined {
  const store = scope === 'local' ? ctx.object.localVars : scope === 'subspace' ? ctx.vars : ctx.playerVars;
  return Object.hasOwn(store, name) ? store[name] : ctx.defs.get(defKey(scope, name))?.initial;
}

export function writeVar(ctx: ActionContext, scope: VarScope, name: string, value: VarValue): void {
  if (scope === 'local') {
    ctx.object.localVars = { ...ctx.object.localVars, [name]: value };
  } else if (scope === 'subspace') {
    ctx.vars[name] = value;
    ctx.changedVars.add(name);
  } else {
    ctx.playerVars[name] = value;
    ctx.changedPlayerVars.add(name);
  }
}

/** Hours and minutes in Moscow, the time the rules go by. */
export function moscowTime(ms: number): { hours: number; minutes: number } {
  const d = new Date(ms + 3 * 3600_000);
  return { hours: d.getUTCHours(), minutes: d.getUTCMinutes() };
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Fills a text in: `{игрок.ник}` (@name, or the Матия's name without one), `{игрок.имя}` (the
 * Матия), `{игрок.X}` (the player's variable X), `{сейчас.часы}` / `{сейчас.минуты}` /
 * `{сейчас.время}` (Moscow), and `{X}` (the object's variable X, else the subspace's).
 * English spellings work too ({player.nick}, {now.hours}). Unknown names stay as written.
 */
export function fillText(text: string, ctx: ConditionContext): string {
  return text.replace(/\{([^{}]+)\}/g, (whole, raw: string) => {
    const name = raw.trim();
    const dot = name.indexOf('.');
    const head = dot < 0 ? '' : name.slice(0, dot).toLowerCase();
    const tail = dot < 0 ? name : name.slice(dot + 1);
    if (head === 'игрок' || head === 'player') {
      const key = tail.toLowerCase();
      if (key === 'ник' || key === 'nick') return ctx.player.username ? `@${ctx.player.username}` : (ctx.player.name ?? whole);
      if (key === 'имя' || key === 'name') return ctx.player.name ?? whole;
      const v = readVar(ctx, 'player', tail);
      return v === undefined ? whole : String(v);
    }
    if (head === 'сейчас' || head === 'now') {
      const { hours, minutes } = moscowTime(ctx.clock);
      const key = tail.toLowerCase();
      if (key === 'часы' || key === 'hours') return String(hours);
      if (key === 'минуты' || key === 'minutes') return pad(minutes);
      if (key === 'время' || key === 'time') return `${pad(hours)}:${pad(minutes)}`;
      return whole;
    }
    const v = readVar(ctx, 'local', name) ?? readVar(ctx, 'subspace', name);
    return v === undefined ? whole : String(v);
  });
}

/** `{name}` → the object's variable of that name, else the subspace's; an unknown name stays as written. */
export function fillVars(text: string, local: Readonly<Record<string, VarValue>>, shared: Readonly<Record<string, VarValue>>): string {
  return text.replace(/\{([^{}]+)\}/g, (whole, raw: string) => {
    const name = raw.trim();
    const v = Object.hasOwn(local, name) ? local[name] : Object.hasOwn(shared, name) ? shared[name] : undefined;
    return v === undefined ? whole : String(v);
  });
}

export function compareValues(a: VarValue | undefined, op: CompareOp, b: VarValue | undefined): boolean {
  if (op === 'eq') return String(a) === String(b);
  if (op === 'neq') return String(a) !== String(b);
  if (op === 'contains') return a !== undefined && b !== undefined && String(a).toLowerCase().includes(String(b).toLowerCase());
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  switch (op) {
    case 'gt':
      return x > y;
    case 'lt':
      return x < y;
    case 'gte':
      return x >= y;
    case 'lte':
      return x <= y;
  }
}

/** The object's own point in the world: a standing one's position, a surface one's centre. */
export function objectWorldPoint(object: SubspaceObject, room: RoomDimensions): { x: number; y: number; z: number } {
  if (object.kind === 'spatial') return { ...object.position };
  return surfacePoint(surfaceFrame(object.wallId, room), object.local.x, object.local.y);
}

/** Where an object stands on the floor plan — distances and proximity are measured from here. */
export function objectFloorPosition(object: SubspaceObject, room: RoomDimensions): { x: number; z: number } {
  if (object.kind === 'spatial') return { x: object.position.x, z: object.position.z };
  const p = surfacePoint(surfaceFrame(object.wallId, room), object.local.x, object.local.y);
  return { x: p.x, z: p.z };
}

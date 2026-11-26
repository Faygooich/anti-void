import type { NavGrid } from '../model/navgrid';
import type { WindowLook } from '../model/look';
import type { Fx } from '../core/ops';
import type { Vec3 } from '../types/character';
import type { CompareOp, HeldItem, MenuButton, VarDef, VarOp, VarScope, VarValue } from '../types/interaction';
import type { RoomAmbience, RoomDimensions, SpawnPoint, SubspaceObject } from '../types/subspace';
import { isFlatSurface, objectFrame, surfacePoint } from '../model/walls';
import { ZONE_BODY } from './triggers';
import { pathAt, walkClock } from '../model/path';
import { evalAst, formatNumber, parseExpr, type ExprEnv } from './expr';
import { evalNumber } from '../utils/mathExpr';
import { parseToken, replaceTokens } from './substitutions';

/** Who triggered the interaction, as the authority knows them. */
export interface InteractionPlayer {
  id: string;
  position: Vec3;
  moving: boolean;
  isOwner: boolean;
  /** The account's @name ("" without one) and the Матия's name, for {player.nick} and {player.name}. */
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
  | { kind: 'menu'; playerId: string; objectId: string; depth: number; title: string; text: string; buttons: MenuButton[]; look?: WindowLook; image?: string; imageSize?: number; imageOffsetX?: number; imageOffsetY?: number }
  | { kind: 'ask'; playerId: string; objectId: string; depth: number; text: string; scope: VarScope; name: string; signal: string; look?: WindowLook; image?: string }
  /** An NPC (`objectId`) talks with the player: one of its dialogues, from its first line. */
  | { kind: 'dialogue'; playerId: string; objectId: string; depth: number; dialogue: string; look?: WindowLook };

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
  /** Authority clock, ms since epoch (for {time}). */
  readonly clock: number;
  /** The nearest group of the object (the object itself if it is a group): whose «Группы» variables the steps read and write. */
  readonly group?: SubspaceObject;
  /** The dice of `{Random(a, b)}` (tests set their own). */
  readonly random?: () => number;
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
  /** `objectId`: the object that gave it, whose {…} its name and words are filled in at. */
  readonly achievements: { playerId: string; id: string; objectId?: string }[];
  /** Working copy of the room's ambience; a change becomes one `ambienceSet` op. */
  ambience: RoomAmbience;
  /** The longest glide asked for by the actions that changed the ambience, seconds. */
  ambienceFade: number;
  /** A «Сменить камеру» for everyone asked to cut to the new camera at once, not glide. */
  cameraInstant?: boolean;
  /** Working copy of the room's spawn point (null: this run can't move it); a change becomes one `spawnSet` op. */
  spawn: SpawnPoint | null;
  /** Players' own spawn points set this run, by player id (null = dropped). */
  readonly ownSpawns: Map<string, SpawnPoint | null>;
  readonly room: RoomDimensions;
  /** Where NPCs may walk in the room (built on first use). */
  nav(): NavGrid;
  /** NPCs that could only get near a point they were sent to, this run. */
  readonly missed: string[];
  /** NPCs a step sends into one of their states, for the authority to hear after the run. */
  readonly npcGoto: { objectId: string; state: string; playerId: string }[];
}

export const defKey = (scope: VarScope, name: string) => `${scope}:${name}`;

/** What the player holds now, counting what this run already gave or took. */
export function heldBy(ctx: ConditionContext, player: InteractionPlayer = ctx.player): HeldItem | null {
  const changes = (ctx as Partial<ActionContext>).items;
  if (changes?.has(player.id)) return changes.get(player.id) ?? null;
  return player.item ?? null;
}

/** The things a Матия holds or wears, the lowest first (the top one is what it "holds"). */
export function itemStack(item: HeldItem | null): HeldItem[] {
  if (!item) return [];
  const { under, ...top } = item;
  return [...(under ?? []).map((w) => ({ ...w, onHead: true })), top];
}

/** A stack (the lowest first) back as what the Матия holds: its top with the rest under it. */
export function fromStack(stack: HeldItem[]): HeldItem | null {
  const top = stack[stack.length - 1];
  if (!top) return null;
  const under = stack.slice(0, -1).map(({ name, image, droppable, pixelArt }) => ({ name, image, droppable, ...(pixelArt ? { pixelArt } : {}) }));
  return { ...top, ...(under.length ? { under } : {}) };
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
  const store = scope === 'local' ? ctx.object.localVars : scope === 'group' ? (ctx.group?.localVars ?? {}) : scope === 'subspace' ? ctx.vars : ctx.playerVars;
  return Object.hasOwn(store, name) ? store[name] : ctx.defs.get(defKey(scope, name))?.initial;
}

export function writeVar(ctx: ActionContext, scope: VarScope, name: string, value: VarValue): void {
  if (scope === 'local') {
    ctx.object.localVars = { ...ctx.object.localVars, [name]: value };
  } else if (scope === 'group') {
    // Not in a group: nowhere to keep it.
    if (ctx.group) ctx.group.localVars = { ...ctx.group.localVars, [name]: value };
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
 * Fills a text in with the {…} of src/interaction/substitutions.ts: `{player.nick}` (@name, or the
 * Матия's name without one), `{player.name}` (the Матия), `{player.X}`, `{room.X}`, `{object.X}`
 * (variables), `{time}`, `{time.hours}`, `{time.minutes}`, `{date}` (Moscow). Unknown ones stay as written.
 */
export function fillText(text: string, ctx: ConditionContext): string {
  if (!text.includes('{')) return text;
  const source = numbersOf(ctx);
  return replaceTokens(text, (t) => {
    switch (t.kind) {
      case 'pos': {
        const v = source.pos(t.who, t.axis);
        return v === undefined ? undefined : formatNumber(Math.round(v * 100) / 100);
      }
      case 'nick':
        return ctx.player.username ? `@${ctx.player.username}` : ctx.player.name;
      case 'matia':
        return ctx.player.name;
      case 'time': {
        const { hours, minutes } = moscowTime(ctx.clock);
        return t.part === 'hours' ? String(hours) : t.part === 'minutes' ? pad(minutes) : `${pad(hours)}:${pad(minutes)}`;
      }
      case 'date': {
        const d = new Date(ctx.clock + 3 * 3600_000);
        return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}`;
      }
      case 'var': {
        const v = readVar(ctx, t.scope, t.name);
        return v === undefined ? undefined : String(v);
      }
    }
  }, (src) => fillSum(src, source));
}

/** Where the numbers of a sum come from: variables, where the player and the object stand, the clock, the dice. */
export interface NumberSource {
  variable(scope: VarScope, name: string): VarValue | undefined;
  pos(who: 'player' | 'object', axis: 'x' | 'y' | 'z'): number | undefined;
  clock: number;
  random?: () => number;
}

/** A variable as a number: a number is itself, "3" is 3, yes is 1; any other words have none. */
function variableNumber(v: VarValue | undefined): number | undefined {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return Number(v);
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

/** The `ExprEnv` over a source: `room.coins`, `player.pos.x`, `time.hours` are numbers there; nothing else is. */
export function numberEnv(source: NumberSource): ExprEnv {
  return {
    random: source.random ?? Math.random,
    ident(name) {
      const t = parseToken(name);
      if (!t) return undefined;
      switch (t.kind) {
        case 'pos':
          return source.pos(t.who, t.axis);
        case 'time': {
          if (t.part === 'time') return undefined;
          const { hours, minutes } = moscowTime(source.clock);
          return t.part === 'hours' ? hours : minutes;
        }
        case 'var':
          return variableNumber(source.variable(t.scope, t.name));
        default:
          return undefined;
      }
    },
  };
}

/**
 * Words of numbers and `{…}` worked out to one number (`{player.pos.x} + 1`, `{room.gate} * 2`), for
 * what has no rule around it (an NPC's point): null when a name has no answer or it isn't a sum.
 */
export function numberOf(text: string, source: NumberSource): number | null {
  const filled = replaceTokens(
    text,
    (t) => {
      switch (t.kind) {
        case 'pos': {
          const v = source.pos(t.who, t.axis);
          return v === undefined ? undefined : String(v);
        }
        case 'time': {
          if (t.part === 'time') return undefined;
          const { hours, minutes } = moscowTime(source.clock);
          return String(t.part === 'hours' ? hours : minutes);
        }
        case 'var': {
          const v = variableNumber(source.variable(t.scope, t.name));
          return v === undefined ? undefined : String(v);
        }
        default:
          return undefined;
      }
    },
    (src) => fillSum(src, source),
  );
  // Anything still in braces had no answer.
  return filled.includes('{') ? null : evalNumber(filled);
}

/** A sum (the inside of a `{…}`) worked out: a number, or null when it can't be. */
export function evalSum(src: string, source: NumberSource): number | null {
  const ast = parseExpr(src);
  return ast ? evalAst(ast, numberEnv(source)) : null;
}

const fillSum = (src: string, source: NumberSource): string | undefined => {
  const v = evalSum(src, source);
  return v === null ? undefined : formatNumber(v);
};

/** What a rule's sums read at its object, for its player: their variables, where they stand. */
function numbersOf(ctx: ConditionContext): NumberSource {
  const object = (): { x?: number; y?: number; z?: number } => {
    const room = (ctx as Partial<ActionContext>).room;
    if (room && ctx.object.kind) return objectWorldPoint(ctx.object, room, ctx.clock);
    return ctx.object.kind && ctx.object.kind !== 'wall' ? ctx.object.position : {};
  };
  return {
    variable: (scope, name) => readVar(ctx, scope, name),
    // Nobody (the room's own clock set it off): no place to read.
    pos: (who, axis) => (who === 'player' ? (ctx.player.id === '' ? undefined : ctx.player.position[axis]) : object()[axis]),
    clock: ctx.clock,
    ...(ctx.random ? { random: ctx.random } : {}),
  };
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

/** The object's own point in the world: a standing one's position (where its walk is now), a surface one's centre. */
export function objectWorldPoint(object: SubspaceObject, room: RoomDimensions, now = walkClock.now()): { x: number; y: number; z: number } {
  if (object.kind === 'group') return { ...object.position };
  if (object.kind !== 'wall') {
    if (!object.path) return { ...object.position };
    const p = pathAt(object.path, now);
    return { x: p.x, y: object.position.y, z: p.z };
  }
  return surfacePoint(objectFrame(object, room), object.local.x, object.local.y);
}

/**
 * The heights an object's picture covers, standing upright: a sprite from its anchor up, an NPC as tall
 * as a Матия, a poster by its size around its spot on the wall, a rug or a ceiling hatch at its own height.
 */
export function objectSpan(object: SubspaceObject, room: RoomDimensions, now = walkClock.now()): { bottom: number; top: number } {
  if (object.kind === 'npc') return { bottom: object.position.y, top: object.position.y + ZONE_BODY * object.scale };
  if (object.kind === 'spatial') {
    const h = object.size.h * object.scale;
    const bottom = objectWorldPoint(object, room, now).y - object.anchor.y * h;
    return { bottom, top: bottom + h };
  }
  const y = objectWorldPoint(object, room, now).y;
  // A group's point is only a point: its height counts as a Матия's own.
  if (object.kind === 'group') return { bottom: y, top: y + ZONE_BODY };
  const half = isFlatSurface(object.wallId) ? 0 : (object.size.h * object.scale) / 2;
  return { bottom: y - half, top: y + half };
}

/**
 * How far in height an object is from a Матия standing with her feet at `feetY`: nothing while her body
 * (feet up to `ZONE_BODY`) and the object's picture share a height, else the gap between them.
 */
export function heightGap(object: SubspaceObject, room: RoomDimensions, feetY: number, now = walkClock.now()): number {
  const span = objectSpan(object, room, now);
  return Math.max(0, span.bottom - (feetY + ZONE_BODY), feetY - span.top);
}

/** The way from a Матия at (`x`, `feetY`, `z`) to an object: across the floor, joined with the gap in height. */
export function reachDistance(object: SubspaceObject, room: RoomDimensions, x: number, feetY: number, z: number, now = walkClock.now()): number {
  const p = objectFloorPosition(object, room, now);
  return Math.hypot(x - p.x, z - p.z, heightGap(object, room, feetY, now));
}

/** The height a zone's own measures start from: where the object stands (a poster's, the floor). */
export function zoneBase(object: SubspaceObject): number {
  return object.kind === 'wall' ? 0 : object.position.y;
}

/** Where an object stands on the floor plan — distances and proximity are measured from here. */
export function objectFloorPosition(object: SubspaceObject, room: RoomDimensions, now = walkClock.now()): { x: number; z: number } {
  if (object.kind === 'group') return { x: object.position.x, z: object.position.z };
  if (object.kind !== 'wall') {
    if (!object.path) return { x: object.position.x, z: object.position.z };
    const p = pathAt(object.path, now);
    return { x: p.x, z: p.z };
  }
  const p = surfacePoint(objectFrame(object, room), object.local.x, object.local.y);
  return { x: p.x, z: p.z };
}

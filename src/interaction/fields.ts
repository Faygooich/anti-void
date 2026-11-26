import type { MessageKey } from '../i18n/ru';

/** A select option shows either a translated label or a literal symbol (=, <, ≥…). */
export type SelectOption = { value: string; label: MessageKey } | { value: string; text: string };

/**
 * Declarative description of an editable parameter. The rule builder renders these generically,
 * so a new trigger/condition/action only declares its fields — no new UI code.
 */
export type FieldSpec<T> = {
  key: Extract<keyof T, string>;
  label: MessageKey;
  /** Shown only while this switch of the same step is on (a custom arrival's X and Z). */
  when?: Extract<keyof T, string>;
  /** Shown only while these fields of the same step hold these values (a zone's radius for a circle). */
  whenValue?: Partial<Record<Extract<keyof T, string>, string>>;
  /** Shown only while this says so (for what `when` and `whenValue` can't say). */
  visible?(value: T): boolean;
} & (
  | { kind: 'text'; multiline?: boolean; maxLength: number }
  | { kind: 'number'; min: number; max: number; step: number }
  | { kind: 'select'; options: readonly SelectOption[] }
  | { kind: 'boolean'; /** What a missing value means (an older rule): on. */ on?: boolean }
  /** `pixelKey`: a switch of the same step set on upload when the picture is small enough to be pixel art. */
  | { kind: 'asset'; accept: 'image' | 'audio'; pixelKey?: Extract<keyof T, string> }
  | { kind: 'varValue' }
  /** `auto`: the value may be null, shown as a switch with this label (the sky's colour, the kind's own...). */
  | { kind: 'color'; auto?: MessageKey }
  /** A signal's name, typed or picked from the ones the room already uses. */
  | { kind: 'signal' }
  /** A font as a profile's (the game's own, a ready-made one, or an uploaded file), stored as a reference; 'default' when unset. */
  | { kind: 'font' }
  /** A variable's name, picked from the owner's list for the scope in field `scopeKey`. */
  | { kind: 'varName'; scopeKey: Extract<keyof T, string> }
  /** Another variable (scope and name). */
  | { kind: 'varRef' }
  /** The buttons of a menu. */
  | { kind: 'menuButtons' }
  /** One object of the room (picked from a list or with a pipette). */
  | { kind: 'objectRef' }
  /** Points on the floor, placed by clicks one after another. */
  | { kind: 'route' }
  /** An emote id, picked from all emotes. */
  | { kind: 'emote' }
  /** One of the room's NPCs' dialogues (by id). */
  | { kind: 'dialogue' }
  /** One of the room's NPCs' states (by id). */
  | { kind: 'npcState' }
  /** One of the subspace's achievements (by id). */
  | { kind: 'achievement' }
  /** A window's own look (absent: the room's). */
  | { kind: 'windowLook' }
  /** One of the room's indicators ("Показать индикатор" steps, by their id), or all of them ("*"). */
  | { kind: 'hudPick' }
  /** A room camera, as «Атмосфера → Камера» sets it, or null: the room's own. */
  | { kind: 'camera' }
  /** A switch shown as «Плавно | Сразу» (true = at once). */
  | { kind: 'cut' }
);

export const TOGGLE_OPTIONS = [
  { value: 'on', label: 'mode_on' },
  { value: 'off', label: 'mode_off' },
  { value: 'toggle', label: 'mode_toggle' },
] as const satisfies readonly { value: string; label: MessageKey }[];

export const AUDIENCE_OPTIONS = [
  { value: 'all', label: 'audience_all' },
  { value: 'self', label: 'audience_self' },
] as const satisfies readonly { value: string; label: MessageKey }[];

export const VAR_OP_OPTIONS = [
  { value: 'set', label: 'op_set' },
  { value: 'add', label: 'op_add' },
  { value: 'sub', label: 'op_sub' },
  { value: 'mul', label: 'op_mul' },
  { value: 'random', label: 'op_random' },
  { value: 'toggle', label: 'op_toggle' },
] as const satisfies readonly { value: string; label: MessageKey }[];

export const VAR_SCOPE_OPTIONS = [
  { value: 'player', label: 'scope_player' },
  { value: 'subspace', label: 'scope_subspace' },
  { value: 'local', label: 'scope_local' },
  { value: 'group', label: 'scope_group' },
] as const satisfies readonly { value: string; label: MessageKey }[];

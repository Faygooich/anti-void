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
} & (
  | { kind: 'text'; multiline?: boolean; maxLength: number }
  | { kind: 'number'; min: number; max: number; step: number }
  | { kind: 'select'; options: readonly SelectOption[] }
  | { kind: 'boolean' }
  | { kind: 'asset'; accept: 'image' | 'audio' }
  | { kind: 'varValue' }
);

export const TOGGLE_OPTIONS = [
  { value: 'on', label: 'mode_on' },
  { value: 'off', label: 'mode_off' },
  { value: 'toggle', label: 'mode_toggle' },
] as const satisfies readonly { value: string; label: MessageKey }[];

export const VAR_OP_OPTIONS = [
  { value: 'set', label: 'op_set' },
  { value: 'add', label: 'op_add' },
  { value: 'toggle', label: 'op_toggle' },
] as const satisfies readonly { value: string; label: MessageKey }[];

import type { MessageKey } from '../i18n/ru';
import type { ConditionType, InteractionCondition } from '../types/interaction';
import { compareValues, type ConditionContext } from './context';
import type { FieldSpec } from './fields';

type ConditionOf<T extends ConditionType> = Extract<InteractionCondition, { type: T }>;

export interface ConditionHandler<T extends ConditionType> {
  type: T;
  label: MessageKey;
  create(): ConditionOf<T>;
  fields: FieldSpec<ConditionOf<T>>[];
  evaluate(condition: ConditionOf<T>, ctx: ConditionContext): boolean;
}

const COMPARE_OPTIONS = [
  { value: 'eq', text: '=' },
  { value: 'neq', text: '≠' },
  { value: 'gt', text: '>' },
  { value: 'lt', text: '<' },
  { value: 'gte', text: '≥' },
  { value: 'lte', text: '≤' },
] as const;

export const CONDITIONS: { [K in ConditionType]: ConditionHandler<K> } = {
  always: { type: 'always', label: 'cond_always', create: () => ({ type: 'always' }), fields: [], evaluate: () => true },
  playerState: {
    type: 'playerState',
    label: 'cond_playerState',
    create: () => ({ type: 'playerState', state: 'standing' }),
    fields: [
      {
        key: 'state',
        label: 'field_state',
        kind: 'select',
        options: [
          { value: 'standing', label: 'pstate_standing' },
          { value: 'moving', label: 'pstate_moving' },
          { value: 'owner', label: 'pstate_owner' },
          { value: 'guest', label: 'pstate_guest' },
        ],
      },
    ],
    evaluate: (c, { player }) => {
      switch (c.state) {
        case 'moving':
          return player.moving;
        case 'standing':
          return !player.moving;
        case 'owner':
          return player.isOwner;
        case 'guest':
          return !player.isOwner;
      }
    },
  },
  objectEnabled: {
    type: 'objectEnabled',
    label: 'cond_objectEnabled',
    create: () => ({ type: 'objectEnabled' }),
    fields: [],
    evaluate: (_c, { object }) => object.enabled,
  },
  objectDisabled: {
    type: 'objectDisabled',
    label: 'cond_objectDisabled',
    create: () => ({ type: 'objectDisabled' }),
    fields: [],
    evaluate: (_c, { object }) => !object.enabled,
  },
  variable: {
    type: 'variable',
    label: 'cond_variable',
    create: () => ({ type: 'variable', scope: 'local', name: 'count', op: 'gte', value: 1 }),
    fields: [
      {
        key: 'scope',
        label: 'field_scope',
        kind: 'select',
        options: [
          { value: 'local', label: 'scope_local' },
          { value: 'subspace', label: 'scope_subspace' },
        ],
      },
      { key: 'name', label: 'field_name', kind: 'text', maxLength: 40 },
      { key: 'op', label: 'field_op', kind: 'select', options: COMPARE_OPTIONS },
      { key: 'value', label: 'field_value', kind: 'varValue' },
    ],
    evaluate: (c, { object, vars }) => compareValues(c.scope === 'local' ? object.localVars[c.name] : vars[c.name], c.op, c.value),
  },
  distance: {
    type: 'distance',
    label: 'cond_distance',
    create: () => ({ type: 'distance', op: 'lt', value: 2 }),
    fields: [
      {
        key: 'op',
        label: 'field_op',
        kind: 'select',
        options: [
          { value: 'lt', text: '<' },
          { value: 'gt', text: '>' },
        ],
      },
      { key: 'value', label: 'field_radius', kind: 'number', min: 0, max: 50, step: 0.1 },
    ],
    evaluate: (c, { distance }) => (c.op === 'lt' ? distance < c.value : distance > c.value),
  },
};


export const CONDITION_TYPES = Object.keys(CONDITIONS) as ConditionType[];

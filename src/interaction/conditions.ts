import type { MessageKey } from '../i18n/ru';
import type { ConditionType, InteractionCondition } from '../types/interaction';
import { compareValues, hasAchievement, heldBy, itemStack, readVar, type ConditionContext } from './context';
import { VAR_SCOPE_OPTIONS, type FieldSpec } from './fields';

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
  { value: 'contains', label: 'op_contains' },
] as const;

export const CONDITIONS: { [K in ConditionType]: ConditionHandler<K> } = {
  hasAchievement: {
    type: 'hasAchievement',
    label: 'cond_hasAchievement',
    create: () => ({ type: 'hasAchievement', achievement: '' }),
    fields: [{ key: 'achievement', label: 'field_achievement', kind: 'achievement' }],
    evaluate: (c, ctx) => !!c.achievement && hasAchievement(ctx, c.achievement),
  },
  holdsItem: {
    type: 'holdsItem',
    label: 'cond_holdsItem',
    create: () => ({ type: 'holdsItem', item: '' }),
    fields: [{ key: 'item', label: 'field_itemName', kind: 'text', maxLength: 40 }],
    evaluate: (c, ctx) => {
      const stack = itemStack(heldBy(ctx));
      return !!stack.length && (!c.item.trim() || stack.some((s) => s.name === c.item.trim()));
    },
  },
  chance: {
    type: 'chance',
    label: 'cond_chance',
    create: () => ({ type: 'chance', percent: 50 }),
    fields: [{ key: 'percent', label: 'field_percent', kind: 'number', min: 0, max: 100, step: 1 }],
    evaluate: (c) => Math.random() * 100 < c.percent,
  },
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
          { value: 'crew', label: 'pstate_crew' },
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
        case 'crew':
          return !!player.isCrew;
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
  npcState: {
    type: 'npcState',
    label: 'cond_npcState',
    create: () => ({ type: 'npcState', state: '' }),
    fields: [{ key: 'state', label: 'field_npcState', kind: 'npcState' }],
    evaluate: (c, { object }) => object.kind === 'npc' && object.npc.live?.state === c.state,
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
      { key: 'scope', label: 'field_scope', kind: 'select', options: VAR_SCOPE_OPTIONS },
      { key: 'name', label: 'field_name', kind: 'varName', scopeKey: 'scope' },
      { key: 'op', label: 'field_op', kind: 'select', options: COMPARE_OPTIONS },
      { key: 'useVar', label: 'field_useVar', kind: 'boolean' },
      { key: 'from', label: 'field_fromVar', kind: 'varRef', when: 'useVar' },
      { key: 'value', label: 'field_value', kind: 'varValue', visible: (c) => !c.useVar },
    ],
    evaluate: (c, ctx) => compareValues(readVar(ctx, c.scope, c.name), c.op, c.useVar && c.from ? readVar(ctx, c.from.scope, c.from.name) : c.value),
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

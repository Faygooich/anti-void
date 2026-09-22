import type { MessageKey } from '../i18n/ru';
import type { InteractionTrigger, TriggerType } from '../types/interaction';
import type { FieldSpec } from './fields';

type TriggerOf<T extends TriggerType> = Extract<InteractionTrigger, { type: T }>;

/**
 * How a trigger is detected on the client:
 *  - `pointer`: a click on the object's sprite;
 *  - `key`: the interact key while standing close enough;
 *  - `zone`: the local Матия crossing a radius around the object (edge-detected).
 */
export type DetectionKind = 'pointer' | 'key' | 'contact' | 'zone';

export interface TriggerHandler<T extends TriggerType> {
  type: T;
  label: MessageKey;
  detection: DetectionKind;
  /** For zone triggers: fire on entering (`in`) or leaving (`out`). */
  edge?: 'in' | 'out';
  create(): TriggerOf<T>;
  fields: FieldSpec<TriggerOf<T>>[];
}

const radiusField = { key: 'radius', label: 'field_radius', kind: 'number', min: 0.3, max: 20, step: 0.1 } as const;

export const TRIGGERS: { [K in TriggerType]: TriggerHandler<K> } = {
  click: { type: 'click', label: 'trigger_click', detection: 'pointer', create: () => ({ type: 'click' }), fields: [] },
  interact: { type: 'interact', label: 'trigger_interact', detection: 'key', create: () => ({ type: 'interact' }), fields: [] },
  touch: { type: 'touch', label: 'trigger_touch', detection: 'contact', create: () => ({ type: 'touch' }), fields: [] },
  proximity: {
    type: 'proximity',
    label: 'trigger_proximity',
    detection: 'zone',
    edge: 'in',
    create: () => ({ type: 'proximity', radius: 2 }),
    fields: [radiusField],
  },
  enterArea: {
    type: 'enterArea',
    label: 'trigger_enterArea',
    detection: 'zone',
    edge: 'in',
    create: () => ({ type: 'enterArea', radius: 1.5 }),
    fields: [radiusField],
  },
  leaveArea: {
    type: 'leaveArea',
    label: 'trigger_leaveArea',
    detection: 'zone',
    edge: 'out',
    create: () => ({ type: 'leaveArea', radius: 1.5 }),
    fields: [radiusField],
  },
};

export const TRIGGER_TYPES = Object.keys(TRIGGERS) as TriggerType[];

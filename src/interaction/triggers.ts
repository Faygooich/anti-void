import type { MessageKey } from '../i18n/ru';
import type { InteractionTrigger, TriggerType, Zone } from '../types/interaction';
import { VAR_SCOPE_OPTIONS, type FieldSpec } from './fields';

type TriggerOf<T extends TriggerType> = Extract<InteractionTrigger, { type: T }>;

/**
 * How a trigger is detected:
 *  - `pointer`: a click on the object's sprite;
 *  - `key`: the interact key while standing close enough;
 *  - `contact`: the local Матия bumping into the object;
 *  - `zone`: the local Матия crossing the rule's zone around the object (edge-detected);
 *  - `signal`: never by a client — another rule sends it, on the authority;
 *  - `chat`: the authority, when a chat message comes in;
 *  - `server`: the authority by itself (the room's clock, someone coming in, a variable changing).
 */
export type DetectionKind = 'pointer' | 'key' | 'contact' | 'zone' | 'signal' | 'chat' | 'server';

export interface TriggerHandler<T extends TriggerType> {
  type: T;
  label: MessageKey;
  detection: DetectionKind;
  create(): TriggerOf<T>;
  fields: FieldSpec<TriggerOf<T>>[];
}

export const TRIGGERS: { [K in TriggerType]: TriggerHandler<K> } = {
  click: { type: 'click', label: 'trigger_click', detection: 'pointer', create: () => ({ type: 'click' }), fields: [] },
  interact: { type: 'interact', label: 'trigger_interact', detection: 'key', create: () => ({ type: 'interact' }), fields: [] },
  touch: { type: 'touch', label: 'trigger_touch', detection: 'contact', create: () => ({ type: 'touch' }), fields: [] },
  zone: {
    type: 'zone',
    label: 'trigger_zone',
    detection: 'zone',
    create: () => ({ type: 'zone', edge: 'in', shape: 'circle', radius: 1.5, w: 3, d: 3, height: 3 }),
    fields: [
      {
        key: 'edge',
        label: 'field_zoneEdge',
        kind: 'select',
        options: [
          { value: 'in', label: 'zone_in' },
          { value: 'out', label: 'zone_out' },
        ],
      },
      {
        key: 'shape',
        label: 'field_zoneShape',
        kind: 'select',
        options: [
          { value: 'circle', label: 'zone_circle' },
          { value: 'rect', label: 'zone_rect' },
        ],
      },
      { key: 'radius', label: 'field_radius', kind: 'number', min: 0.3, max: 20, step: 0.1, whenValue: { shape: 'circle' } },
      { key: 'w', label: 'field_zoneW', kind: 'number', min: 0.3, max: 40, step: 0.1, whenValue: { shape: 'rect' } },
      { key: 'd', label: 'field_zoneD', kind: 'number', min: 0.3, max: 40, step: 0.1, whenValue: { shape: 'rect' } },
    ],
  },
  chat: {
    type: 'chat',
    label: 'trigger_chat',
    detection: 'chat',
    create: () => ({ type: 'chat', words: '', radius: 3 }),
    fields: [
      { key: 'words', label: 'field_chatWords', kind: 'text', maxLength: 200 },
      { key: 'radius', label: 'field_radius', kind: 'number', min: 0.3, max: 50, step: 0.1 },
    ],
  },
  useItem: {
    type: 'useItem',
    label: 'trigger_useItem',
    detection: 'key',
    create: () => ({ type: 'useItem', item: '' }),
    fields: [{ key: 'item', label: 'field_itemName', kind: 'text', maxLength: 40 }],
  },
  itemDropped: {
    type: 'itemDropped',
    label: 'trigger_itemDropped',
    detection: 'server',
    create: () => ({ type: 'itemDropped', item: '' }),
    fields: [{ key: 'item', label: 'field_itemName', kind: 'text', maxLength: 40 }],
  },
  arrived: { type: 'arrived', label: 'trigger_arrived', detection: 'server', create: () => ({ type: 'arrived' }), fields: [] },
  roomStart: { type: 'roomStart', label: 'trigger_roomStart', detection: 'server', create: () => ({ type: 'roomStart' }), fields: [] },
  every: {
    type: 'every',
    label: 'trigger_every',
    detection: 'server',
    create: () => ({ type: 'every', seconds: 10 }),
    fields: [{ key: 'seconds', label: 'field_seconds', kind: 'number', min: 1, max: 86_400, step: 1 }],
  },
  clock: {
    type: 'clock',
    label: 'trigger_clock',
    detection: 'server',
    create: () => ({ type: 'clock', hour: 23, minute: 0 }),
    fields: [
      { key: 'hour', label: 'field_hour', kind: 'number', min: 0, max: 23, step: 1 },
      { key: 'minute', label: 'field_minute', kind: 'number', min: 0, max: 59, step: 1 },
    ],
  },
  varChanged: {
    type: 'varChanged',
    label: 'trigger_varChanged',
    detection: 'server',
    create: () => ({ type: 'varChanged', scope: 'subspace', name: 'count' }),
    fields: [
      { key: 'scope', label: 'field_scope', kind: 'select', options: VAR_SCOPE_OPTIONS },
      { key: 'name', label: 'field_name', kind: 'varName', scopeKey: 'scope' },
    ],
  },
  playerJoin: { type: 'playerJoin', label: 'trigger_playerJoin', detection: 'server', create: () => ({ type: 'playerJoin' }), fields: [] },
  playerLeave: { type: 'playerLeave', label: 'trigger_playerLeave', detection: 'server', create: () => ({ type: 'playerLeave' }), fields: [] },
  signal: {
    type: 'signal',
    label: 'trigger_signal',
    detection: 'signal',
    create: () => ({ type: 'signal', name: '' }),
    fields: [{ key: 'name', label: 'field_signal', kind: 'signal' }],
  },
};

export const TRIGGER_TYPES = Object.keys(TRIGGERS) as TriggerType[];

/** How tall a Матия is for a zone: her body, from the feet up, has to touch the zone's height. */
export const ZONE_BODY = 1.7;

/**
 * Whether a Матия at (dx, dz) from the object's floor spot, her feet `feetY` above the object's
 * own height, is in the zone, grown by `slack` metres. Without `feetY`, or for an endless zone, the
 * height is not looked at; otherwise the body (feet to ZONE_BODY above) has to reach into it.
 */
export function inZone(zone: Zone, dx: number, dz: number, slack = 0, feetY?: number): boolean {
  const x = dx - (zone.offset?.x ?? 0);
  const z = dz - (zone.offset?.z ?? 0);
  if (zone.shape === 'rect') {
    const a = ((zone.yaw ?? 0) * Math.PI) / 180;
    const lx = x * Math.cos(a) - z * Math.sin(a);
    const lz = x * Math.sin(a) + z * Math.cos(a);
    if (Math.abs(lx) > zone.w / 2 + slack || Math.abs(lz) > zone.d / 2 + slack) return false;
  } else if (Math.hypot(x, z) > zone.radius + slack) return false;
  if (zone.height === undefined || feetY === undefined) return true;
  const bottom = zone.offset?.y ?? 0;
  return feetY + ZONE_BODY >= bottom - slack && feetY <= bottom + zone.height + slack;
}

/** Whether a chat message holds one of the comma-separated words (case and ё/е do not matter). */
export function chatMatches(words: string, message: string): boolean {
  const norm = (t: string) => t.toLowerCase().replace(/ё/g, 'е');
  const text = norm(message);
  return words.split(',').map((w) => norm(w.trim())).some((w) => w.length > 0 && text.includes(w));
}

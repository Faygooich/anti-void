import type { MessageKey } from '../i18n/ru';
import type { ActionType, InteractionAction, ToggleMode } from '../types/interaction';
import { normalizeHandle } from '../model/handle';
import { applyVarOp, type ActionContext } from './context';
import { TOGGLE_OPTIONS, VAR_OP_OPTIONS, type FieldSpec } from './fields';

type ActionOf<T extends ActionType> = Extract<InteractionAction, { type: T }>;

export interface ActionHandler<T extends ActionType> {
  type: T;
  label: MessageKey;
  create(): ActionOf<T>;
  fields: FieldSpec<ActionOf<T>>[];
  /** Mutates the working copies in `ctx` and/or pushes presentation effects. Never runs user code. */
  execute(action: ActionOf<T>, ctx: ActionContext): void;
}

const toggle = (current: boolean, mode: ToggleMode): boolean => (mode === 'toggle' ? !current : mode === 'on');
const modeField = { key: 'mode', label: 'field_mode', kind: 'select', options: TOGGLE_OPTIONS } as const;
const secondsField = { key: 'seconds', label: 'field_seconds', kind: 'number', min: 0.5, max: 60, step: 0.5 } as const;

export const ACTIONS: { [K in ActionType]: ActionHandler<K> } = {
  showText: {
    type: 'showText',
    label: 'action_showText',
    create: () => ({ type: 'showText', text: '', seconds: 4 }),
    fields: [{ key: 'text', label: 'field_text', kind: 'text', multiline: true, maxLength: 500 }, secondsField],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'text', objectId: ctx.object.id, text: a.text, seconds: a.seconds });
    },
  },
  playAnimation: {
    type: 'playAnimation',
    label: 'action_playAnimation',
    create: () => ({ type: 'playAnimation', mode: 'toggle' }),
    fields: [
      {
        key: 'mode',
        label: 'field_mode',
        kind: 'select',
        options: [
          { value: 'play', label: 'mode_play' },
          { value: 'stop', label: 'mode_stop' },
          { value: 'toggle', label: 'mode_toggle' },
          { value: 'once', label: 'mode_once' },
        ],
      },
    ],
    execute: (a, ctx) => {
      const anim = ctx.object.animation;
      if (a.mode === 'once') ctx.fx.push({ kind: 'animOnce', objectId: ctx.object.id });
      else ctx.object.animation = { ...anim, playing: a.mode === 'toggle' ? !anim.playing : a.mode === 'play' };
    },
  },
  setSprite: {
    type: 'setSprite',
    label: 'action_setSprite',
    create: () => ({ type: 'setSprite', assetId: null, frameCount: 1 }),
    fields: [
      { key: 'assetId', label: 'field_asset', kind: 'asset', accept: 'image' },
      { key: 'frameCount', label: 'field_frameCount', kind: 'number', min: 1, max: 32, step: 1 },
    ],
    execute: (a, ctx) => {
      ctx.object.sprite = { ...ctx.object.sprite, assetId: a.assetId, frameCount: a.frameCount };
    },
  },
  setVisibility: {
    type: 'setVisibility',
    label: 'action_setVisibility',
    create: () => ({ type: 'setVisibility', mode: 'toggle' }),
    fields: [modeField],
    execute: (a, ctx) => {
      ctx.object.visible = toggle(ctx.object.visible, a.mode);
    },
  },
  setCollision: {
    type: 'setCollision',
    label: 'action_setCollision',
    create: () => ({ type: 'setCollision', mode: 'toggle' }),
    fields: [modeField],
    execute: (a, ctx) => {
      const o = ctx.object;
      if (o.kind === 'spatial') o.collision = { ...o.collision, enabled: toggle(o.collision.enabled, a.mode) };
    },
  },
  setEnabled: {
    type: 'setEnabled',
    label: 'action_setEnabled',
    create: () => ({ type: 'setEnabled', mode: 'toggle' }),
    fields: [modeField],
    execute: (a, ctx) => {
      ctx.object.enabled = toggle(ctx.object.enabled, a.mode);
    },
  },
  moveObject: {
    type: 'moveObject',
    label: 'action_moveObject',
    create: () => ({ type: 'moveObject', relative: true, x: 0.5, y: 0, z: 0 }),
    fields: [
      { key: 'relative', label: 'field_relative', kind: 'boolean' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'y', label: 'field_y', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1 },
    ],
    execute: (a, ctx) => {
      const o = ctx.object;
      if (o.kind === 'wall') {
        // On a surface: x runs along it, y up it (height on a wall, towards the far wall on the floor); z has no meaning.
        o.local = a.relative ? { x: o.local.x + a.x, y: o.local.y + a.y } : { x: a.x, y: a.y };
      } else {
        const p = o.position;
        o.position = a.relative ? { x: p.x + a.x, y: p.y + a.y, z: p.z + a.z } : { x: a.x, y: a.y, z: a.z };
      }
    },
  },
  moveMatia: {
    type: 'moveMatia',
    label: 'action_moveMatia',
    create: () => ({ type: 'moveMatia', x: 0, z: 0 }),
    fields: [
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1 },
    ],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'teleport', playerId: ctx.player.id, x: a.x, z: a.z });
    },
  },
  playSound: {
    type: 'playSound',
    label: 'action_playSound',
    create: () => ({ type: 'playSound', assetId: null, volume: 0.7 }),
    fields: [
      { key: 'assetId', label: 'field_asset', kind: 'asset', accept: 'audio' },
      { key: 'volume', label: 'field_volume', kind: 'number', min: 0, max: 1, step: 0.05 },
    ],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'sound', objectId: ctx.object.id, assetId: a.assetId, volume: a.volume });
    },
  },
  showImage: {
    type: 'showImage',
    label: 'action_showImage',
    create: () => ({ type: 'showImage', assetId: null, seconds: 5 }),
    fields: [{ key: 'assetId', label: 'field_asset', kind: 'asset', accept: 'image' }, secondsField],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'image', playerId: ctx.player.id, assetId: a.assetId, seconds: a.seconds });
    },
  },
  setLocalVar: {
    type: 'setLocalVar',
    label: 'action_setLocalVar',
    create: () => ({ type: 'setLocalVar', name: 'count', op: 'add', value: 1 }),
    fields: [
      { key: 'name', label: 'field_name', kind: 'text', maxLength: 40 },
      { key: 'op', label: 'field_op', kind: 'select', options: VAR_OP_OPTIONS },
      { key: 'value', label: 'field_value', kind: 'varValue' },
    ],
    execute: (a, ctx) => {
      const o = ctx.object;
      o.localVars = { ...o.localVars, [a.name]: applyVarOp(o.localVars[a.name], a.op, a.value) };
    },
  },
  setSubspaceVar: {
    type: 'setSubspaceVar',
    label: 'action_setSubspaceVar',
    create: () => ({ type: 'setSubspaceVar', name: 'score', op: 'add', value: 1 }),
    fields: [
      { key: 'name', label: 'field_name', kind: 'text', maxLength: 40 },
      { key: 'op', label: 'field_op', kind: 'select', options: VAR_OP_OPTIONS },
      { key: 'value', label: 'field_value', kind: 'varValue' },
    ],
    execute: (a, ctx) => {
      ctx.vars[a.name] = applyVarOp(ctx.vars[a.name], a.op, a.value);
      ctx.changedVars.add(a.name);
    },
  },
  openGuestbook: {
    type: 'openGuestbook',
    label: 'action_openGuestbook',
    create: () => ({ type: 'openGuestbook' }),
    fields: [],
    execute: (_a, ctx) => {
      ctx.fx.push({ kind: 'guestbook', playerId: ctx.player.id });
    },
  },
  goToSubspace: {
    type: 'goToSubspace',
    label: 'action_goToSubspace',
    create: () => ({ type: 'goToSubspace', handle: '', customArrival: false, x: 0, z: 0 }),
    fields: [
      { key: 'handle', label: 'field_handle', kind: 'text', maxLength: 40 },
      { key: 'customArrival', label: 'field_customArrival', kind: 'boolean' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1 },
    ],
    execute: (a, ctx) => {
      const handle = normalizeHandle(a.handle) ?? '';
      ctx.fx.push({ kind: 'portal', playerId: ctx.player.id, handle, arrival: a.customArrival ? { x: a.x, z: a.z } : null });
    },
  },
  wait: {
    type: 'wait',
    label: 'action_wait',
    create: () => ({ type: 'wait', seconds: 1 }),
    fields: [{ key: 'seconds', label: 'field_seconds', kind: 'number', min: 0.1, max: 120, step: 0.1 }],
    // The engine splits the rule here and hands the rest to the authority to run later.
    execute: () => {},
  },
};

export const ACTION_TYPES = Object.keys(ACTIONS) as ActionType[];

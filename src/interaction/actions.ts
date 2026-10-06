import type { MessageKey } from '../i18n/ru';
import type { ActionType, Audience, InteractionAction, ToggleMode } from '../types/interaction';
import type { AmbienceFog, AmbienceLight, AmbienceParticles } from '../types/subspace';
import { PARTICLE_KINDS } from '../types/subspace';
import { createGlow } from '../model/ambience';
import { normalizeHandle } from '../model/handle';
import { LIMITS } from '../model/schemas';
import { applyVarOp, fillVars, objectFloorPosition, objectWorldPoint, type ActionContext } from './context';
import { AUDIENCE_OPTIONS, TOGGLE_OPTIONS, VAR_OP_OPTIONS, type FieldSpec } from './fields';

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
const audienceField = { key: 'audience', label: 'field_audience', kind: 'select', options: AUDIENCE_OPTIONS } as const;
const fadeField = { key: 'fade', label: 'field_fade', kind: 'number', min: 0, max: 60, step: 0.5 } as const;
const unitField = <K extends string>(key: K, label: MessageKey) => ({ key, label, kind: 'number', min: 0, max: 1, step: 0.05 }) as const;

type AmbiencePart = { fog?: AmbienceFog; light?: AmbienceLight; particles?: AmbienceParticles };

/**
 * For everyone: into the room's ambience (one op when the rule is done, gliding for `fade`).
 * For whoever set it off: a personal layer sent to them alone.
 */
function setAmbience(ctx: ActionContext, audience: Audience, part: AmbiencePart, fade: number): void {
  if (audience === 'self') {
    ctx.fx.push({ kind: 'ambience', playerId: ctx.player.id, fog: part.fog ?? null, light: part.light ?? null, particles: part.particles ?? null, fade });
    return;
  }
  ctx.ambience = { ...ctx.ambience, ...part };
  ctx.ambienceFade = Math.max(ctx.ambienceFade, fade);
}

/** Screen effects go to the one player, or to the whole room. */
const screenTarget = (ctx: ActionContext, audience: Audience): string | null => (audience === 'self' ? ctx.player.id : null);

export const ACTIONS: { [K in ActionType]: ActionHandler<K> } = {
  showText: {
    type: 'showText',
    label: 'action_showText',
    create: () => ({ type: 'showText', text: '', seconds: 4, vars: false, atPoint: false, relative: true, x: 0, y: 2, z: 0 }),
    fields: [
      { key: 'text', label: 'field_text', kind: 'text', multiline: true, maxLength: 500 },
      { key: 'vars', label: 'field_vars', kind: 'boolean' },
      secondsField,
      { key: 'atPoint', label: 'field_atPoint', kind: 'boolean' },
      { key: 'relative', label: 'field_relativeToObject', kind: 'boolean', when: 'atPoint' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1, when: 'atPoint' },
      { key: 'y', label: 'field_y', kind: 'number', min: -50, max: 50, step: 0.1, when: 'atPoint' },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1, when: 'atPoint' },
    ],
    execute: (a, ctx) => {
      let at: { x: number; y: number; z: number } | undefined;
      if (a.atPoint) {
        const base = a.relative ? objectWorldPoint(ctx.object, ctx.room) : { x: 0, y: 0, z: 0 };
        at = { x: base.x + (a.x ?? 0), y: base.y + (a.y ?? 0), z: base.z + (a.z ?? 0) };
      }
      const text = a.vars ? fillVars(a.text, ctx.object.localVars, ctx.vars).slice(0, LIMITS.maxText) : a.text;
      ctx.fx.push({ kind: 'text', objectId: ctx.object.id, text, seconds: a.seconds, ...(at ? { at } : {}) });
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
    create: () => ({ type: 'moveMatia', x: 0, z: 0, relative: false }),
    fields: [
      { key: 'relative', label: 'field_relativeToObject', kind: 'boolean' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1 },
    ],
    execute: (a, ctx) => {
      const base = a.relative ? objectFloorPosition(ctx.object, ctx.room) : { x: 0, z: 0 };
      ctx.fx.push({ kind: 'teleport', playerId: ctx.player.id, x: base.x + a.x, z: base.z + a.z });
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
      if (Object.hasOwn(ctx.vars, a.name)) return; // the name belongs to the subspace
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
      if (Object.hasOwn(ctx.object.localVars, a.name)) return; // the name belongs to the object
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
      { key: 'toMenu', label: 'blinkieToMenu', kind: 'boolean' },
      { key: 'handle', label: 'field_handle', kind: 'text', maxLength: 40 },
      { key: 'customArrival', label: 'field_customArrival', kind: 'boolean' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1, when: 'customArrival' },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1, when: 'customArrival' },
    ],
    execute: (a, ctx) => {
      if (a.toMenu) return void ctx.fx.push({ kind: 'portal', playerId: ctx.player.id, handle: '', arrival: null, menu: true });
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
  setFog: {
    type: 'setFog',
    label: 'action_setFog',
    create: () => ({ type: 'setFog', mode: 'dense', color: null, density: 0.5, near: 2, fade: 2, audience: 'all' }),
    fields: [
      {
        key: 'mode',
        label: 'field_fogMode',
        kind: 'select',
        options: [
          { value: 'off', label: 'fog_off' },
          { value: 'linear', label: 'fog_linear' },
          { value: 'dense', label: 'fog_dense' },
        ],
      },
      { key: 'color', label: 'field_color', kind: 'color', auto: 'color_sky' },
      unitField('density', 'field_density'),
      { key: 'near', label: 'field_fogNear', kind: 'number', min: 0, max: 30, step: 0.5 },
      fadeField,
      audienceField,
    ],
    execute: (a, ctx) => setAmbience(ctx, a.audience, { fog: { mode: a.mode, color: a.color, near: a.near, density: a.density } }, a.fade),
  },
  setLight: {
    type: 'setLight',
    label: 'action_setLight',
    create: () => ({ type: 'setLight', brightness: 0.3, tint: '#9fb0ff', vignette: 0.3, fade: 1, audience: 'all' }),
    fields: [unitField('brightness', 'field_brightness'), { key: 'tint', label: 'field_tint', kind: 'color' }, unitField('vignette', 'field_vignette'), fadeField, audienceField],
    execute: (a, ctx) =>
      setAmbience(ctx, a.audience, { light: { brightness: a.brightness, tint: a.tint, vignette: a.vignette, sky: ctx.ambience.light.sky } }, a.fade),
  },
  setParticles: {
    type: 'setParticles',
    label: 'action_setParticles',
    create: () => ({ type: 'setParticles', kind: 'snow', density: 0.6, color: null, speed: 1, wind: 0, texture: null, size: 1, fade: 2, audience: 'all' }),
    fields: [
      { key: 'kind', label: 'field_particles', kind: 'select', options: PARTICLE_KINDS.map((k) => ({ value: k, label: `particles_${k}` as MessageKey })) },
      unitField('density', 'field_density'),
      { key: 'color', label: 'field_color', kind: 'color', auto: 'color_kind' },
      { key: 'speed', label: 'field_speed', kind: 'number', min: 0.1, max: 3, step: 0.1 },
      { key: 'wind', label: 'field_wind', kind: 'number', min: -1, max: 1, step: 0.1 },
      { key: 'texture', label: 'field_particleTexture', kind: 'asset', accept: 'image' },
      { key: 'size', label: 'field_particleSize', kind: 'number', min: 0.2, max: 5, step: 0.1 },
      fadeField,
      audienceField,
    ],
    execute: (a, ctx) =>
      setAmbience(ctx, a.audience, { particles: { kind: a.kind, density: a.density, color: a.color, speed: a.speed, wind: a.wind, texture: a.texture, size: a.size } }, a.fade),
  },
  resetAmbience: {
    type: 'resetAmbience',
    label: 'action_resetAmbience',
    create: () => ({ type: 'resetAmbience', fade: 1 }),
    fields: [fadeField],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'ambience', playerId: ctx.player.id, fog: null, light: null, particles: null, fade: a.fade });
    },
  },
  setGlow: {
    type: 'setGlow',
    label: 'action_setGlow',
    create: () => ({ type: 'setGlow', mode: 'toggle', color: null, audience: 'all' }),
    fields: [modeField, { key: 'color', label: 'field_color', kind: 'color', auto: 'color_keep' }, audienceField],
    execute: (a, ctx) => {
      if (a.audience === 'self') {
        ctx.fx.push({ kind: 'glow', playerId: ctx.player.id, objectId: ctx.object.id, mode: a.mode, color: a.color });
        return;
      }
      // An object that never glowed gets a warm lamp.
      const glow = ctx.object.glow ?? { ...createGlow(), on: false };
      ctx.object.glow = { ...glow, on: toggle(glow.on, a.mode), color: a.color ?? glow.color };
    },
  },
  flash: {
    type: 'flash',
    label: 'action_flash',
    create: () => ({ type: 'flash', color: '#ffffff', seconds: 0.4, strength: 0.8, audience: 'all' }),
    fields: [
      { key: 'color', label: 'field_color', kind: 'color' },
      { key: 'seconds', label: 'field_seconds', kind: 'number', min: 0.05, max: 10, step: 0.05 },
      unitField('strength', 'field_strength'),
      audienceField,
    ],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'flash', playerId: screenTarget(ctx, a.audience), color: a.color, seconds: a.seconds, strength: a.strength });
    },
  },
  lightning: {
    type: 'lightning',
    label: 'action_lightning',
    create: () => ({ type: 'lightning', strikes: 2, audience: 'all' }),
    fields: [{ key: 'strikes', label: 'field_strikes', kind: 'number', min: 1, max: 5, step: 1 }, audienceField],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'lightning', playerId: screenTarget(ctx, a.audience), strikes: a.strikes });
    },
  },
  shake: {
    type: 'shake',
    label: 'action_shake',
    create: () => ({ type: 'shake', strength: 0.5, seconds: 0.6, audience: 'all' }),
    fields: [unitField('strength', 'field_strength'), { key: 'seconds', label: 'field_seconds', kind: 'number', min: 0.05, max: 10, step: 0.05 }, audienceField],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'shake', playerId: screenTarget(ctx, a.audience), strength: a.strength, seconds: a.seconds });
    },
  },
};

export const ACTION_TYPES = Object.keys(ACTIONS) as ActionType[];

import { MAX_SHEET_FRAMES } from '../config/character';
import { planWalk } from '../model/navgrid';
import type { MessageKey } from '../i18n/ru';
import type { ActionType, Audience, Ease, FloorPoint, HeldItem, InteractionAction, ToggleMode } from '../types/interaction';
import type { SpawnPoint, StandingObject } from '../types/subspace';
import { pathAt } from '../model/path';
import { nearestInside } from '../model/roomShape';
import type { AmbienceFog, AmbienceLight, AmbienceParticles } from '../types/subspace';
import { PARTICLE_KINDS } from '../types/subspace';
import { createGlow } from '../model/ambience';
import { withCamera } from '../model/roomCamera';
import { normalizeHandle } from '../model/handle';
import { LIMITS } from '../model/schemas';
import { applyVarOp, fillText, fromStack, hasAchievement, heldBy, itemStack, objectFloorPosition, objectSpan, objectWorldPoint, readVar, writeVar, type ActionContext } from './context';
import { AUDIENCE_OPTIONS, TOGGLE_OPTIONS, VAR_OP_OPTIONS, VAR_SCOPE_OPTIONS, type FieldSpec } from './fields';
import { varToken } from './substitutions';
import { evalNumber } from '../utils/mathExpr';
import { newId } from '../utils/random';

const asNum = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);

type ActionOf<T extends ActionType> = Extract<InteractionAction, { type: T }>;

export interface ActionHandler<T extends ActionType> {
  type: T;
  label: MessageKey;
  create(): ActionOf<T>;
  fields: FieldSpec<ActionOf<T>>[];
  /** Mutates the working copies in `ctx` and/or pushes presentation effects. Never runs user code. */
  execute(action: ActionOf<T>, ctx: ActionContext): void;
}

const secondsGlide = { key: 'seconds', label: 'field_glideSeconds', kind: 'number', min: 0, max: 600, step: 0.1 } as const;
const easeField = {
  key: 'ease',
  label: 'field_ease',
  kind: 'select',
  options: [
    { value: 'smooth', label: 'ease_smooth' },
    { value: 'linear', label: 'ease_linear' },
    { value: 'in', label: 'ease_in' },
    { value: 'out', label: 'ease_out' },
    { value: 'bounce', label: 'ease_bounce' },
  ],
} as const;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** The change this step makes runs over `seconds` on every screen (none: at once). */
/** A relative move repeated by a rule stops at the edge of the world instead of leaving it. */
const inWorld = (v: number): number => Math.min(LIMITS.worldCoord, Math.max(-LIMITS.worldCoord, v));

/**
 * «Изменить точку спавна»'s point as a spawn: on the room's floor (nobody comes in through a wall)
 * and under its ceiling, as the editor keeps the room's own.
 */
function spawnAt(a: ActionOf<'setSpawn'>, ctx: ActionContext): SpawnPoint {
  const base = a.relative ? objectFloorPosition(ctx.object, ctx.room, ctx.clock) : { x: 0, z: 0 };
  const p = nearestInside(ctx.room, base.x + a.x, base.z + a.z);
  const h = round2(Math.min(Math.max(0, a.y ?? 0), ctx.room.height));
  return h > 0 ? { x: round2(p.x), y: round2(p.z), h } : { x: round2(p.x), y: round2(p.z) };
}

function glide(ctx: ActionContext, seconds: number, ease: Ease): void {
  if (ctx.object.kind === 'group') return;
  if (seconds > 0) ctx.object.glide = { seconds, ease, at: ctx.clock };
  else delete ctx.object.glide;
}

/** Where a walk starts from: where the object is on its current walk, else where it stands. */
function walkingFrom(o: StandingObject, now: number): FloorPoint {
  if (!o.path) return { x: o.position.x, z: o.position.z };
  const p = pathAt(o.path, now);
  return { x: round2(p.x), z: round2(p.z) };
}

/**
 * Sets a walk off from where the object is now. An NPC goes around what's in the way (and as near
 * as it can to a stop it can't reach); any other object glides straight, through anything.
 */
function walk(o: StandingObject, ctx: ActionContext, stops: readonly FloorPoint[], loop: boolean, speed: number): void {
  const here = walkingFrom(o, ctx.clock);
  if (o.kind === 'npc') {
    const plan = planWalk(ctx.nav(), here, stops, loop, LIMITS.maxPathPoints);
    o.path = { points: plan.points, start: ctx.clock, speed, loop, lead: plan.lead };
    if (plan.missed) ctx.missed.push(o.id);
  } else {
    o.path = { points: [here, ...stops], start: ctx.clock, speed, loop };
  }
  delete o.glide;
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
    create: () => ({ type: 'showText', text: '', seconds: 4, atPoint: false, relative: true, x: 0, y: 2, z: 0 }),
    fields: [
      { key: 'text', label: 'field_text', kind: 'text', multiline: true, maxLength: 500 },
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
        const base = a.relative ? objectWorldPoint(ctx.object, ctx.room, ctx.clock) : { x: 0, y: 0, z: 0 };
        at = { x: base.x + (a.x ?? 0), y: base.y + (a.y ?? 0), z: base.z + (a.z ?? 0) };
      }
      ctx.fx.push({ kind: 'text', objectId: ctx.object.id, text: a.text.slice(0, LIMITS.maxText), seconds: a.seconds, ...(at ? { at } : {}) });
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
      if (ctx.object.kind === 'group') return;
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
      { key: 'frameCount', label: 'field_frameCount', kind: 'number', min: 1, max: MAX_SHEET_FRAMES, step: 1 },
    ],
    execute: (a, ctx) => {
      if (ctx.object.kind === 'group') return;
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
      secondsGlide,
      easeField,
    ],
    execute: (a, ctx) => {
      const o = ctx.object;
      glide(ctx, a.seconds ?? 0, a.ease ?? 'smooth');
      // A move stops a walk: the object goes from where it is.
      if (o.kind !== 'group') delete o.path;
      if (o.kind === 'wall') {
        // On a surface: x runs along it, y up it (height on a wall, towards the far wall on the floor); z has no meaning.
        o.local = a.relative ? { x: inWorld(o.local.x + a.x), y: inWorld(o.local.y + a.y) } : { x: a.x, y: a.y };
      } else {
        const p = o.position;
        o.position = a.relative ? { x: inWorld(p.x + a.x), y: inWorld(p.y + a.y), z: inWorld(p.z + a.z) } : { x: a.x, y: a.y, z: a.z };
      }
    },
  },
  turnObject: {
    type: 'turnObject',
    label: 'action_turnObject',
    create: () => ({ type: 'turnObject', relative: true, degrees: 90, seconds: 1, ease: 'smooth' }),
    fields: [{ key: 'relative', label: 'field_relative', kind: 'boolean' }, { key: 'degrees', label: 'field_degrees', kind: 'number', min: -3600, max: 3600, step: 5 }, { key: 'tiltX', label: 'rotationX', kind: 'number', min: -3600, max: 3600, step: 5 }, { key: 'tiltZ', label: 'rotationZ', kind: 'number', min: -3600, max: 3600, step: 5 }, { key: 'turnCollider', label: 'field_turnCollider', kind: 'boolean', on: true }, secondsGlide, easeField],
    execute: (a, ctx) => {
      glide(ctx, a.seconds, a.ease);
      const o = ctx.object;
      const tx = a.tiltX ?? 0, tz = a.tiltZ ?? 0, keepX = a.tiltX === undefined, keepZ = a.tiltZ === undefined;
      if ((a.tiltX !== undefined || a.tiltZ !== undefined) && o.kind !== 'npc' && o.kind !== 'group') {
        const fold = (v: number) => (Math.abs(v) > 360 ? v % 360 : v);
        if (o.kind === 'wall') {
          const t0 = o.tilt ?? { x: 0, y: 0 };
          o.tilt = { x: keepX ? t0.x : fold(a.relative ? t0.x + tx : tx), y: keepZ ? t0.y : fold(a.relative ? t0.y + tz : tz) };
        } else {
          o.tilt = { x: keepX ? o.tilt.x : fold(a.relative ? o.tilt.x + tx : tx), z: keepZ ? o.tilt.z : fold(a.relative ? o.tilt.z + tz : tz) };
        }
      }
      const before = ctx.object.rotation;
      const turned = a.relative ? before + a.degrees : a.degrees;
      // Turn after turn a relative rule adds up; folded back by whole turns long before the schema's limit.
      ctx.object.rotation = Math.abs(turned) > LIMITS.maxRotation / 10 ? turned % 360 : turned;
      if (o.kind === 'spatial') {
        // The collider turns with the object (the default); unticked, it stays as it stood.
        const fixed = o.billboard === 'none';
        if (a.turnCollider === false) o.collision = { ...o.collision, yaw: o.collision.yaw ?? (fixed ? before : 0) };
        else if (fixed) delete o.collision.yaw;
        else o.collision = { ...o.collision, yaw: o.rotation };
      }
    },
  },
  resizeObject: {
    type: 'resizeObject',
    label: 'action_resizeObject',
    create: () => ({ type: 'resizeObject', multiply: true, scale: 1.5, seconds: 1, ease: 'bounce' }),
    fields: [{ key: 'multiply', label: 'field_multiply', kind: 'boolean' }, { key: 'scale', label: 'scale', kind: 'number', min: 0.05, max: 20, step: 0.05 }, secondsGlide, easeField],
    execute: (a, ctx) => {
      glide(ctx, a.seconds, a.ease);
      ctx.object.scale = Math.min(20, Math.max(0.05, a.multiply ? ctx.object.scale * a.scale : a.scale));
    },
  },
  fadeObject: {
    type: 'fadeObject',
    label: 'action_fadeObject',
    create: () => ({ type: 'fadeObject', opacity: 0.3, seconds: 1, ease: 'smooth' }),
    fields: [unitField('opacity', 'field_opacity'), secondsGlide, easeField],
    execute: (a, ctx) => {
      if (ctx.object.kind === 'group') return;
      glide(ctx, a.seconds, a.ease);
      ctx.object.opacity = a.opacity;
    },
  },
  walkRoute: {
    type: 'walkRoute',
    label: 'action_walkRoute',
    create: () => ({ type: 'walkRoute', points: [], loop: false, speed: 1.4 }),
    fields: [
      { key: 'points', label: 'field_route', kind: 'route' },
      { key: 'loop', label: 'field_loop', kind: 'boolean' },
      { key: 'speed', label: 'field_speed', kind: 'number', min: 0.1, max: 20, step: 0.1 },
    ],
    execute: (a, ctx) => {
      const o = ctx.object;
      if (o.kind === 'wall' || o.kind === 'group' || !a.points.length) return;
      walk(o, ctx, a.points, a.loop, a.speed);
    },
  },
  walkTo: {
    type: 'walkTo',
    label: 'action_walkTo',
    create: () => ({ type: 'walkTo', relative: false, x: 0, z: 0, speed: 1.4 }),
    fields: [
      { key: 'relative', label: 'field_relativeToObject', kind: 'boolean' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'speed', label: 'field_speed', kind: 'number', min: 0.1, max: 20, step: 0.1 },
    ],
    execute: (a, ctx) => {
      const o = ctx.object;
      if (o.kind === 'wall' || o.kind === 'group') return;
      const here = walkingFrom(o, ctx.clock);
      walk(o, ctx, [a.relative ? { x: here.x + a.x, z: here.z + a.z } : { x: a.x, z: a.z }], false, a.speed);
    },
  },
  stopWalking: {
    type: 'stopWalking',
    label: 'action_stopWalking',
    create: () => ({ type: 'stopWalking' }),
    fields: [],
    execute: (_a, ctx) => {
      const o = ctx.object;
      if (o.kind === 'wall' || o.kind === 'group' || !o.path) return;
      const p = pathAt(o.path, ctx.clock);
      o.position = { ...o.position, x: round2(p.x), z: round2(p.z) };
      delete o.path;
    },
  },
  npcEmote: {
    type: 'npcEmote',
    label: 'action_npcEmote',
    create: () => ({ type: 'npcEmote', emote: 'wave' }),
    fields: [{ key: 'emote', label: 'field_emote', kind: 'emote' }],
    execute: (a, ctx) => {
      if (ctx.object.kind === 'npc') ctx.fx.push({ kind: 'npcEmote', objectId: ctx.object.id, emote: a.emote });
    },
  },
  startDialogue: {
    type: 'startDialogue',
    label: 'action_startDialogue',
    create: () => ({ type: 'startDialogue', dialogue: '' }),
    fields: [{ key: 'dialogue', label: 'field_dialogue', kind: 'dialogue' }],
    execute: (a, ctx) => {
      const o = ctx.object;
      if (!ctx.player.id || !a.dialogue) return;
      // Not an NPC's rule: the room finds the NPC that owns the dialogue and it speaks (nothing if there is none).
      if (o.kind === 'npc' && !o.npc.brain.dialogues.some((d) => d.id === a.dialogue)) return;
      ctx.prompts.push({ kind: 'dialogue', playerId: ctx.player.id, objectId: o.id, depth: 0, dialogue: a.dialogue });
    },
  },
  setNpcState: {
    type: 'setNpcState',
    label: 'action_setNpcState',
    create: () => ({ type: 'setNpcState', state: '' }),
    fields: [{ key: 'state', label: 'field_npcState', kind: 'npcState' }],
    execute: (a, ctx) => {
      const o = ctx.object;
      if (o.kind === 'npc' && o.npc.brain.states.some((s) => s.id === a.state)) ctx.npcGoto.push({ objectId: o.id, state: a.state, playerId: ctx.player.id });
    },
  },
  sitOn: {
    type: 'sitOn',
    label: 'action_sitOn',
    create: () => ({ type: 'sitOn', pose: 'sit', facing: 0, atPoint: false, relative: true, x: 0, y: 0.5, z: 0, layer: 'over' }),
    fields: [
      {
        key: 'pose',
        label: 'field_pose',
        kind: 'select',
        options: [
          { value: 'sit', label: 'pose_sit' },
          { value: 'lie', label: 'pose_lie' },
        ],
      },
      {
        key: 'facing',
        label: 'field_facing',
        kind: 'select',
        options: [
          { value: '0', label: 'facing_keep' },
          { value: '1', label: 'facing_right' },
          { value: '-1', label: 'facing_left' },
        ],
      },
      { key: 'atPoint', label: 'field_sitAtPoint', kind: 'boolean' },
      { key: 'relative', label: 'field_relativeToObject', kind: 'boolean', when: 'atPoint' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1, when: 'atPoint' },
      { key: 'y', label: 'field_y', kind: 'number', min: -50, max: 50, step: 0.1, when: 'atPoint' },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1, when: 'atPoint' },
      {
        key: 'layer',
        label: 'field_seatLayer',
        kind: 'select',
        options: [
          { value: 'over', label: 'seatLayer_over' },
          { value: 'auto', label: 'seatLayer_auto' },
        ],
      },
    ],
    execute: (a, ctx) => {
      if (!ctx.player.id) return;
      // On the object's spot on the floor, or at its own seat point (like a text's point: from the object, or from the room's centre).
      let at: { x: number; y: number; z: number };
      if (a.atPoint) {
        const base = a.relative !== false ? objectWorldPoint(ctx.object, ctx.room, ctx.clock) : { x: 0, y: 0, z: 0 };
        at = { x: base.x + (a.x ?? 0), y: Math.max(0, base.y + (a.y ?? 0)), z: base.z + (a.z ?? 0) };
      } else {
        // On the object itself: the seat is halfway up its picture.
        const p = objectFloorPosition(ctx.object, ctx.room, ctx.clock);
        const span = objectSpan(ctx.object, ctx.room, ctx.clock);
        at = { x: p.x, y: Math.max(0, (span.bottom + span.top) / 2), z: p.z };
      }
      ctx.fx.push({
        kind: 'pose',
        playerId: ctx.player.id,
        emote: a.pose === 'lie' ? 'lieDown' : 'sitDown',
        x: at.x,
        z: at.z,
        facing: Number(a.facing),
        ...(at.y > 0 ? { y: at.y } : {}),
        ...((a.layer ?? 'over') === 'over' ? { over: ctx.object.id } : {}),
      });
    },
  },
  matiaEmote: {
    type: 'matiaEmote',
    label: 'action_matiaEmote',
    create: () => ({ type: 'matiaEmote', emote: 'drink', activity: '', seconds: 5 }),
    fields: [
      { key: 'emote', label: 'field_emote', kind: 'emote' },
      {
        key: 'activity',
        label: 'field_activity',
        kind: 'select',
        options: [
          { value: '', label: 'activity_none' },
          { value: 'build', label: 'activity_build' },
          { value: 'write', label: 'activity_write' },
          { value: 'read', label: 'activity_read' },
          { value: 'type', label: 'activity_type' },
        ],
      },
      { key: 'seconds', label: 'field_seconds', kind: 'number', min: 0, max: 600, step: 0.5, visible: (a) => !!a.activity },
    ],
    execute: (a, ctx) => {
      if (ctx.player.id) ctx.fx.push({ kind: 'emote', playerId: ctx.player.id, emote: a.emote, activity: a.activity || null, seconds: a.seconds });
    },
  },
  freezePlayer: {
    type: 'freezePlayer',
    label: 'action_freezePlayer',
    create: () => ({ type: 'freezePlayer', seconds: 3 }),
    fields: [{ key: 'seconds', label: 'field_seconds', kind: 'number', min: 0.1, max: 60, step: 0.1 }],
    execute: (a, ctx) => {
      if (ctx.player.id) ctx.fx.push({ kind: 'freeze', playerId: ctx.player.id, seconds: a.seconds });
    },
  },
  lookAt: {
    type: 'lookAt',
    label: 'action_lookAt',
    create: () => ({ type: 'lookAt' }),
    fields: [],
    execute: (_a, ctx) => {
      if (!ctx.player.id) return;
      const p = objectWorldPoint(ctx.object, ctx.room, ctx.clock);
      ctx.fx.push({ kind: 'lookAt', playerId: ctx.player.id, x: p.x, y: p.y, z: p.z });
    },
  },
  moveMatia: {
    type: 'moveMatia',
    label: 'action_moveMatia',
    create: () => ({ type: 'moveMatia', x: 0, z: 0, relative: false }),
    fields: [
      { key: 'relative', label: 'field_relativeToObject', kind: 'boolean' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'y', label: 'field_y', kind: 'number', min: 0, max: 50, step: 0.1 },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1 },
    ],
    execute: (a, ctx) => {
      const base = a.relative ? objectFloorPosition(ctx.object, ctx.room, ctx.clock) : { x: 0, z: 0 };
      // The height is above the floor, as typed; she lands from there on the floor or on what stands under her.
      ctx.fx.push({ kind: 'teleport', playerId: ctx.player.id, x: base.x + a.x, z: base.z + a.z, ...(a.y && a.y > 0 ? { y: a.y } : {}) });
    },
  },
  setSpawn: {
    type: 'setSpawn',
    label: 'action_setSpawn',
    create: () => ({ type: 'setSpawn', mode: 'player', x: 0, z: 0, relative: true }),
    fields: [
      {
        key: 'mode',
        label: 'field_spawnMode',
        kind: 'select',
        options: [
          { value: 'room', label: 'spawnMode_room' },
          { value: 'player', label: 'spawnMode_player' },
          { value: 'reset', label: 'spawnMode_reset' },
        ],
      },
      { key: 'relative', label: 'field_relativeToObject', kind: 'boolean', visible: (a) => a.mode !== 'reset' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1, visible: (a) => a.mode !== 'reset' },
      { key: 'y', label: 'field_y', kind: 'number', min: 0, max: 50, step: 0.1, visible: (a) => a.mode !== 'reset' },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1, visible: (a) => a.mode !== 'reset' },
    ],
    execute: (a, ctx) => {
      if (a.mode === 'reset') {
        if (ctx.player.id) ctx.ownSpawns.set(ctx.player.id, null);
        return;
      }
      const spawn = spawnAt(a, ctx);
      if (a.mode === 'room') {
        if (ctx.spawn) ctx.spawn = spawn;
      } else if (ctx.player.id) ctx.ownSpawns.set(ctx.player.id, spawn);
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
    create: () => ({ type: 'showImage', assetId: null, seconds: 5, size: 100, offsetX: 0, offsetY: 0 }),
    fields: [
      { key: 'assetId', label: 'field_asset', kind: 'asset', accept: 'image' },
      { key: 'size', label: 'field_imageSize', kind: 'number', min: 5, max: 500, step: 5 },
      { key: 'offsetX', label: 'field_imageOffsetX', kind: 'number', min: -100, max: 100, step: 1 },
      { key: 'offsetY', label: 'field_imageOffsetY', kind: 'number', min: -100, max: 100, step: 1 },
      { key: 'caption', label: 'field_imageCaption', kind: 'text', multiline: true, maxLength: LIMITS.maxText },
      { key: 'captionFont', label: 'field_imageCaptionFont', kind: 'font', visible: (a) => !!a.caption },
      { key: 'captionColor', label: 'field_imageCaptionColor', kind: 'color', auto: 'color_default', visible: (a) => !!a.caption },
      secondsField,
    ],
    execute: (a, ctx) => {
      const caption = (a.caption ?? '').slice(0, LIMITS.maxText);
      ctx.fx.push({ kind: 'image', playerId: ctx.player.id, assetId: a.assetId, seconds: a.seconds, ...(a.size !== undefined ? { size: a.size } : {}), ...(a.offsetX ? { offsetX: a.offsetX } : {}), ...(a.offsetY ? { offsetY: a.offsetY } : {}), ...(caption ? { caption, ...(a.captionFont && a.captionFont !== 'default' ? { captionFont: a.captionFont } : {}), ...(a.captionColor ? { captionColor: a.captionColor } : {}) } : {}) });
    },
  },
  setVar: {
    type: 'setVar',
    label: 'action_setVar',
    create: () => ({ type: 'setVar', scope: 'subspace', name: 'count', op: 'add', value: 1 }),
    fields: [
      { key: 'scope', label: 'field_scope', kind: 'select', options: VAR_SCOPE_OPTIONS },
      { key: 'name', label: 'field_name', kind: 'varName', scopeKey: 'scope' },
      { key: 'op', label: 'field_op', kind: 'select', options: VAR_OP_OPTIONS },
      { key: 'useVar', label: 'field_useVar', kind: 'boolean', visible: (a) => a.op !== 'toggle' && a.op !== 'random' },
      { key: 'from', label: 'field_fromVar', kind: 'varRef', visible: (a) => !!a.useVar && a.op !== 'toggle' && a.op !== 'random' },
      { key: 'value', label: 'field_value', kind: 'varValue', visible: (a) => a.op === 'random' || (a.op !== 'toggle' && !a.useVar) },
      { key: 'max', label: 'field_randomMax', kind: 'number', min: -1e6, max: 1e6, step: 1, visible: (a) => a.op === 'random' },
    ],
    execute: (a, ctx) => {
      const value = a.useVar && a.from ? (readVar(ctx, a.from.scope, a.from.name) ?? 0) : a.value;
      writeVar(ctx, a.scope, a.name, applyVarOp(readVar(ctx, a.scope, a.name), a.op, value, a.max ?? asNum(a.value)));
    },
  },
  showMenu: {
    type: 'showMenu',
    label: 'action_showMenu',
    create: () => ({ type: 'showMenu', title: '', text: '', buttons: [{ label: '', price: '', image: null, signal: '' }] }),
    fields: [
      { key: 'title', label: 'field_menuTitle', kind: 'text', maxLength: LIMITS.maxMenuTitle },
      { key: 'text', label: 'field_text', kind: 'text', multiline: true, maxLength: 500 },
      { key: 'image', label: 'field_promptImage', kind: 'asset', accept: 'image' },
      { key: 'imageSize', label: 'field_imageSize', kind: 'number', min: 5, max: 500, step: 5, visible: (a) => !!a.image },
      { key: 'imageOffsetX', label: 'field_imageOffsetX', kind: 'number', min: -100, max: 100, step: 1, visible: (a) => !!a.image },
      { key: 'imageOffsetY', label: 'field_imageOffsetY', kind: 'number', min: -100, max: 100, step: 1, visible: (a) => !!a.image },
      { key: 'speaker', label: 'field_speaker', kind: 'boolean' },
      { key: 'buttons', label: 'field_menuButtons', kind: 'menuButtons' },
      { key: 'look', label: 'field_windowLook', kind: 'windowLook' },
    ],
    execute: (a, ctx) => {
      // An NPC's line: over its head too, and the box carries its name.
      if (a.speaker) ctx.fx.push({ kind: 'text', objectId: ctx.object.id, text: a.text.slice(0, LIMITS.maxText), seconds: 4 });
      ctx.prompts.push({
        kind: 'menu',
        playerId: ctx.player.id,
        objectId: ctx.object.id,
        depth: 0,
        title: (a.speaker ? fillText(ctx.object.name, ctx) : a.title).slice(0, LIMITS.maxMenuTitle),
        text: a.text.slice(0, LIMITS.maxText),
        buttons: a.buttons.map((b) => ({ ...b, label: b.label.slice(0, LIMITS.maxMenuLabel), price: b.price.slice(0, LIMITS.maxMenuPrice) })),
        ...(a.look ? { look: a.look } : {}),
        ...(a.image ? { image: a.image, ...(a.imageSize ? { imageSize: a.imageSize } : {}), ...(a.imageOffsetX ? { imageOffsetX: a.imageOffsetX } : {}), ...(a.imageOffsetY ? { imageOffsetY: a.imageOffsetY } : {}) } : {}),
      });
    },
  },
  askPlayer: {
    type: 'askPlayer',
    label: 'action_askPlayer',
    create: () => ({ type: 'askPlayer', text: '', scope: 'player', name: 'answer', signal: '' }),
    fields: [
      { key: 'text', label: 'field_question', kind: 'text', multiline: true, maxLength: 500 },
      { key: 'image', label: 'field_promptImage', kind: 'asset', accept: 'image' },
      { key: 'scope', label: 'field_answerScope', kind: 'select', options: VAR_SCOPE_OPTIONS },
      { key: 'name', label: 'field_answerVar', kind: 'varName', scopeKey: 'scope' },
      { key: 'signal', label: 'field_answerSignal', kind: 'signal' },
      { key: 'look', label: 'field_windowLook', kind: 'windowLook' },
    ],
    execute: (a, ctx) => {
      ctx.prompts.push({ kind: 'ask', playerId: ctx.player.id, objectId: ctx.object.id, depth: 0, text: a.text.slice(0, LIMITS.maxText), scope: a.scope, name: a.name, signal: a.signal, ...(a.look ? { look: a.look } : {}), ...(a.image ? { image: a.image } : {}) });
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
  setCamera: {
    type: 'setCamera',
    label: 'action_setCamera',
    create: () => ({ type: 'setCamera', camera: { mode: 'iso' }, instant: false, audience: 'all' }),
    fields: [{ key: 'camera', label: 'field_cameraView', kind: 'camera' }, { key: 'instant', label: 'field_cameraCut', kind: 'cut' }, audienceField],
    execute: (a, ctx) => {
      if (a.audience === 'self') {
        if (ctx.player.id) ctx.fx.push({ kind: 'camera', playerId: ctx.player.id, camera: a.camera, instant: a.instant });
        return;
      }
      // Everyone: a new camera is the room's own from now on; «камера комнаты» takes everyone's own ones off.
      if (!a.camera) {
        ctx.fx.push({ kind: 'camera', playerId: null, camera: null, instant: a.instant });
        return;
      }
      ctx.ambience = withCamera(ctx.ambience, a.camera);
      if (a.instant) ctx.cameraInstant = true;
    },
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
      if (ctx.object.kind === 'group') return;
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
  repeat: {
    type: 'repeat',
    label: 'action_repeat',
    create: () => ({ type: 'repeat', times: 3 }),
    fields: [{ key: 'times', label: 'field_times', kind: 'number', min: 1, max: LIMITS.maxRepeat, step: 1 }],
    // The engine runs the steps after it this many times.
    execute: () => {},
  },
  oneOf: {
    type: 'oneOf',
    label: 'action_oneOf',
    create: () => ({ type: 'oneOf', count: 2 }),
    fields: [{ key: 'count', label: 'field_oneOfCount', kind: 'number', min: 1, max: LIMITS.maxActions, step: 1 }],
    // The engine keeps one of the next steps.
    execute: () => {},
  },
  cancelWaits: {
    type: 'cancelWaits',
    label: 'action_cancelWaits',
    create: () => ({ type: 'cancelWaits' }),
    fields: [],
    execute: (_a, ctx) => {
      ctx.cancels.add(ctx.object.id);
    },
  },
  showHud: {
    type: 'showHud',
    label: 'action_showHud',
    // Its own id: "Убрать индикатор" picks it from the room's indicators, nobody types it.
    create: () => ({ type: 'showHud', key: newId('h_'), label: 'Счёт', mode: 'variable', seconds: 0, audience: 'self', var: { scope: 'player', name: 'score' } }),
    fields: [
      {
        key: 'mode',
        label: 'field_hudMode',
        kind: 'select',
        options: [
          { value: 'variable', label: 'hud_variable' },
          { value: 'text', label: 'hud_text' },
          { value: 'countdown', label: 'hud_countdown' },
          { value: 'progress', label: 'hud_progress' },
        ],
      },
      { key: 'var', label: 'field_hudVar', kind: 'varRef', whenValue: { mode: 'variable' } },
      { key: 'label', label: 'field_hudCaption', kind: 'text', maxLength: LIMITS.maxHudKey, whenValue: { mode: 'variable' } },
      { key: 'label', label: 'field_text', kind: 'text', maxLength: LIMITS.maxHudLabel, visible: (a) => a.mode !== 'variable' },
      { key: 'seconds', label: 'field_hudSeconds', kind: 'number', min: 0, max: 3600, step: 0.5 },
      audienceField,
    ],
    execute: (a, ctx) => {
      // The words go out with their {…}: every player's screen fills them in and keeps them up to date.
      const label = a.mode === 'variable' ? (a.var ? `${a.label ? `${a.label}: ` : ''}${varToken(a.var.scope, a.var.name)}` : a.label) : a.label;
      const mode = a.mode === 'variable' ? 'text' : a.mode;
      ctx.fx.push({ kind: 'hud', playerId: screenTarget(ctx, a.audience), key: a.key, label: label.slice(0, LIMITS.maxHudLabel), mode, seconds: a.seconds, objectId: ctx.object.id });
    },
  },
  hideHud: {
    type: 'hideHud',
    label: 'action_hideHud',
    create: () => ({ type: 'hideHud', key: '*', audience: 'self' }),
    fields: [{ key: 'key', label: 'field_hudWhich', kind: 'hudPick' }, audienceField],
    execute: (a, ctx) => {
      ctx.fx.push({ kind: 'hudHide', playerId: screenTarget(ctx, a.audience), key: a.key });
    },
  },
  setLoopSound: {
    type: 'setLoopSound',
    label: 'action_setLoopSound',
    create: () => ({ type: 'setLoopSound', mode: 'toggle' }),
    fields: [modeField],
    execute: (a, ctx) => {
      if (ctx.object.kind === 'group') return;
      const loop = ctx.object.loop;
      if (loop) ctx.object.loop = { ...loop, on: toggle(loop.on, a.mode) };
    },
  },
  giveAchievement: {
    type: 'giveAchievement',
    label: 'action_giveAchievement',
    create: () => ({ type: 'giveAchievement', achievement: '' }),
    fields: [{ key: 'achievement', label: 'field_achievement', kind: 'achievement' }],
    execute: (a, ctx) => {
      if (!ctx.player.id || !a.achievement || hasAchievement(ctx, a.achievement)) return;
      ctx.achievements.push({ playerId: ctx.player.id, id: a.achievement, objectId: ctx.object.id });
    },
  },
  giveItem: {
    type: 'giveItem',
    label: 'action_giveItem',
    create: () => ({ type: 'giveItem', name: 'чашка', image: null, droppable: false, slot: 'hand', pixelArt: false }),
    fields: [
      { key: 'name', label: 'field_itemName', kind: 'text', maxLength: LIMITS.maxItemName },
      {
        key: 'slot',
        label: 'field_itemSlot',
        kind: 'select',
        options: [
          { value: 'hand', label: 'itemSlot_hand' },
          { value: 'head', label: 'itemSlot_head' },
        ],
      },
      { key: 'image', label: 'field_asset', kind: 'asset', accept: 'image', pixelKey: 'pixelArt' },
      { key: 'pixelArt', label: 'pixelArt', kind: 'boolean' },
      { key: 'droppable', label: 'field_droppable', kind: 'boolean' },
      { key: 'stack', label: 'field_itemStack', kind: 'boolean', whenValue: { slot: 'head' } },
    ],
    execute: (a, ctx) => {
      if (!ctx.player.id) return;
      const item: HeldItem = {
        name: a.name.trim(),
        image: a.image,
        droppable: a.droppable,
        ...(a.slot === 'head' ? { onHead: true } : {}),
        ...(a.pixelArt ? { pixelArt: true } : {}),
      };
      // Stacking on the head: on top of what is already worn there; a full stack takes nothing more.
      const held = heldBy(ctx);
      const below = a.slot === 'head' && a.stack && held?.onHead ? itemStack(held) : [];
      if (below.length >= LIMITS.maxItemStack) return;
      ctx.items.set(ctx.player.id, fromStack([...below, item]));
    },
  },
  takeItem: {
    type: 'takeItem',
    label: 'action_takeItem',
    create: () => ({ type: 'takeItem', item: '' }),
    fields: [{ key: 'item', label: 'field_itemName', kind: 'text', maxLength: LIMITS.maxItemName }],
    execute: (a, ctx) => {
      // A name takes the topmost thing of that name out of a stack; no name takes everything.
      const stack = itemStack(heldBy(ctx));
      const name = a.item.trim();
      const i = name ? stack.findLastIndex((s) => s.name === name) : stack.length ? 0 : -1;
      if (i >= 0) ctx.items.set(ctx.player.id, name ? fromStack(stack.filter((_, j) => j !== i)) : null);
    },
  },
  spawnCopy: {
    type: 'spawnCopy',
    label: 'action_spawnCopy',
    create: () => ({ type: 'spawnCopy', template: '', relative: true, x: 1, y: 0, z: 0, minutes: 10 }),
    fields: [
      { key: 'template', label: 'field_template', kind: 'objectRef' },
      { key: 'relative', label: 'field_relativeToObject', kind: 'boolean' },
      { key: 'x', label: 'field_x', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'y', label: 'field_y', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'z', label: 'field_z', kind: 'number', min: -50, max: 50, step: 0.1 },
      { key: 'minutes', label: 'field_minutes', kind: 'number', min: 0.1, max: 1440, step: 0.5 },
    ],
    execute: (a, ctx) => {
      if (!a.template) return;
      const base = a.relative ? objectWorldPoint(ctx.object, ctx.room, ctx.clock) : { x: 0, y: 0, z: 0 };
      ctx.spawns.push({ template: a.template, at: { x: base.x + a.x, y: (a.relative ? 0 : base.y) + a.y, z: base.z + a.z }, minutes: a.minutes });
    },
  },
  deleteCopy: {
    type: 'deleteCopy',
    label: 'action_deleteCopy',
    create: () => ({ type: 'deleteCopy' }),
    fields: [],
    execute: (_a, ctx) => {
      if (ctx.object.kind !== 'group' && ctx.object.temp) ctx.deletes.add(ctx.object.id);
    },
  },
  sendSignal: {
    type: 'sendSignal',
    label: 'action_sendSignal',
    create: () => ({ type: 'sendSignal', name: '', target: { kind: 'all' } }),
    fields: [{ key: 'name', label: 'field_signal', kind: 'signal' }],
    // The engine queues the signal for the target objects' rules.
    execute: () => {},
  },
};

export const ACTION_TYPES = Object.keys(ACTIONS) as ActionType[];

/** The headings of the action list, in the order shown. */
export const ACTION_SECTIONS = ['object', 'life', 'matia', 'vars', 'signals', 'ambience', 'screen', 'travel'] as const;
export type ActionSection = (typeof ACTION_SECTIONS)[number];

/** Where each action is listed, in the order shown within its heading. */
export const ACTION_SECTION: Record<ActionType, ActionSection> = {
  setVisibility: 'object',
  setEnabled: 'object',
  setCollision: 'object',
  setGlow: 'object',
  playAnimation: 'object',
  setSprite: 'object',
  moveObject: 'object',
  showText: 'object',
  playSound: 'object',
  moveMatia: 'matia',
  setSpawn: 'matia',
  setVar: 'vars',
  showMenu: 'matia',
  askPlayer: 'matia',
  sendSignal: 'signals',
  wait: 'signals',
  turnObject: 'object',
  resizeObject: 'object',
  fadeObject: 'object',
  walkRoute: 'life',
  walkTo: 'life',
  stopWalking: 'life',
  npcEmote: 'life',
  startDialogue: 'life',
  setNpcState: 'life',
  sitOn: 'matia',
  matiaEmote: 'matia',
  freezePlayer: 'matia',
  lookAt: 'matia',
  repeat: 'signals',
  oneOf: 'signals',
  cancelWaits: 'signals',
  spawnCopy: 'object',
  deleteCopy: 'object',
  giveItem: 'matia',
  takeItem: 'matia',
  giveAchievement: 'matia',
  showHud: 'screen',
  hideHud: 'screen',
  setLoopSound: 'object',
  setFog: 'ambience',
  setLight: 'ambience',
  setParticles: 'ambience',
  resetAmbience: 'ambience',
  setCamera: 'ambience',
  showImage: 'screen',
  flash: 'screen',
  lightning: 'screen',
  shake: 'screen',
  goToSubspace: 'travel',
  openGuestbook: 'travel',
};

/**
 * Whom an action works on: `object` actions take a target object ("Кому": this one, another, a
 * group, a tag), `matia` actions a set of Матии; the rest speak to the room or to an audience.
 */
export const ACTION_ADDRESSING: Record<ActionType, 'object' | 'matia' | 'none'> = {
  showText: 'object',
  playAnimation: 'object',
  setSprite: 'object',
  setVisibility: 'object',
  setCollision: 'object',
  setEnabled: 'object',
  moveObject: 'object',
  playSound: 'object',
  setVar: 'object',
  setGlow: 'object',
  sendSignal: 'object',
  turnObject: 'object',
  resizeObject: 'object',
  fadeObject: 'object',
  walkRoute: 'object',
  walkTo: 'object',
  stopWalking: 'object',
  npcEmote: 'object',
  startDialogue: 'object',
  setNpcState: 'object',
  sitOn: 'matia',
  matiaEmote: 'matia',
  freezePlayer: 'matia',
  lookAt: 'matia',
  cancelWaits: 'object',
  setLoopSound: 'object',
  deleteCopy: 'object',
  giveItem: 'matia',
  takeItem: 'matia',
  giveAchievement: 'matia',
  spawnCopy: 'none',
  repeat: 'none',
  oneOf: 'none',
  showHud: 'none',
  hideHud: 'none',
  moveMatia: 'matia',
  setSpawn: 'none',
  showImage: 'matia',
  openGuestbook: 'matia',
  goToSubspace: 'matia',
  resetAmbience: 'matia',
  showMenu: 'matia',
  askPlayer: 'matia',
  wait: 'none',
  setFog: 'none',
  setLight: 'none',
  setParticles: 'none',
  setCamera: 'none',
  flash: 'none',
  lightning: 'none',
  shake: 'none',
};

/**
 * A step with the sums of its number fields worked out. A number field may hold `{…}` (stored as the
 * text: `{Random(1, 5)}`, `{player.pos.x} + 1`); the engine fills the braces in first (fillDeep),
 * then this turns what is left into a number, kept within the field's own range (a whole number
 * where the field counts in ones). Words that are no sum make it the least the field may hold.
 */
export function resolveNumbers<A extends InteractionAction>(a: A): A {
  const fields = (ACTIONS[a.type] as { fields: readonly FieldSpec<Record<string, unknown>>[] }).fields;
  let out: Record<string, unknown> | null = null;
  for (const f of fields) {
    if (f.kind !== 'number') continue;
    const v = (a as unknown as Record<string, unknown>)[f.key];
    if (typeof v !== 'string') continue;
    let n = evalNumber(v) ?? 0;
    if (f.step === 1 && Number.isInteger(f.min)) n = Math.round(n);
    out ??= { ...a };
    out[f.key] = Math.min(f.max, Math.max(f.min, n));
  }
  return (out ?? a) as A;
}

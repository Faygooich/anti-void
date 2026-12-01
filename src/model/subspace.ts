import { ROOM_DEFAULTS } from '../config/render';
import type { SpriteSheet } from '../types/assets';
import type { InteractionAction, InteractionRule } from '../types/interaction';
import type { CharacterData } from '../types/character';
import type { NpcObject, ObjectShadow, RemovableSurface, RoomSurfaces, SkyLook, SpatialObject, SubspaceData, SubspaceMusic, SubspaceObject, SurfaceId, SurfaceLook, WallObject } from '../types/subspace';
import { newId } from '../utils/random';
import { standingBrain } from './npc';
import { ambienceAssetIds, createAmbience, createGlow } from './ambience';
import { nowIso } from '../utils/timing';
import { characterAssetIds } from './character';
import { lookAssetIds, newSign, windowLookAssetIds } from './look';
import { fontRefAsset } from './profile';
import { normalizeHandle } from './handle';

export function createEmptySubspace(name: string): SubspaceData {
  const now = nowIso();
  return {
    id: newId('s_'),
    name,
    createdAt: now,
    modifiedAt: now,
    room: { ...ROOM_DEFAULTS },
    objects: [],
    variables: {},
    spawn: { x: 0, y: 0 },
    music: createMusic(),
    surfaces: createSurfaces(),
    ambience: createAmbience(),
  };
}

export function createSurfaceLook(): SurfaceLook {
  return { color: null, texture: null, repeat: 4, pixelArt: false };
}

export function createSky(): SkyLook {
  return { kind: 'color', color: null, panorama: null, cube: { east: null, west: null, top: null, bottom: null, south: null, north: null } };
}

export function createSurfaces(): RoomSurfaces {
  return { floor: createSurfaceLook(), ceiling: createSurfaceLook(), walls: createSurfaceLook(), wallOverrides: {}, removed: [], sky: createSky() };
}

export function isRemoved(surfaces: RoomSurfaces, id: SurfaceId): boolean {
  return id !== 'floor' && surfaces.removed.includes(id as RemovableSurface);
}

/** What a surface actually shows: a wall uses its own look if it has one, else the shared one. */
export function surfaceLook(surfaces: RoomSurfaces, id: SurfaceId): SurfaceLook {
  if (id === 'floor' || id === 'ceiling') return surfaces[id];
  return surfaces.wallOverrides[id] ?? surfaces.walls;
}

export function surfaceAssetIds(surfaces: RoomSurfaces): string[] {
  const looks = [surfaces.floor, surfaces.ceiling, surfaces.walls, ...Object.values(surfaces.wallOverrides)];
  const sky = [surfaces.sky.panorama, ...Object.values(surfaces.sky.cube)];
  return [...new Set([...looks.map((l) => l?.texture), ...sky].filter((id): id is string => !!id))];
}

export function createMusic(): SubspaceMusic {
  return { playing: false, mode: 'list', volume: 0.6, tracks: [], playback: { trackId: null, startedAt: 0, pausedAt: null } };
}

function emptySheet(w: number, h: number): SpriteSheet {
  return { assetId: null, frameWidth: w, frameHeight: h, frameCount: 1, fps: 6, pixelArt: false };
}

export function createWallObject(name: string, wallId: SurfaceId, x: number, y: number): WallObject {
  return {
    id: newId('o_'),
    kind: 'wall',
    name,
    sprite: emptySheet(360, 480),
    size: { w: 1.2, h: 1.6 },
    scale: 1,
    flipX: false,
    rotation: 0,
    visible: true,
    enabled: true,
    animation: { playing: false, loop: true },
    rules: [],
    localVars: {},
    hitbox: { mode: 'auto', rects: [] },
    wallId,
    local: { x, y },
    depthOffset: 0.02,
    pivot: { x: 0.5, y: 0 },
  };
}

/** The contact shadow of an object that has no settings of its own (every older one). */
export const DEFAULT_SHADOW: ObjectShadow = { on: true, opacity: 0.16, width: 1, depth: 1, x: 0, z: 0 };

export function createSpatialObject(name: string, x: number, z: number): SpatialObject {
  return {
    id: newId('o_'),
    kind: 'spatial',
    name,
    sprite: emptySheet(400, 400),
    size: { w: 1, h: 1 },
    scale: 1,
    flipX: false,
    rotation: 0,
    visible: true,
    enabled: true,
    animation: { playing: false, loop: true },
    rules: [],
    localVars: {},
    hitbox: { mode: 'auto', rects: [] },
    position: { x, y: 0, z },
    anchor: { x: 0.5, y: 0 },
    billboard: 'yaw',
    tilt: { x: 0, z: 0 },
    collision: { enabled: true, width: 0.8, depth: 0.5 },
  };
}

/**
 * An NPC: one of the owner's Матии (a copy) standing in the room, its name over its head. Its
 * picture is never shown: the whole frame is the box that takes clicks (sized by the view).
 */
export function createNpcObject(character: CharacterData, x: number, z: number, standName?: string): NpcObject {
  const base = createSpatialObject(character.name, x, z);
  return {
    ...base,
    kind: 'npc',
    hitbox: { mode: 'sprite', rects: [] },
    collision: { enabled: false, width: 0.5, depth: 0.5 },
    npc: { character: structuredClone(character), showName: true, idle: true, brain: standingBrain(standName) },
  };
}

/** How many NPCs the room holds (see LIMITS.maxNpcs). */
export function npcCount(objects: readonly SubspaceObject[]): number {
  return objects.filter((o) => o.kind === 'npc').length;
}

/**
 * A window: a wall object that cuts a hole in its wall. Without a picture it is only the hole;
 * a picture on it becomes the frame.
 */
export function createWindowObject(name: string, wallId: SurfaceId, x: number, y: number): WallObject {
  const o = createWallObject(name, wallId, x, y);
  o.sprite = emptySheet(400, 400);
  o.size = { w: 1.4, h: 1.4 };
  o.depthOffset = 0;
  o.hitbox = { mode: 'sprite', rects: [] };
  o.cutout = { mask: null, invert: false };
  return o;
}

/**
 * The guestbook, as a thing standing in the room: walk up, press E, and it opens. It's an
 * ordinary object with one rule, so the owner can give it any picture or move it anywhere.
 */
export function createGuestbookObject(name: string, x: number, z: number): SpatialObject {
  const o = createSpatialObject(name, x, z);
  o.size = { w: 0.7, h: 0.9 };
  o.collision = { enabled: true, width: 0.6, depth: 0.4 };
  o.rules = [{ id: newId('r_'), enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'always' }], actions: [{ type: 'openGuestbook' }], cooldown: 0.5 }];
  return o;
}

/**
 * A Blinkie: a little 88×31 button, like the ones old personal sites traded. Use it and it carries
 * you to the subspace written in it — a door, a staircase, a link to a friend's place.
 */
export function createBlinkieObject(name: string, x: number, z: number): SpatialObject {
  const o = createSpatialObject(name, x, z);
  o.sprite = { ...emptySheet(88, 31), pixelArt: true };
  o.size = { w: 1.4, h: 1.4 * (31 / 88) };
  o.position = { x, y: 0.6, z };
  o.collision = { enabled: false, width: 0.8, depth: 0.3 };
  o.rules = [{ id: newId('r_'), enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'always' }], actions: [{ type: 'goToSubspace', handle: '', customArrival: false, x: 0, z: 0 }], cooldown: 1 }];
  return o;
}

/** A standing lamp: glows in a darkened room; a click switches it on and off for everyone. */
export function createLampObject(name: string, x: number, z: number, sprite: { assetId: string | null; width: number; height: number }): SpatialObject {
  const o = createSpatialObject(name, x, z);
  o.sprite = { ...emptySheet(sprite.width, sprite.height), assetId: sprite.assetId, pixelArt: true };
  o.size = { w: 1.6 * (sprite.width / sprite.height), h: 1.6 };
  o.collision = { enabled: true, width: 0.35, depth: 0.35 };
  o.glow = createGlow();
  o.rules = [{ id: newId('r_'), enabled: true, trigger: { type: 'click' }, conditions: [{ type: 'always' }], actions: [{ type: 'setGlow', mode: 'toggle', color: null, audience: 'all' }], cooldown: 0.3 }];
  return o;
}

/** What a new leaderboard ranks by in a room that has no player variable yet. */
export const NEW_BOARD_VAR = 'score';

/** A leaderboard: a white plate that shows the top players by one of their variables. */
export function createBoardObject(name: string, x: number, z: number, varName: string): SpatialObject {
  const o = createSpatialObject(name, x, z);
  o.size = { w: 2, h: 1.6 };
  o.collision = { enabled: true, width: 1.2, depth: 0.3 };
  o.sign = newSign('', 'left');
  o.board = { name: varName || NEW_BOARD_VAR, title: name, top: 5, order: 'desc' };
  return o;
}

/** The "go to a subspace" action that makes an object a Blinkie, if it has one. */
export function blinkieAction(obj: Readonly<SubspaceObject>): Extract<InteractionAction, { type: 'goToSubspace' }> | null {
  for (const r of obj.rules) for (const a of r.actions) if (a.type === 'goToSubspace') return a;
  return null;
}

/**
 * The @ids of the subspaces this one leads to: every "go to a subspace" step anywhere in its
 * objects (rules and their "else", an NPC's answers and steps), without the menu exits, the
 * unset ones and the room itself.
 */
export function subspaceExitHandles(subspace: Readonly<SubspaceData>, self: string | null = null): string[] {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === 'object') {
      const a = v as { type?: unknown; handle?: unknown; toMenu?: unknown };
      if (a.type === 'goToSubspace' && !a.toMenu && typeof a.handle === 'string') {
        const h = normalizeHandle(a.handle);
        if (h) out.add(h);
      }
      for (const x of Object.values(v)) walk(x);
    }
  };
  for (const o of subspace.objects) walk(o);
  if (self) out.delete(self);
  return [...out];
}

export function hasGuestbookObject(subspace: Readonly<SubspaceData>): boolean {
  return subspace.objects.some((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
}

export function createRule(): InteractionRule {
  return {
    id: newId('r_'),
    enabled: true,
    trigger: { type: 'interact' },
    conditions: [{ type: 'always' }],
    actions: [],
    cooldown: 0.5,
  };
}

export function duplicateObject<T extends SubspaceObject>(obj: T): T {
  const copy = structuredClone(obj);
  copy.id = newId(copy.kind === 'group' ? 'g_' : 'o_');
  copy.rules = copy.rules.map((r) => ({ ...r, id: newId('r_') }));
  if (copy.kind === 'group') return copy;
  // A duplicate is an object of its own; "Поставить ещё" makes a linked copy.
  delete copy.link;
  if (copy.kind === 'wall') copy.local = { x: copy.local.x + 0.4, y: copy.local.y };
  else copy.position = { ...copy.position, x: copy.position.x + 0.6 };
  return copy;
}

export function objectAssetIds(obj: SubspaceObject): string[] {
  const ids = new Set<string>();
  if (obj.kind !== 'group') {
    if (obj.sprite.assetId) ids.add(obj.sprite.assetId);
    if (obj.kind === 'wall' && obj.cutout?.mask) ids.add(obj.cutout.mask);
    // An NPC wears a Матия: its pictures go with the world.
    if (obj.kind === 'npc') for (const id of characterAssetIds(obj.npc.character)) ids.add(id);
    if (obj.kind === 'npc') for (const d of obj.npc.brain.dialogues) for (const l of d.lines) if (l.image) ids.add(l.image);
    if (obj.loop?.assetId) ids.add(obj.loop.assetId);
    if (obj.sign) for (const id of lookAssetIds(obj.sign.look)) ids.add(id);
  }
  for (const rule of obj.rules) {
    for (const a of [...rule.actions, ...(rule.else ?? [])]) {
      if ((a.type === 'setSprite' || a.type === 'playSound' || a.type === 'showImage') && a.assetId) ids.add(a.assetId);
      if (a.type === 'showImage' && a.captionFont) {
        const font = fontRefAsset(a.captionFont);
        if (font) ids.add(font);
      }
      if (a.type === 'setParticles' && a.texture) ids.add(a.texture);
      if (a.type === 'giveItem' && a.image) ids.add(a.image);
      if (a.type === 'showMenu') for (const b of a.buttons) if (b.image) ids.add(b.image);
      if ((a.type === 'showMenu' || a.type === 'askPlayer') && a.look) for (const id of windowLookAssetIds(a.look)) ids.add(id);
      if ((a.type === 'showMenu' || a.type === 'askPlayer') && a.image) ids.add(a.image);
    }
  }
  return [...ids];
}

export function musicAssetIds(music: SubspaceMusic): string[] {
  return music.tracks.flatMap((t) => (t.source.kind === 'asset' ? [t.source.assetId] : []));
}

export function subspaceAssetIds(subspace: SubspaceData): string[] {
  const ids = new Set<string>();
  for (const o of subspace.objects) for (const a of objectAssetIds(o)) ids.add(a);
  for (const a of musicAssetIds(subspace.music)) ids.add(a);
  for (const a of surfaceAssetIds(subspace.surfaces)) ids.add(a);
  for (const a of ambienceAssetIds(subspace.ambience)) ids.add(a);
  for (const a of subspace.achievements ?? []) {
    if (a.image) ids.add(a.image);
    if (a.look) for (const id of windowLookAssetIds(a.look)) ids.add(id);
  }
  if (subspace.windowLook) for (const a of windowLookAssetIds(subspace.windowLook)) ids.add(a);
  return [...ids];
}

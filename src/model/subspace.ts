import { ROOM_DEFAULTS } from '../config/render';
import type { SpriteSheet } from '../types/assets';
import type { InteractionRule } from '../types/interaction';
import type { SpatialObject, SubspaceData, SubspaceObject, WallId, WallObject } from '../types/subspace';
import { newId } from '../utils/random';
import { nowIso } from '../utils/timing';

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
  };
}

function emptySheet(w: number, h: number): SpriteSheet {
  return { assetId: null, frameWidth: w, frameHeight: h, frameCount: 1, fps: 6, pixelArt: false };
}

export function createWallObject(name: string, wallId: WallId, x: number, y: number): WallObject {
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
    wallId,
    local: { x, y },
    depthOffset: 0.02,
  };
}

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
    position: { x, y: 0, z },
    anchor: { x: 0.5, y: 0 },
    billboard: 'yaw',
    collision: { enabled: true, width: 0.8, depth: 0.5 },
  };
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

export function duplicateObject(obj: SubspaceObject): SubspaceObject {
  const copy = structuredClone(obj);
  copy.id = newId('o_');
  copy.rules = copy.rules.map((r) => ({ ...r, id: newId('r_') }));
  if (copy.kind === 'wall') copy.local = { x: copy.local.x + 0.4, y: copy.local.y };
  else copy.position = { ...copy.position, x: copy.position.x + 0.6 };
  return copy;
}

export function objectAssetIds(obj: SubspaceObject): string[] {
  const ids = new Set<string>();
  if (obj.sprite.assetId) ids.add(obj.sprite.assetId);
  for (const rule of obj.rules) {
    for (const a of rule.actions) {
      if ((a.type === 'setSprite' || a.type === 'playSound' || a.type === 'showImage') && a.assetId) ids.add(a.assetId);
    }
  }
  return [...ids];
}

export function subspaceAssetIds(subspace: SubspaceData): string[] {
  const ids = new Set<string>();
  for (const o of subspace.objects) for (const a of objectAssetIds(o)) ids.add(a);
  return [...ids];
}

import { KOLPAK_ART } from '../content/season/kolpak.gen';
import { DEFAULT_PART_SIZES, DEFAULT_PIXELS_PER_UNIT, PROPORTION_LIMITS } from '../config/character';
import type { BodyPartData, BodyPartId, CharacterData, CharacterProportions, ExtraPartData } from '../types/character';
import { BODY_PART_IDS } from '../types/character';
import { newId } from '../utils/random';
import { clamp, nowIso } from '../utils/timing';
import { SKELETON } from './skeleton';

export function defaultProportions(): CharacterProportions {
  const p = {} as CharacterProportions;
  for (const key of Object.keys(PROPORTION_LIMITS) as (keyof CharacterProportions)[]) p[key] = PROPORTION_LIMITS[key].default;
  return p;
}

export function clampProportions(p: CharacterProportions): CharacterProportions {
  const out = { ...p };
  for (const key of Object.keys(PROPORTION_LIMITS) as (keyof CharacterProportions)[]) {
    const lim = PROPORTION_LIMITS[key];
    out[key] = clamp(Number.isFinite(p[key]) ? p[key] : lim.default, lim.min, lim.max);
  }
  return out;
}

export function defaultPart(id: BodyPartId): BodyPartData {
  const bone = SKELETON[id];
  const size = DEFAULT_PART_SIZES[id];
  return {
    id,
    // The tail and the headwear are extras, off until the player adds them; the колпак comes from a gift.
    enabled: id !== 'tail' && id !== 'hat' && id !== 'kolpak',
    sprite: { assetId: null, frameWidth: size.w, frameHeight: size.h, frameCount: 1, fps: 8, pixelArt: false },
    anchor: { ...bone.anchor },
    offset: { x: 0, y: 0 },
    scale: 1,
    flipX: false,
    // One image per limb pair is enough: the right side mirrors the left by default.
    mirrorOf: id === 'rightArm' ? 'leftArm' : id === 'rightLeg' ? 'leftLeg' : null,
    layer: bone.layer,
    frames: { idle: [], walk: [], run: [], jump: [] },
  };
}

export function createDefaultCharacter(name: string): CharacterData {
  const now = nowIso();
  const parts = {} as Record<BodyPartId, BodyPartData>;
  for (const id of BODY_PART_IDS) parts[id] = defaultPart(id);
  return {
    id: newId('m_'),
    name,
    createdAt: now,
    modifiedAt: now,
    pixelsPerUnit: DEFAULT_PIXELS_PER_UNIT,
    parts,
    proportions: defaultProportions(),
    profileId: 'calm',
    customProfile: null,
    artFacing: 'right',
  };
}

/** The part whose image and size are actually drawn for `id` (follows the mirror link). */
export function spriteSourcePart(character: CharacterData, id: BodyPartId): BodyPartData {
  const part = character.parts[id];
  if (part.mirrorOf && part.mirrorOf !== id) return character.parts[part.mirrorOf];
  return part;
}

/** A new own part («Своя часть»): a white blank moving with the torso, in front of it. */
export function defaultExtra(c: CharacterData, name: string): ExtraPartData {
  return {
    id: newId('x_'),
    name,
    enabled: true,
    sprite: { assetId: null, frameWidth: 160, frameHeight: 120, frameCount: 1, fps: 8, pixelArt: false },
    follows: 'torso',
    swing: 1,
    offset: { x: 0, y: 0 },
    scale: 1,
    flipX: false,
    layer: Math.min(20, c.parts.torso.layer + 1),
  };
}

/** Every asset a character needs. */
export function characterAssetIds(character: CharacterData): string[] {
  const ids = new Set<string>();
  for (const id of BODY_PART_IDS) {
    const a = character.parts[id]?.sprite.assetId;
    // The колпак's picture comes with the game (game/rendering/kolpakArt), never through a room.
    if (a && a !== KOLPAK_ART.assetId) ids.add(a);
  }
  for (const x of character.extras ?? []) if (x.sprite.assetId) ids.add(x.sprite.assetId);
  for (const a of Object.values(character.particles ?? {})) if (a) ids.add(a);
  return [...ids];
}

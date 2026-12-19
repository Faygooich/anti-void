import type { BodyPartData, BodyPartId, CharacterData, ExtraPartData } from '../../types/character';

/** An own part («Своя часть») in the editor: its id, never one of the body's. */
export type ExtraKey = `x_${string}`;
/** What the editor's card can show: a body part or an own part. */
export type PartKey = BodyPartId | ExtraKey;

export const isExtraKey = (k: string): k is ExtraKey => k.startsWith('x_');

export function extraOf(c: CharacterData, key: string): ExtraPartData | undefined {
  return c.extras?.find((x) => x.id === key);
}

const NO_FRAMES = { idle: [], walk: [], run: [], jump: [] };

/** An own part seen as a body part, so the picture card (PartPanel) can show it as it shows the others. */
export function asPart(x: ExtraPartData): BodyPartData {
  return {
    id: 'torso',
    enabled: x.enabled,
    sprite: x.sprite,
    anchor: x.pivot ?? { x: 0.5, y: 0.5 },
    pivot: x.pivot,
    tilt: x.tilt,
    offset: x.offset,
    scale: x.scale,
    flipX: x.flipX,
    mirrorOf: null,
    layer: x.layer,
    still: x.still,
    frames: NO_FRAMES,
  };
}

/** The part `key` as the card shows it (an own part dressed as a body part), or undefined when it is gone. */
export function partOf(c: CharacterData, key: PartKey): BodyPartData | undefined {
  if (!isExtraKey(key)) return c.parts[key];
  const x = extraOf(c, key);
  return x && asPart(x);
}

/** Writes a body-part-shaped change into part `key`: for an own part, into the fields it has. */
export function writePart(c: CharacterData, key: PartKey, patch: Partial<BodyPartData>): CharacterData {
  if (!isExtraKey(key)) return { ...c, parts: { ...c.parts, [key]: { ...c.parts[key], ...patch } } };
  return {
    ...c,
    extras: c.extras?.map((x) => {
      if (x.id !== key) return x;
      const out: ExtraPartData = { ...x };
      if (patch.sprite) out.sprite = patch.sprite;
      // An own part's anchor is its pivot (it hangs where it turns); a crop moves both alike.
      if ('pivot' in patch || 'anchor' in patch) out.pivot = patch.pivot ?? patch.anchor;
      if ('tilt' in patch) out.tilt = patch.tilt;
      if (patch.offset) out.offset = patch.offset;
      if (patch.scale !== undefined) out.scale = patch.scale;
      if (patch.flipX !== undefined) out.flipX = patch.flipX;
      if (patch.enabled !== undefined) out.enabled = patch.enabled;
      if (patch.layer !== undefined) out.layer = patch.layer;
      if ('still' in patch) out.still = patch.still;
      return out;
    }),
  };
}

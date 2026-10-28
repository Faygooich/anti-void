import { PART_OFFSET_LIMIT_RATIO, PART_OFFSET_MIN_LIMIT_PX } from '../../config/character';
import { BONE_ORDER, SKELETON } from '../../model/skeleton';
import type { BodyPartId, CharacterData, Vec2, Vec3 } from '../../types/character';

/** Rest pose of one part, in character units (before the global height scale). */
export interface PartLayout {
  id: BodyPartId;
  visible: boolean;
  /** Where the image comes from (itself, or the paired part when mirrored). */
  source: BodyPartId;
  width: number;
  height: number;
  anchor: Vec2;
  /** Joint position relative to the parent's joint. */
  joint: Vec2;
  /** Joint depth towards the viewer relative to the parent's (only an unlocked Матия has one). */
  depth: number;
  /** Turn at rest, radians (three.js sense: counter-clockwise). */
  tilt: number;
  /** Horizontal UV flip (own flip XOR mirror). */
  flipX: boolean;
  layer: number;
}

export interface CharacterLayout {
  parts: Record<BodyPartId, PartLayout>;
  /** Torso joint height above the feet. */
  hipY: number;
  /** Top of the head above the feet, in character units. */
  totalHeight: number;
  /** Metres per character unit (the height slider). */
  scale?: number;
}

/** How far (source px, each axis) a part's joint may be offset: a share of its scaled frame. */
export function partOffsetLimit(c: CharacterData, id: BodyPartId): Vec2 {
  const part = c.parts[id];
  const src = part.mirrorOf !== null && part.mirrorOf !== id ? c.parts[part.mirrorOf] : part;
  const limit = (frame: number) => Math.max(PART_OFFSET_MIN_LIMIT_PX, Math.round(frame * src.scale * PART_OFFSET_LIMIT_RATIO));
  return { x: limit(src.sprite.frameWidth), y: limit(src.sprite.frameHeight) };
}

/** The part's offset clamped to {@link partOffsetLimit} — what the renderer actually uses. An unlocked Матия keeps it as is. */
export function clampedPartOffset(c: CharacterData, id: BodyPartId): Vec3 {
  const { x, y, z } = c.parts[id].offset;
  if (c.unlocked) return { x, y, z: z ?? 0 };
  const lim = partOffsetLimit(c, id);
  return { x: Math.max(-lim.x, Math.min(lim.x, x)), y: Math.max(-lim.y, Math.min(lim.y, y)), z: 0 };
}

/**
 * Turns pixel-authored part definitions + proportion sliders into sizes and joint positions.
 * Pure math — shared by the in-game renderer and the editor preview.
 */
export function computeLayout(c: CharacterData): CharacterLayout {
  const ppu = c.pixelsPerUnit;
  const p = c.proportions;
  const parts = {} as Record<BodyPartId, PartLayout>;
  const shift = {} as Record<BodyPartId, Vec2>;

  for (const id of BONE_ORDER) {
    const part = c.parts[id];
    const bone = SKELETON[id];
    const mirrored = part.mirrorOf !== null && part.mirrorOf !== id;
    const src = mirrored ? c.parts[part.mirrorOf!] : part;
    const size = p[bone.sizeProp];
    const length = bone.lengthProp ? p[bone.lengthProp] : 1;
    const scale = src.scale;
    const placed = mirrored ? { x: 1 - src.anchor.x, y: src.anchor.y } : part.anchor;
    const pivotOf = mirrored ? src.pivot && { x: 1 - src.pivot.x, y: src.pivot.y } : part.pivot;
    // The part hangs on its pivot; the joint moves there too, so the picture stays where the anchor put it.
    const anchor = pivotOf ?? placed;
    const width = (src.sprite.frameWidth / ppu) * scale * size;
    const height = (src.sprite.frameHeight / ppu) * scale * size * length;
    shift[id] = { x: (anchor.x - placed.x) * width, y: (anchor.y - placed.y) * height };
    parts[id] = {
      id,
      visible: part.enabled,
      source: src.id,
      width,
      height,
      anchor,
      joint: { x: 0, y: 0 },
      depth: 0,
      tilt: (-(part.tilt ?? 0) * Math.PI) / 180,
      flipX: mirrored ? !src.flipX : part.flipX,
      layer: part.layer,
    };
  }

  for (const id of BONE_ORDER) {
    const bone = SKELETON[id];
    const part = parts[id];
    const offset = clampedPartOffset(c, id);
    const off = { x: offset.x / ppu + shift[id].x, y: offset.y / ppu + shift[id].y };
    part.depth = offset.z / ppu;
    if (bone.parent === 'root') {
      part.joint = off;
      continue;
    }
    const parent = parts[bone.parent];
    part.joint = {
      x: (bone.attach.x - parent.anchor.x) * parent.width + off.x,
      y: (bone.attach.y - parent.anchor.y) * parent.height + off.y,
    };
  }

  // Stand on the floor: lift the torso until the lowest visible foot touches y = 0.
  const torso = parts.torso;
  let lowest = -torso.anchor.y * torso.height;
  for (const leg of ['leftLeg', 'rightLeg'] as const) {
    const l = parts[leg];
    if (l.visible) lowest = Math.min(lowest, l.joint.y - l.anchor.y * l.height);
  }
  // Only the torso's own offset lifts the body; its pivot's shift is already in the distance to the feet.
  const hipY = -lowest + torso.joint.y - shift.torso.y;
  const head = parts.head;
  const hat = parts.hat;
  // Headwear worn over the head counts toward the height (name labels stay above it).
  const headTop = Math.max(
    head.visible ? head.joint.y + (1 - head.anchor.y) * head.height : -Infinity,
    hat.visible ? head.joint.y + hat.joint.y + (1 - hat.anchor.y) * hat.height : -Infinity,
  );
  const torsoTop = torso.visible ? (1 - torso.anchor.y) * torso.height : -Infinity;
  // With everything on top switched off the body (even an invisible one) still has a height for labels.
  const top = Math.max(torsoTop, headTop);
  return { parts, hipY, totalHeight: hipY + (Number.isFinite(top) ? top : (1 - torso.anchor.y) * torso.height), scale: p.height };
}

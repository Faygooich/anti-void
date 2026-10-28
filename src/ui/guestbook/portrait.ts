import { computeLayout } from '../../game/character/layout';
import { frameRect } from '../../game/rendering/sprite';
import { spriteSourcePart } from '../../model/character';
import type { AssetStore } from '../../storage/AssetStore';
import type { BodyPartData, CharacterData } from '../../types/character';

/** Square side of the stored portrait, in pixels. */
const SIDE = 128;

async function loadFrame(
  part: BodyPartData,
  assets: AssetStore,
): Promise<{ bitmap: ImageBitmap; src: { x: number; y: number; w: number; h: number }; pixelArt: boolean; flipX: boolean } | null> {
  const { assetId, frameCount, pixelArt, vertical } = part.sprite;
  if (!assetId) return null;
  await assets.ensure([assetId]);
  const blob = await assets.getBlob(assetId);
  if (!blob) return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  const frame = Math.min(Math.max(0, part.frames.idle[0] ?? 0), Math.max(0, frameCount - 1));
  const src = frameRect(vertical, frame, frameCount, bitmap.width, bitmap.height);
  return { bitmap, src, pixelArt, flipX: part.flipX };
}

/**
 * A small transparent PNG of a Матия's head — the portrait next to a guestbook entry, the same
 * face the "Мои Матии" list shows. Takes the head's first idle frame from its sprite sheet, plus
 * its headwear (if any) — in front of or behind the head by their draw layers — positioned the way
 * it sits on the head in-game.
 */
export async function renderPortrait(character: CharacterData, assets: AssetStore): Promise<Blob | null> {
  const head = spriteSourcePart(character, 'head');
  const headFrame = await loadFrame(head, assets);
  if (!headFrame) return null; // no head image: the entry shows the name's first letter
  const { bitmap: headBitmap, src: headSrc, pixelArt, flipX: headFlipX } = headFrame;
  const fw = headSrc.w;
  const fh = headSrc.h;
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = !pixelArt;
  const k = Math.min(SIDE / fw, SIDE / fh);
  const w = fw * k;
  const h = fh * k;
  ctx.translate(SIDE / 2, SIDE / 2);
  const drawHead = () => {
    // Flipped locally (not the whole canvas): a part's own flipX only mirrors its texture in
    // place, same as in-game — it must not drag headwear sideways along with it.
    if (headFlipX) {
      ctx.save();
      ctx.scale(-1, 1);
      ctx.drawImage(headBitmap, headSrc.x, headSrc.y, fw, fh, -w / 2, -h / 2, w, h);
      ctx.restore();
    } else {
      ctx.drawImage(headBitmap, headSrc.x, headSrc.y, fw, fh, -w / 2, -h / 2, w, h);
    }
    headBitmap.close();
  };

  const layout = computeLayout(character);
  const hat = spriteSourcePart(character, 'hat');
  const hatFrame = layout.parts.hat.visible ? await loadFrame(hat, assets) : null;
  // Draw layers as in-game: a headwear on a lower layer than the head goes behind it; on the
  // same layer it wins the tie (it comes after the head in bone order) and sits on top.
  const hatBehind = layout.parts.hat.layer < layout.parts.head.layer;
  const headShown = layout.parts.head.visible;
  if (!hatBehind && headShown) drawHead();
  if (hatFrame) {
    const { bitmap: hatBitmap, src: hatSrc, flipX: hatFlipX } = hatFrame;
    // Convert the skeleton's character-unit sizes into this canvas's pixel scale via the head,
    // which is drawn at a known pixel size (w × h) but headLayout.width × height character units.
    const headLayout = layout.parts.head;
    const hatLayout = layout.parts.hat;
    const unitsToPixels = w / headLayout.width;
    const headAnchorX = (headLayout.anchor.x - 0.5) * w;
    const headAnchorY = (0.5 - headLayout.anchor.y) * h;
    const hatJointX = headAnchorX + hatLayout.joint.x * unitsToPixels;
    const hatJointY = headAnchorY - hatLayout.joint.y * unitsToPixels;
    const hatW = hatLayout.width * unitsToPixels;
    const hatH = hatLayout.height * unitsToPixels;
    const hatX = hatJointX - hatLayout.anchor.x * hatW;
    const hatY = hatJointY - (1 - hatLayout.anchor.y) * hatH;
    if (hatFlipX) {
      ctx.save();
      ctx.translate(hatX + hatW / 2, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(hatBitmap, hatSrc.x, hatSrc.y, hatSrc.w, hatSrc.h, -hatW / 2, hatY, hatW, hatH);
      ctx.restore();
    } else {
      ctx.drawImage(hatBitmap, hatSrc.x, hatSrc.y, hatSrc.w, hatSrc.h, hatX, hatY, hatW, hatH);
    }
    hatBitmap.close();
  }
  if (hatBehind && headShown) drawHead();
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
}

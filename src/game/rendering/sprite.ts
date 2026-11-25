import * as THREE from 'three';
import { withAmbience } from '../ambience/lightingChunk';
import type { SpriteSheet } from '../../types/assets';

/** Pixel size of a whole sheet of `count` frames: side by side, or stacked when vertical. */
export function sheetSize(s: Pick<SpriteSheet, 'frameWidth' | 'frameHeight' | 'vertical'>, count: number): { w: number; h: number } {
  return s.vertical ? { w: s.frameWidth, h: s.frameHeight * count } : { w: s.frameWidth * count, h: s.frameHeight };
}

/** Where frame `index` sits in an image of `w × h` px split into `count` frames. */
export function frameRect(vertical: boolean | undefined, index: number, count: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const n = Math.max(1, count);
  const i = ((Math.floor(index) % n) + n) % n;
  return vertical ? { x: 0, y: (i * h) / n, w, h: h / n } : { x: (i * w) / n, y: 0, w: w / n, h };
}

/**
 * A unit quad whose UVs select one frame of a sprite sheet (a row or a column of frames). Mirroring flips the U
 * coordinates — the same texture serves both limbs, no second file or texture copy.
 */
export function createSpriteGeometry(anchorX = 0.5, anchorY = 0.5): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(1, 1);
  // Move the pivot to the anchor: the mesh origin is where the joint is.
  geo.translate(0.5 - anchorX, 0.5 - anchorY, 0);
  return geo;
}

export function setAnchor(geo: THREE.PlaneGeometry, anchorX: number, anchorY: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  // PlaneGeometry(1,1) vertex order: (-.5,.5) (.5,.5) (-.5,-.5) (.5,-.5)
  const xs = [-0.5, 0.5, -0.5, 0.5];
  const ys = [0.5, 0.5, -0.5, -0.5];
  for (let i = 0; i < 4; i++) pos.setXY(i, xs[i]! + 0.5 - anchorX, ys[i]! + 0.5 - anchorY);
  pos.needsUpdate = true;
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
}

export function setFrameUV(geo: THREE.PlaneGeometry, frame: number, frameCount: number, flipX: boolean, vertical = false): void {
  const n = Math.max(1, frameCount);
  const f = ((Math.floor(frame) % n) + n) % n;
  // v grows upwards: the first frame of a column is the top one.
  const r: UvRect = vertical ? { u0: 0, u1: 1, v0: 1 - (f + 1) / n, v1: 1 - f / n } : { u0: f / n, u1: (f + 1) / n, v0: 0, v1: 1 };
  setUvRect(geo, r, flipX);
}

/** Texture-space rectangle of one frame (v up, as in the UV attribute). */
export interface UvRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/**
 * Shows an arbitrary texture rectangle — used for animated GIF atlases. Works for a plain quad
 * and for a strip of rows (a curving limb): two vertices per row, top row first.
 */
export function setUvRect(geo: THREE.PlaneGeometry, r: UvRect, flipX: boolean): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const [a, b] = flipX ? [r.u1, r.u0] : [r.u0, r.u1];
  const rows = uv.count / 2;
  for (let iy = 0; iy < rows; iy++) {
    const v = r.v1 - ((r.v1 - r.v0) * iy) / (rows - 1);
    uv.setXY(iy * 2, a, v);
    uv.setXY(iy * 2 + 1, b, v);
  }
  uv.needsUpdate = true;
}

/** `snow`: the event's snow caps its tops (objects and NPC pictures; never a Матия). */
export function createSpriteMaterial(map: THREE.Texture, snow = false): THREE.MeshBasicMaterial {
  return withAmbience(
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      alphaTest: 0.02,
      side: THREE.DoubleSide,
      depthWrite: true,
    }),
    undefined,
    snow ? 'picture' : undefined,
  );
}

/** Share of a picture's visible pixels that may be see-through before it counts as translucent. */
const SOFT_SHARE = 0.01;
/** Pictures are checked at most this big on a side (once per image). */
const SOFT_SCAN_SIDE = 512;
const softImages = new WeakMap<object, boolean>();

/**
 * Whether a texture has see-through pixels worth their own pass (glass, haze, soft shadows), not
 * just a cut-out edge. Checked once per image; anything unreadable counts as translucent.
 */
export function hasSoftAlpha(texture: THREE.Texture): boolean {
  const img = texture.image as ((CanvasImageSource | ImageData) & { width: number; height: number }) | null;
  if (!img || !img.width || !img.height) return false;
  const known = softImages.get(img);
  if (known !== undefined) return known;
  let soft = true;
  try {
    const k = Math.min(1, SOFT_SCAN_SIDE / Math.max(img.width, img.height));
    let data: Uint8ClampedArray;
    // Smooth artwork is already its own pixels (see TextureCache): every step-th texel is enough.
    let step = 4;
    if (img instanceof ImageData) {
      data = img.data;
      step = 4 * Math.max(1, Math.floor(1 / (k * k)));
    } else {
      const w = Math.max(1, Math.round(img.width * k));
      const h = Math.max(1, Math.round(img.height * k));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const c = cv.getContext('2d', { willReadFrequently: true })!;
      c.imageSmoothingEnabled = false;
      c.drawImage(img, 0, 0, w, h);
      data = c.getImageData(0, 0, w, h).data;
    }
    let visible = 0;
    let partial = 0;
    for (let i = 3; i < data.length; i += step) {
      const a = data[i]!;
      if (a < 8) continue;
      visible++;
      if (a < 235) partial++;
    }
    soft = partial > visible * SOFT_SHARE;
  } catch {
    // Unreadable (cross-origin): the extra pass is harmless.
  }
  softImages.set(img, soft);
  return soft;
}

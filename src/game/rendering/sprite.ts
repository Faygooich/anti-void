import * as THREE from 'three';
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
 * Turns a quad's or strip's image half a turn (180°) along its length: the rows swap ends and the
 * sides swap too, so it is rotated, not mirrored.
 */
export function turnRows180(geo: THREE.PlaneGeometry): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const n = uv.count;
  // Vertex k and vertex n-1-k are opposite corners of the image (rows top-first, two per row).
  for (let k = 0, j = n - 1; k < j; k++, j--) {
    const x = uv.getX(k);
    const y = uv.getY(k);
    uv.setXY(k, uv.getX(j), uv.getY(j));
    uv.setXY(j, x, y);
  }
  uv.needsUpdate = true;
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

export function createSpriteMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    alphaTest: 0.02,
    side: THREE.DoubleSide,
    depthWrite: true,
  });
}

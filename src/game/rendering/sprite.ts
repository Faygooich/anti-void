import * as THREE from 'three';

/**
 * A unit quad whose UVs select one frame of a horizontal sprite sheet. Mirroring flips the U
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

export function setFrameUV(geo: THREE.PlaneGeometry, frame: number, frameCount: number, flipX: boolean): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const n = Math.max(1, frameCount);
  const f = ((Math.floor(frame) % n) + n) % n;
  let u0 = f / n;
  let u1 = (f + 1) / n;
  if (flipX) [u0, u1] = [u1, u0];
  uv.setXY(0, u0, 1);
  uv.setXY(1, u1, 1);
  uv.setXY(2, u0, 0);
  uv.setXY(3, u1, 0);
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

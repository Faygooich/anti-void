import { castRealShadow, setShadowBias } from '../ambience/realShadows';
import * as THREE from 'three';
import { DEFAULT_SHADOW } from '../../model/subspace';
import type { SpatialObject } from '../../types/subspace';
import type { TextureCache } from '../rendering/TextureCache';
import { LAYER_GAP, ObjectView, STACK_GAP } from './ObjectView';
import { pathAt } from '../../model/path';
import { billboardLean } from '../camera/billboardLean';

/** How far below its spot a new object starts before floating up. */
const RISE_DISTANCE = 0.25;

/** A flat sprite standing in the room, turning towards the camera (fully, yaw-only or not at all). */
/** Bias of a fixed picture (m), as any surface. */
const SURFACE_BIAS = 0.05;

export class SpatialObjectView extends ObjectView<SpatialObject> {
  private readonly pivot = new THREE.Group();
  /** Where the soft blot under it lies (drawn with all the others at once, see BlobShadows). */
  private readonly shadow = new THREE.Object3D();
  /** How dark that blot is this frame (0: none). */
  private blobAlpha = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly tip = new THREE.Quaternion();
  private readonly tipEuler = new THREE.Euler();

  constructor(textures: TextureCache, object: SpatialObject) {
    super(textures, object);
    this.group.remove(this.mesh);
    this.group.add(this.pivot);
    this.pivot.add(this.mesh);
    this.shadow.rotation.x = -Math.PI / 2;
    this.group.add(this.shadow);
    // «Реалистичный свет»: the picture casts; a billboard is turned to each lamp round its foot.
    castRealShadow(this.mesh, () => (this.object.billboard === 'none' ? null : this.group));
    this.init();
  }

  protected anchor(): { x: number; y: number } {
    return this.object.anchor;
  }

  protected placementKey(o: SpatialObject): string {
    return `${o.position.x}|${o.position.y}|${o.position.z}`;
  }

  protected layout(): void {
    const o = this.object;
    this.setAnchor(o.anchor.x, o.anchor.y);
    this.px.target = o.position.x;
    this.py.target = o.position.y;
    this.pz.target = o.position.z;
    const w = o.size.w * o.scale;
    const sh = o.shadow ?? DEFAULT_SHADOW;
    this.shadow.scale.set(Math.max(0.3, w * 0.9) * sh.width || 1e-3, Math.max(0.2, w * 0.35) * sh.depth || 1e-3, 1);
    this.shadow.position.x = sh.x;
    this.shadow.position.z = sh.z;
    // A fixed sprite can lie on the floor or against a wall: it wins the depth tie by bias, with only
    // a hair per object under it. Billboards step towards the viewer instead: a stable order, no flicker.
    const fixed = o.billboard === 'none';
    this.mesh.position.z = fixed ? this.layer * LAYER_GAP : this.stack * STACK_GAP;
    this.biasDepth(fixed);
    // A billboard turns to the camera, the lamp sees it turned to itself: half its width in front of it is its own.
    setShadowBias(this.mesh.material, fixed ? SURFACE_BIAS : Math.max(SURFACE_BIAS, w * 0.5));
  }

  /**
   * The object as it stands on screen this frame, while that is not yet where its data puts it: a
   * rule's glide (moving, turning, tipping, growing), the springs settling after a move, a walk.
   * Its solids follow this, so a Матия is pushed along smoothly instead of being thrown out at
   * once from where the object will only end up. Null when the picture is where the data says.
   */
  shownNow(): SpatialObject | null {
    const o = this.object;
    const s = this.shown;
    const x = this.px.value, y = this.py.value, z = this.pz.value;
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
    if (near(x, o.position.x) && near(y, o.position.y) && near(z, o.position.z) && near(s.rotation, o.rotation) && near(s.scale, o.scale) && near(s.tx, o.tilt.x) && near(s.tz, o.tilt.z)) return null;
    // A collider turned on its own by a rule keeps that turn; one that follows the picture follows it as shown.
    const follows = o.collision.yaw === undefined || o.collision.yaw === o.rotation;
    return {
      ...o,
      position: { ...o.position, x, y, z },
      rotation: s.rotation,
      scale: s.scale,
      tilt: { x: s.tx, z: s.tz },
      collision: follows && o.collision.yaw !== undefined ? { ...o.collision, yaw: s.rotation } : o.collision,
    };
  }

  protected frameUpdate(dt: number, camera: THREE.Camera): void {
    const o = this.object;
    // On a walk: where the walk is now, by the authority's clock (the same on every screen).
    if (o.path) {
      const p = pathAt(o.path, ObjectView.clock());
      this.px.target = p.x;
      this.px.snap(p.x);
      this.pz.target = p.z;
      this.pz.snap(p.z);
    }
    const rise = (1 - Math.min(1, this.appear.value)) * RISE_DISTANCE;
    const y = this.py.update(dt);
    this.group.position.set(this.px.update(dt), 0, this.pz.update(dt));
    this.pivot.position.y = y - rise;
    this.shadow.position.y = 0.01 + this.stack * 0.0005;
    const sh = o.shadow ?? DEFAULT_SHADOW;
    this.blobAlpha = sh.on ? this.mesh.material.opacity * sh.opacity * Math.max(0, 1 - y / 1.5) : 0;

    const rad = Math.PI / 180;
    if (o.billboard === 'none') {
      // Turned around y, then tipped forwards/back (x) and sideways (z) — lying flat is x = -90°.
      this.pivot.rotation.set(this.shown.tx * rad, this.shown.rotation * rad, this.shown.tz * rad, 'YXZ');
    } else {
      if (o.billboard === 'full') {
        this.pivot.quaternion.copy(camera.quaternion);
      } else {
        camera.getWorldPosition(this.tmp);
        // Leaning back to the camera seen «сверху» (billboardLean), round the foot.
        this.pivot.rotation.set(-billboardLean.value, Math.atan2(this.tmp.x - this.group.position.x, this.tmp.z - this.group.position.z), 0, 'YXZ');
      }
      // Turned to the camera first, then tipped the same way: a tree falling, a thing lying down.
      if (this.shown.tx || this.shown.tz) this.pivot.quaternion.multiply(this.tip.setFromEuler(this.tipEuler.set(this.shown.tx * rad, 0, this.shown.tz * rad, 'YXZ')));
    }
    if (o.billboard !== 'none') this.mesh.rotation.z = (-this.shown.rotation * Math.PI) / 180;
    else this.mesh.rotation.z = 0;
  }

  /**
   * The blot under it this frame, for BlobShadows: its place in the object layer into `out` and how
   * dark it is; 0 when it has none (then `out` is left as it was).
   */
  blobInto(out: THREE.Matrix4): number {
    if (this.blobAlpha <= 0.005 || !this.group.visible) return 0;
    this.group.updateMatrix();
    this.shadow.updateMatrix();
    out.multiplyMatrices(this.group.matrix, this.shadow.matrix);
    return this.blobAlpha;
  }
}

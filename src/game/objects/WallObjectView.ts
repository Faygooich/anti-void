import * as THREE from 'three';
import { objectFrame, surfacePoint } from '../../model/walls';
import type { RoomDimensions, WallObject } from '../../types/subspace';
import type { TextureCache } from '../rendering/TextureCache';
import { LAYER_GAP, ObjectView } from './ObjectView';

/** Distance a new poster floats in from before touching its surface. */
const FLOAT_IN_DISTANCE = 0.35;

const basis = new THREE.Matrix4();
const CENTRE = { x: 0.5, y: 0.5 } as const;
const axis = { right: new THREE.Vector3(), up: new THREE.Vector3(), normal: new THREE.Vector3() };

/** A poster/picture/sign lying flat in a surface's plane — a wall, the floor or the ceiling. Never billboards. */
export class WallObjectView extends ObjectView<WallObject> {
  constructor(
    textures: TextureCache,
    object: WallObject,
    private room: RoomDimensions,
  ) {
    super(textures, object);
    this.init();
    // A poster is there only on the room's side of its surface: from behind (out past the wall, or
    // from above a ceiling) it is not drawn at all, nor through a faded wall mirrored.
    this.mesh.traverse((m) => {
      if (m instanceof THREE.Mesh && m.geometry === this.mesh.geometry) (m.material as THREE.Material).side = THREE.FrontSide;
    });
  }

  setRoom(room: RoomDimensions): void {
    this.room = room;
    this.layout();
  }

  get wallId(): WallObject['wallId'] {
    return this.object.wallId;
  }

  /** The part of its wall it hangs on (0 on the floor and the ceiling). */
  get part(): number {
    return this.object.part ?? 0;
  }

  /** The quad hangs from its pivot, so turning it turns around that point. */
  protected anchor(): { x: number; y: number } {
    return this.object.pivot ?? CENTRE;
  }

  protected placementKey(o: WallObject): string {
    return `${o.wallId}|${o.part ?? 0}|${o.local.x}|${o.local.y}|${o.depthOffset}`;
  }

  protected layout(): void {
    const o = this.object;
    const pv = this.anchor();
    this.setAnchor(pv.x, pv.y);
    const f = objectFrame(o, this.room);
    // On the surface (plus the chosen offset): the depth bias keeps it from z-fighting with the
    // surface, and a hair per poster under it keeps overlaps in order.
    const p = surfacePoint(f, o.local.x, o.local.y, o.depthOffset + this.layer * LAYER_GAP);
    this.biasDepth(true);
    this.px.target = p.x;
    this.py.target = p.y;
    this.pz.target = p.z;
    // The sprite's x, y and face turn to the surface's right, up and normal.
    basis.makeBasis(axis.right.copy(f.right), axis.up.copy(f.up), axis.normal.copy(f.normal));
    this.group.quaternion.setFromRotationMatrix(basis);

  }

  protected frameUpdate(dt: number, _camera: THREE.Camera): void {
    const n = objectFrame(this.object, this.room).normal;
    // While appearing, the poster drifts in along the surface normal and settles on it.
    const drift = (1 - Math.min(1, this.appear.value)) * FLOAT_IN_DISTANCE;
    // Leaning out of the surface around the pivot (the wall's own horizontal and vertical), then the turn in the picture's plane.
    const rad = Math.PI / 180;
    this.mesh.rotation.set(this.shown.tx * rad, this.shown.tz * rad, -this.shown.rotation * rad, 'XYZ');
    this.group.position.set(this.px.update(dt) + n.x * drift, this.py.update(dt) + n.y * drift, this.pz.update(dt) + n.z * drift);
    // `local` is the picture's centre: the pivot sits off it by its share of the (scaled) size.
    const pv = this.anchor();
    this.mesh.position.set((pv.x - 0.5) * this.mesh.scale.x, (pv.y - 0.5) * this.mesh.scale.y, 0);
  }
}

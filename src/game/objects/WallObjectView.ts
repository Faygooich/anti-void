import * as THREE from 'three';
import { surfaceFrame, surfacePoint } from '../../model/walls';
import type { RoomDimensions, WallObject } from '../../types/subspace';
import type { TextureCache } from '../rendering/TextureCache';
import { ObjectView, STACK_GAP } from './ObjectView';

/** Gap that keeps a poster from z-fighting with its surface. */
const SURFACE_GAP = 0.012;
/** Distance a new poster floats in from before touching its surface. */
const FLOAT_IN_DISTANCE = 0.35;

const basis = new THREE.Matrix4();
const axis = { right: new THREE.Vector3(), up: new THREE.Vector3(), normal: new THREE.Vector3() };

/** A poster/picture/sign lying flat in a surface's plane — a wall, the floor or the ceiling. Never billboards. */
export class WallObjectView extends ObjectView<WallObject> {
  constructor(
    textures: TextureCache,
    object: WallObject,
    private room: RoomDimensions,
  ) {
    super(textures, object);
    this.setAnchor(0.5, 0.5);
    this.init();
  }

  setRoom(room: RoomDimensions): void {
    this.room = room;
    this.layout();
  }

  get wallId(): WallObject['wallId'] {
    return this.object.wallId;
  }

  protected anchor(): { x: number; y: number } {
    return { x: 0.5, y: 0.5 };
  }

  protected placementKey(o: WallObject): string {
    return `${o.wallId}|${o.local.x}|${o.local.y}|${o.depthOffset}`;
  }

  protected layout(): void {
    const o = this.object;
    const f = surfaceFrame(o.wallId, this.room);
    // Each poster sits a hair further from the surface than the one before: overlaps never z-fight.
    const p = surfacePoint(f, o.local.x, o.local.y, o.depthOffset + SURFACE_GAP + this.stack * STACK_GAP);
    this.px.target = p.x;
    this.py.target = p.y;
    this.pz.target = p.z;
    // The sprite's x, y and face turn to the surface's right, up and normal.
    basis.makeBasis(axis.right.copy(f.right), axis.up.copy(f.up), axis.normal.copy(f.normal));
    this.group.quaternion.setFromRotationMatrix(basis);
    this.mesh.rotation.z = (-o.rotation * Math.PI) / 180;
  }

  protected frameUpdate(dt: number, _camera: THREE.Camera): void {
    const n = surfaceFrame(this.object.wallId, this.room).normal;
    // While appearing, the poster drifts in along the surface normal and settles on it.
    const drift = (1 - Math.min(1, this.appear.value)) * FLOAT_IN_DISTANCE;
    this.group.position.set(this.px.update(dt) + n.x * drift, this.py.update(dt) + n.y * drift, this.pz.update(dt) + n.z * drift);
  }
}

import type * as THREE from 'three';
import { wallFrame, wallPoint } from '../../model/walls';
import type { RoomDimensions, WallObject } from '../../types/subspace';
import type { TextureCache } from '../rendering/TextureCache';
import { ObjectView, STACK_GAP } from './ObjectView';

/** Gap that keeps a poster from z-fighting with its wall. */
const SURFACE_GAP = 0.012;
/** Distance a new poster floats in from before touching the wall. */
const FLOAT_IN_DISTANCE = 0.35;

/** A poster/picture/sign lying flat in a wall's plane. Never billboards. */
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
    const f = wallFrame(o.wallId, this.room);
    // Each poster sits a hair further from the wall than the one before: overlaps never z-fight.
    const p = wallPoint(f, o.local.x, o.local.y, o.depthOffset + SURFACE_GAP + this.stack * STACK_GAP);
    this.px.target = p.x;
    this.py.target = p.y;
    this.pz.target = p.z;
    this.group.rotation.set(0, Math.atan2(f.normal.x, f.normal.z), 0);
    this.mesh.rotation.z = (-o.rotation * Math.PI) / 180;
  }

  protected frameUpdate(dt: number, _camera: THREE.Camera): void {
    const f = wallFrame(this.object.wallId, this.room);
    // While appearing, the poster drifts in along the wall normal and settles on the surface.
    const drift = (1 - Math.min(1, this.appear.value)) * FLOAT_IN_DISTANCE;
    this.group.position.set(this.px.update(dt) + f.normal.x * drift, this.py.update(dt), this.pz.update(dt) + f.normal.z * drift);
  }
}

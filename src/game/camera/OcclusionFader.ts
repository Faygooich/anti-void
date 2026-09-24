import * as THREE from 'three';
import { OCCLUSION } from '../../config/render';
import type { SurfaceId } from '../../types/subspace';
import type { RoomView } from '../room/RoomView';

/**
 * Makes walls and the ceiling step aside: rays go from the camera to a few points on the
 * watched targets (Матия's feet, body, head); any room surface hit before a target fades out on
 * its own spring and comes back once it no longer blocks the view. Only the surfaces actually in
 * the way fade — never the whole room.
 */
export class OcclusionFader {
  private raycaster = new THREE.Raycaster();
  private dir = new THREE.Vector3();
  private point = new THREE.Vector3();
  private readonly meshes: THREE.Object3D[] = [];

  constructor(
    private readonly room: RoomView,
    private readonly camera: THREE.Camera,
  ) {}

  update(targets: readonly THREE.Vector3[], heightScale: number): void {
    const blocking = new Set<SurfaceId>();
    const origin = this.camera.position;
    // Surfaces taken away are never in the way.
    this.meshes.length = 0;
    for (const s of this.room.surfaces.values()) if (!this.room.isRemoved(s.id)) this.meshes.push(s.mesh);
    for (const target of targets) {
      for (const h of OCCLUSION.samples) {
        this.point.set(target.x, target.y + h * heightScale, target.z);
        this.dir.subVectors(this.point, origin);
        const dist = this.dir.length();
        if (dist < 1e-3) continue;
        this.dir.divideScalar(dist);
        this.raycaster.set(origin, this.dir);
        this.raycaster.far = dist - 0.05;
        for (const hit of this.raycaster.intersectObjects(this.meshes, false)) {
          const id = hit.object.userData.surfaceId as SurfaceId | undefined;
          // The floor never blocks: the camera is always above it.
          if (id && id !== 'floor') blocking.add(id);
        }
      }
    }
    for (const s of this.room.surfaces.values()) s.opacity.target = blocking.has(s.id) ? OCCLUSION.fadedOpacity : 1;
  }
}

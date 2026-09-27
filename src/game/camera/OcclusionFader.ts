import * as THREE from 'three';
import { OCCLUSION } from '../../config/render';
import { wallFrame } from '../../model/walls';
import { WALL_IDS, type SurfaceId } from '../../types/subspace';
import type { RoomView } from '../room/RoomView';
import { wallFade } from './wallFade';

/**
 * Makes walls and the ceiling step aside. By default rays go from the camera to a few points on
 * the watched targets (Матия's feet, body, head); any room surface hit before a target fades out
 * on its own spring and comes back once it no longer blocks the view. The player can instead
 * choose a fixed set (see `wallFade`): the wall facing the camera, the two or three facing it with
 * the ceiling, all walls, or all walls and the ceiling — and how see-through they get.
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

  /** `inHead`: looking out of the Матия's eyes — nothing steps aside then. */
  update(targets: readonly THREE.Vector3[], heightScale: number, inHead = false): void {
    const { mode, opacity } = wallFade.get();
    const faded = inHead ? new Set<SurfaceId>() : mode === 'blocking' ? this.blocking(targets, heightScale) : this.chosen(mode);
    for (const s of this.room.surfaces.values()) s.opacity.target = faded.has(s.id) ? opacity : 1;
  }

  /** The surfaces in the way between the camera and the targets. */
  private blocking(targets: readonly THREE.Vector3[], heightScale: number): Set<SurfaceId> {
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
    return blocking;
  }

  /** A fixed set, by where the camera looks from (seen from the room's centre). */
  private chosen(mode: Exclude<ReturnType<typeof wallFade.get>['mode'], 'blocking'>): Set<SurfaceId> {
    const out = new Set<SurfaceId>();
    if (mode === 'walls' || mode === 'all') {
      for (const w of WALL_IDS) out.add(w);
      if (mode === 'all') out.add('ceiling');
      return out;
    }
    const dims = this.room.dimensions;
    const cam = this.camera.position;
    // How squarely each wall faces the camera: its outward normal against the way to the camera.
    const facing = WALL_IDS.map((w) => {
      const n = wallFrame(w, dims).normal;
      return { w, dot: -(n.x * cam.x + n.z * cam.z) };
    }).sort((a, b) => b.dot - a.dot);
    if (mode === 'front1') {
      out.add(facing[0]!.w);
      return out;
    }
    // Any wall turned towards the camera (two, or one when looking straight at it) — never fewer
    // than the most facing one — and the ceiling counts as one more.
    for (const f of facing) if (f.dot > 1e-3) out.add(f.w);
    out.add(facing[0]!.w);
    out.add('ceiling');
    return out;
  }
}

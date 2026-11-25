import * as THREE from 'three';
import { OCCLUSION } from '../../config/render';
import { shapeOf } from '../../model/roomShape';
import { wallFrame } from '../../model/walls';
import { WALL_IDS, type SurfaceId } from '../../types/subspace';
import { surfaceKey, type RoomView } from '../room/RoomView';
import { wallFade } from './wallFade';

/** Something hung on a room surface (a poster): it steps aside with the part of the wall it is on. */
export interface Hanging {
  mesh: THREE.Object3D;
  surface: SurfaceId;
  part: number;
}

/**
 * Makes walls and the ceiling step aside. By default rays go from the camera to a few points on
 * the watched targets (Матия's feet, body, head); any room surface hit before a target fades out
 * on its own spring and comes back once it no longer blocks the view — in a room drawn from cells,
 * just the stretch of wall in the way. The player can instead choose a fixed set (see `wallFade`):
 * the side facing the camera, the two or three facing it with the ceiling, all walls, or all walls
 * and the ceiling — and how see-through they get.
 */
export class OcclusionFader {
  private raycaster = new THREE.Raycaster();
  private dir = new THREE.Vector3();
  private point = new THREE.Vector3();
  /** The camera's right on the floor: where the figure's sides are. */
  private side = new THREE.Vector3();
  private readonly meshes: THREE.Object3D[] = [];
  /** Which surface (`surfaceKey`) a mesh in the way stands for: its own, or the one a thing hangs on. */
  private readonly surfaceOf = new Map<THREE.Object3D, string>();
  /** The way into the room from each surface (by `surfaceKey`): which side of it is its room side. */
  private readonly normalOf = new Map<string, { x: number; y: number; z: number }>();

  /**
   * `hanging`: the things hung on a surface. One in the way steps aside with its surface (a bush
   * scaled up past the top of its wall would otherwise stand right in front of the camera, and in a
   * dark room fill the whole screen with black).
   */
  constructor(
    private readonly room: RoomView,
    private readonly camera: THREE.Camera,
    private readonly hanging: () => Iterable<Hanging> = () => [],
  ) {}

  /**
   * `inHead`: looking out of the Матия's eyes — nothing steps aside then. `focus`: the editor's spot
   * the camera looks at; what hides it steps aside only when seen from behind (a near wall from
   * outside, the ceiling from above) — a wall turned to the camera with its room side is what the
   * editor is looking at, never in the way.
   */
  update(targets: readonly THREE.Vector3[], heightScale: number, inHead = false, focus: THREE.Vector3 | null = null, isometric = false): void {
    const { mode, opacity } = wallFade.get();
    let faded: Set<string>;
    if (inHead) faded = new Set<string>();
    else if (isometric && (mode === 'blocking' || mode === 'front1')) {
      // An isometric room shows the near walls from far off, over the floor beside them: the walls facing
      // the camera always step aside (as in isometric games), and whatever else hides the Матия too.
      faded = this.chosen('front');
      for (const k of this.blocking(targets, heightScale, focus)) faded.add(k);
    } else faded = mode === 'blocking' ? this.blocking(targets, heightScale, focus) : this.chosen(mode);
    for (const s of this.room.surfaces.values()) s.opacity.target = faded.has(s.key) ? opacity : 1;
  }

  /** The surfaces in the way between the camera and the targets. */
  private blocking(targets: readonly THREE.Vector3[], heightScale: number, focus: THREE.Vector3 | null): Set<string> {
    const blocking = new Set<string>();
    const origin = this.camera.position;
    // Surfaces taken away are never in the way, nor what hangs on them. The floor never blocks:
    // the camera is always above it.
    this.meshes.length = 0;
    this.surfaceOf.clear();
    for (const s of this.room.surfaces.values()) {
      if (s.id === 'floor' || this.room.isRemoved(s.id)) continue;
      this.meshes.push(s.mesh);
      this.surfaceOf.set(s.mesh, s.key);
      this.normalOf.set(s.key, this.room.normalOf(s));
    }
    for (const { mesh, surface, part } of this.hanging()) {
      if (surface === 'floor' || this.room.isRemoved(surface)) continue;
      const s = this.room.surfaceOf(surface, part);
      if (!s) continue;
      this.meshes.push(mesh);
      this.surfaceOf.set(mesh, s.key);
    }
    // The figure's sides too, not only its middle: behind the edge of a jut half of her may hide.
    this.side.set(1, 0, 0).applyQuaternion(this.camera.quaternion).setY(0);
    if (this.side.lengthSq() > 1e-6) this.side.normalize();
    const all = focus ? [...targets, focus] : targets;
    for (const target of all) {
      // Only from behind for the editor's focus (see `update`).
      const backOnly = target === focus;
      for (const h of OCCLUSION.samples) {
        for (const s of OCCLUSION.sides) {
          this.point.set(target.x + this.side.x * s * heightScale, target.y + h * heightScale, target.z + this.side.z * s * heightScale);
          this.dir.subVectors(this.point, origin);
          const dist = this.dir.length();
          if (dist < 1e-3) continue;
          this.dir.divideScalar(dist);
          this.raycaster.set(origin, this.dir);
          this.raycaster.far = dist - 0.05;
          for (const hit of this.raycaster.intersectObjects(this.meshes, false)) {
            const key = this.surfaceOf.get(hit.object);
            if (!key) continue;
            const n = backOnly ? this.normalOf.get(key) : undefined;
            if (n && n.x * this.dir.x + n.y * this.dir.y + n.z * this.dir.z < 0) continue;
            blocking.add(key);
          }
        }
      }
    }
    return blocking;
  }

  /** A fixed set, by where the camera looks from (seen from the room's centre): every part of the chosen sides. */
  private chosen(mode: Exclude<ReturnType<typeof wallFade.get>['mode'], 'blocking'>): Set<string> {
    const sides = new Set<SurfaceId>();
    if (mode === 'walls' || mode === 'all') {
      for (const w of WALL_IDS) sides.add(w);
      if (mode === 'all') sides.add('ceiling');
    } else {
      const dims = this.room.dimensions;
      const b = shapeOf(dims).box;
      const cx = this.camera.position.x - (b.minX + b.maxX) / 2;
      const cz = this.camera.position.z - (b.minZ + b.maxZ) / 2;
      // How squarely each side faces the camera: its outward normal against the way to the camera.
      const facing = WALL_IDS.map((w) => {
        const n = wallFrame(w, dims).normal;
        return { w, dot: -(n.x * cx + n.z * cz) };
      }).sort((a, b) => b.dot - a.dot);
      sides.add(facing[0]!.w);
      if (mode !== 'front1') {
        // Any side turned towards the camera (two, or one when looking straight at it) — never fewer
        // than the most facing one — and the ceiling counts as one more.
        for (const f of facing) if (f.dot > 1e-3) sides.add(f.w);
        sides.add('ceiling');
      }
    }
    const out = new Set<string>();
    for (const s of this.room.surfaces.values()) if (sides.has(s.id)) out.add(s.key);
    if (sides.has('ceiling')) out.add(surfaceKey('ceiling'));
    return out;
  }
}

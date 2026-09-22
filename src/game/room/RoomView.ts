import * as THREE from 'three';
import { RENDER } from '../../config/render';
import { wallFrame } from '../../model/walls';
import type { RoomDimensions, SurfaceId, WallId } from '../../types/subspace';
import { WALL_IDS } from '../../types/subspace';
import { Spring } from '../../ui/motion/spring';
import { fadeSpring } from '../../ui/motion/tokens';

export interface Surface {
  id: SurfaceId;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  opacity: Spring;
}

/**
 * The white box: floor, ceiling and four walls — nothing else. Each surface is its own mesh
 * with its own material so the camera can fade exactly the ones in the way.
 */
export class RoomView {
  readonly group = new THREE.Group();
  readonly surfaces = new Map<SurfaceId, Surface>();
  private dims: RoomDimensions;

  constructor(dims: RoomDimensions) {
    this.dims = { ...dims };
    const ids: SurfaceId[] = ['floor', 'ceiling', ...WALL_IDS];
    for (const id of ids) {
      const material = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, transparent: true });
      const mesh = new THREE.Mesh(tintedPlane(id), material);
      mesh.name = `surface:${id}`;
      mesh.userData.surfaceId = id;
      this.group.add(mesh);
      this.surfaces.set(id, { id, mesh, opacity: new Spring(1, fadeSpring) });
    }
    this.layout();
  }

  get dimensions(): RoomDimensions {
    return this.dims;
  }

  resize(dims: RoomDimensions): void {
    this.dims = { ...dims };
    this.layout();
  }

  private layout(): void {
    const { width, depth, height } = this.dims;
    const floor = this.surfaces.get('floor')!.mesh;
    floor.scale.set(width, depth, 1);
    floor.rotation.set(-Math.PI / 2, 0, 0);
    floor.position.set(0, 0, 0);
    const ceiling = this.surfaces.get('ceiling')!.mesh;
    ceiling.scale.set(width, depth, 1);
    ceiling.rotation.set(Math.PI / 2, 0, 0);
    ceiling.position.set(0, height, 0);
    for (const id of WALL_IDS) this.layoutWall(id);
  }

  private layoutWall(id: WallId): void {
    const f = wallFrame(id, this.dims);
    const mesh = this.surfaces.get(id)!.mesh;
    mesh.scale.set(f.length, this.dims.height, 1);
    mesh.position.set(f.origin.x, this.dims.height / 2, f.origin.z);
    // Plane faces +z by default; turn it to face the room (its normal).
    mesh.rotation.set(0, Math.atan2(f.normal.x, f.normal.z), 0);
  }

  /** Eases every surface towards its target opacity. */
  update(dt: number): void {
    for (const s of this.surfaces.values()) {
      const o = Math.min(1, Math.max(0, s.opacity.update(dt)));
      const m = s.mesh.material;
      m.opacity = o;
      const solid = o > 0.985;
      m.depthWrite = solid;
      // Faded surfaces draw after the sprites so Матия shows through them.
      s.mesh.renderOrder = solid ? -1 : 10;
      s.mesh.visible = o > 0.005;
    }
  }

  dispose(): void {
    for (const s of this.surfaces.values()) {
      s.mesh.geometry.dispose();
      s.mesh.material.dispose();
    }
  }
}

/** A unit plane with per-vertex tint: flat for floor/ceiling, a soft foot shade for walls. */
function tintedPlane(id: SurfaceId): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(1, 1);
  const base = new THREE.Color(RENDER.surfaceTones[id]);
  const foot = base.clone().multiplyScalar(id === 'floor' || id === 'ceiling' ? 1 : RENDER.wallFootShade);
  // Vertex order of PlaneGeometry(1,1): top-left, top-right, bottom-left, bottom-right.
  // THREE.Color already stores hex colours in linear working space, as vertex colours expect.
  const colors = [base, base, foot, foot].flatMap((c) => [c.r, c.g, c.b]);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

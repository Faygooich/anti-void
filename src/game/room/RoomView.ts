import * as THREE from 'three';
import { RENDER, SURFACE } from '../../config/render';
import { isRemoved, surfaceLook } from '../../model/subspace';
import { wallFrame } from '../../model/walls';
import type { AssetStore } from '../../storage/AssetStore';
import type { RoomDimensions, RoomSurfaces, SurfaceId, SurfaceLook, WallId } from '../../types/subspace';
import { SURFACE_IDS, WALL_IDS } from '../../types/subspace';
import { Spring } from '../../ui/motion/spring';
import { fadeSpring } from '../../ui/motion/tokens';
import { withAmbience } from '../ambience/lightingChunk';
import { loadImageCanvas } from './imageCanvas';
import { WindowHoles, type WindowShape } from './windowHoles';

export interface Surface {
  id: SurfaceId;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  opacity: Spring;
}

/** A picture ready for tiling: one GPU texture per picture, each surface tiles its own clone. */
interface TileSource {
  texture: THREE.Texture;
  /** Height / width of the picture. */
  aspect: number;
}

/** A surface's hole mask cuts its windows out, whatever the surface's own opacity. */
const WINDOW_CUT = /* glsl */ `
#ifdef USE_ALPHAMAP
  if (texture2D(alphaMap, vAlphaMapUv).g < 0.5) discard;
#endif`;

function cutWindows(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', WINDOW_CUT);
}

/**
 * The box: floor, ceiling and four walls — nothing else. Each surface is its own mesh with its
 * own material so the camera can fade exactly the ones in the way. Near-white by default; the
 * editors can paint any surface a colour or lay a picture on it in tiles, take the ceiling or
 * walls away, and cut windows into any surface.
 */
export class RoomView {
  readonly group = new THREE.Group();
  readonly surfaces = new Map<SurfaceId, Surface>();
  private dims: RoomDimensions;
  private looks: RoomSurfaces;
  private readonly sources = new Map<string, Promise<TileSource | null>>();
  private readonly loaded = new Map<string, TileSource>();
  /** Pictures that are not here yet (still travelling from the room); retried when they arrive. */
  private readonly waiting = new Set<string>();
  private readonly unsubscribe: () => void;
  private disposed = false;
  private readonly holes: WindowHoles;
  private windows: WindowShape[] = [];
  private readonly holeKeys = new Map<SurfaceId, string>();

  constructor(
    dims: RoomDimensions,
    surfaces: RoomSurfaces,
    private readonly assets: AssetStore,
    private readonly anisotropy: number,
  ) {
    this.dims = { ...dims };
    this.looks = surfaces;
    this.unsubscribe = assets.events.on('added', (id) => {
      if (!this.waiting.has(id)) return;
      this.waiting.delete(id);
      for (const key of [...this.sources.keys()]) if (key.startsWith(id)) this.sources.delete(key);
      this.paint();
    });
    this.holes = new WindowHoles(assets, () => this.cutHoles());
    const ids: SurfaceId[] = ['floor', 'ceiling', ...WALL_IDS];
    for (const id of ids) {
      const material = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, transparent: true });
      withAmbience(material, cutWindows);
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

  setSurfaces(surfaces: RoomSurfaces): void {
    this.looks = surfaces;
    this.paint();
  }

  /** Taken away by the editors: not drawn, never in the way, not a place to put things. */
  isRemoved(id: SurfaceId): boolean {
    return isRemoved(this.looks, id);
  }

  setWindows(windows: WindowShape[]): void {
    this.windows = windows;
    this.cutHoles();
  }

  /** Repaints the hole mask of every surface whose windows changed. */
  private cutHoles(): void {
    if (this.disposed) return;
    for (const id of SURFACE_IDS) {
      const key = this.holes.key(id, this.dims, this.windows);
      if (key === (this.holeKeys.get(id) ?? '')) continue;
      this.holeKeys.set(id, key);
      const m = this.surfaces.get(id)!.mesh.material;
      const old = m.alphaMap;
      m.alphaMap = this.holes.paint(id, this.dims, this.windows);
      old?.dispose();
      if (!!old !== !!m.alphaMap) m.needsUpdate = true;
    }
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
    this.paint();
    this.cutHoles();
  }

  /** Colours and pictures of every surface, with the tiles sized to the current room. */
  private paint(): void {
    for (const s of this.surfaces.values()) {
      const look = surfaceLook(this.looks, s.id);
      const m = s.mesh.material;
      m.color.set(look.color ?? 0xffffff);
      const source = look.texture ? this.source(look.texture, look.pixelArt) : null;
      const old = m.map;
      if (source) {
        const tex = old?.source === source.texture.source ? old : source.texture.clone();
        this.tile(tex, s.id, look, source.aspect);
        m.map = tex;
      } else m.map = null;
      if (old && old !== m.map) old.dispose();
      if (!!old !== !!m.map) m.needsUpdate = true;
    }
  }

  /** Tiles as wide as the room's width (or an own-look wall's length) divided by `repeat`. */
  private tile(tex: THREE.Texture, id: SurfaceId, look: SurfaceLook, aspect: number): void {
    const { width, depth, height } = this.dims;
    const flat = id === 'floor' || id === 'ceiling';
    const across = flat ? width : wallFrame(id, this.dims).length;
    const up = flat ? depth : height;
    const reference = flat || !this.looks.wallOverrides[id] ? width : across;
    const tileW = reference / Math.max(1, look.repeat);
    const tileH = tileW * aspect;
    tex.repeat.set(across / tileW, up / tileH);
  }

  /** The loaded picture, or null while it loads (the surface repaints once it is ready). */
  private source(assetId: string, pixelArt: boolean): TileSource | null {
    const key = `${assetId}:${pixelArt ? 'n' : 'l'}`;
    const ready = this.loaded.get(key);
    if (ready) return ready;
    if (!this.sources.has(key)) {
      const load = this.load(assetId, pixelArt).then((src) => {
        if (src && !this.disposed) {
          this.loaded.set(key, src);
          this.paint();
        }
        return src;
      });
      this.sources.set(key, load);
    }
    return null;
  }

  private async load(assetId: string, pixelArt: boolean): Promise<TileSource | null> {
    // Big photos are scaled down: a tiled floor never needs more, and memory stays small.
    const canvas = await loadImageCanvas(this.assets, assetId, SURFACE.textureMaxSide, !pixelArt);
    if (canvas === 'missing') {
      this.waiting.add(assetId);
      return null;
    }
    if (!canvas) return null; // undecodable: the surface keeps its colour
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    if (pixelArt) {
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestMipmapLinearFilter;
    } else {
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.anisotropy = this.anisotropy;
    }
    // Mipmaps keep many small tiles calm at a distance instead of shimmering.
    texture.generateMipmaps = true;
    return { texture, aspect: canvas.height / canvas.width };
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
      s.mesh.visible = o > 0.005 && !this.isRemoved(s.id);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
    this.holes.dispose();
    for (const s of this.surfaces.values()) {
      s.mesh.geometry.dispose();
      s.mesh.material.map?.dispose();
      s.mesh.material.alphaMap?.dispose();
      s.mesh.material.dispose();
    }
    for (const src of this.loaded.values()) src.texture.dispose();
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

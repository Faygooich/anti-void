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
import { setShadowRoom } from '../ambience/lampShadow';
import { graphicsPref, textureLimits } from '../graphics';
import { decodeGifAsync, frameAt, isGif } from '../rendering/gif';
import { WindowHoles, type WindowShape } from './windowHoles';

export interface Surface {
  id: SurfaceId;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  opacity: Spring;
  /** The picture's frames as this surface tiles them (its own clones), and which one shows. */
  tiles: THREE.Texture[];
  tileSource: TileSource | null;
  shownFrame: number;
  fps: number;
}

/**
 * A picture ready for tiling: one GPU texture per frame, each surface tiles its own clones. A still
 * picture is one frame; a sheet is cut into its frames; a GIF keeps its own frame times.
 */
interface TileSource {
  frames: THREE.Texture[];
  /** Height / width of one frame. */
  aspect: number;
  /** Per-frame display time of a GIF, ms; null for a sheet (played at the look's fps). */
  delays: number[] | null;
}

/** Which picture, how filtered and how cut: one loaded source per key. */
function sourceKey(look: SurfaceLook): string {
  return `${look.texture}:${look.pixelArt ? 'n' : 'l'}:${Math.max(1, look.frames ?? 1)}${look.vertical ? 'v' : 'h'}`;
}

/** A surface's hole mask cuts its windows out, whatever the surface's own opacity. */
const WINDOW_CUT = /* glsl */ `
#ifdef USE_ALPHAMAP
  if (texture2D(alphaMap, vAlphaMapUv).g < 0.5) discard;
#endif`;

function cutWindows(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', WINDOW_CUT);
}

/** The six planes a seam can meet, in the order of `avSeam`: walls west, east, north, south, then floor and ceiling. */
const SEAM_ORDER: readonly SurfaceId[] = ['west', 'east', 'north', 'south', 'floor', 'ceiling'];

/** «Затенение углов»: how dark a seam gets right at it, and how far (m) the shade reaches. */
const CORNER_SHADE = { strength: 0.3, reach: 0.55 } as const;

/**
 * «Затенение углов»: a soft shade on a surface where it meets another (the room's box: walls at
 * ±half width and depth, floor at 0, ceiling at the height), darker still in a corner where two meet.
 * Measured in the world, so it needs nothing but the room's size; a taken-away surface leaves no seam.
 */
const CORNER_SHADE_GLSL = /* glsl */ `
if (avCorner > 0.0) {
  vec3 q = vAvWorld;
  float dd[6];
  dd[0] = q.x + avRoomBox.x;
  dd[1] = avRoomBox.x - q.x;
  dd[2] = q.z + avRoomBox.z;
  dd[3] = avRoomBox.z - q.z;
  dd[4] = q.y;
  dd[5] = avRoomBox.y - q.y;
  float shade = 1.0;
  for (int i = 0; i < 6; i++) {
    float f = 1.0 - smoothstep(0.0, ${CORNER_SHADE.reach.toFixed(2)}, max(dd[i], 0.0));
    shade *= 1.0 - avCorner * avSeam[i] * f * f;
  }
  outgoingLight *= shade;
}
#include <opaque_fragment>`;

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
  private clock = 0;
  /** Half width, height, half depth: where the seams are («Затенение углов»). */
  private readonly roomBox = { value: new THREE.Vector3() };
  /** Per surface: which of the other planes it has a seam with (SEAM_ORDER), 0 for itself and for taken-away ones. */
  private readonly seams = new Map<SurfaceId, { value: number[] }>();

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
      const seam = { value: [0, 0, 0, 0, 0, 0] };
      this.seams.set(id, seam);
      withAmbience(material, (shader) => {
        cutWindows(shader);
        Object.assign(shader.uniforms, { avRoomBox: this.roomBox, avSeam: seam, avCorner: CORNER_ON });
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 avRoomBox;\nuniform float avSeam[6];\nuniform float avCorner;')
          .replace('#include <opaque_fragment>', CORNER_SHADE_GLSL);
      });
      const mesh = new THREE.Mesh(tintedPlane(id), material);
      mesh.name = `surface:${id}`;
      mesh.userData.surfaceId = id;
      this.group.add(mesh);
      this.surfaces.set(id, { id, mesh, opacity: new Spring(1, fadeSpring), tiles: [], tileSource: null, shownFrame: 0, fps: SURFACE.defaultFps });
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
    this.roomBox.value.set(width / 2, height, depth / 2);
    setShadowRoom(width, depth);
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
    const used = new Set<string>();
    for (const [id, seam] of this.seams) seam.value = SEAM_ORDER.map((other) => (other === id || this.isRemoved(other) ? 0 : 1));
    for (const s of this.surfaces.values()) {
      const look = surfaceLook(this.looks, s.id);
      const m = s.mesh.material;
      m.color.set(look.color ?? 0xffffff);
      if (look.texture) used.add(sourceKey(look));
      const source = look.texture ? this.source(look) : null;
      const hadMap = !!m.map;
      if (source !== s.tileSource) {
        for (const t of s.tiles) t.dispose();
        s.tiles = source ? source.frames.map((f) => f.clone()) : [];
        s.tileSource = source;
        s.shownFrame = 0;
      }
      if (source) for (const t of s.tiles) this.tile(t, s.id, look, source.aspect);
      s.fps = look.fps ?? SURFACE.defaultFps;
      m.map = s.tiles[s.shownFrame] ?? null;
      if (hadMap !== !!m.map) m.needsUpdate = true;
    }
    // Frames nobody shows any more (another picture, another frame count) leave the GPU.
    for (const [key, src] of this.loaded) {
      if (used.has(key)) continue;
      for (const f of src.frames) f.dispose();
      this.loaded.delete(key);
      this.sources.delete(key);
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
  private source(look: SurfaceLook): TileSource | null {
    const key = sourceKey(look);
    const ready = this.loaded.get(key);
    if (ready) return ready;
    if (!this.sources.has(key)) {
      const load: Promise<TileSource | null> = this.load(look.texture!, look.pixelArt, Math.max(1, look.frames ?? 1), !!look.vertical).then((src) => {
        if (!src) return src;
        // Dropped meanwhile (the editor moved on to another picture or frame count), or closed.
        if (this.disposed || this.sources.get(key) !== load) {
          for (const f of src.frames) f.dispose();
          return null;
        }
        this.loaded.set(key, src);
        this.paint();
        return src;
      });
      this.sources.set(key, load);
    }
    return null;
  }

  private async load(assetId: string, pixelArt: boolean, count: number, vertical: boolean): Promise<TileSource | null> {
    const blob = await this.assets.getBlob(assetId);
    if (!blob) {
      this.waiting.add(assetId);
      return null;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const gif = isGif(bytes) ? await decodeGifAsync(bytes) : null;
    if (gif) {
      const size = frameSize(gif.width, gif.height, gif.frames.length);
      const full = document.createElement('canvas');
      full.width = gif.width;
      full.height = gif.height;
      const ctx = full.getContext('2d')!;
      const frames = gif.frames.map((rgba) => {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), gif.width, gif.height), 0, 0);
        return this.frameTexture(full, { x: 0, y: 0, w: gif.width, h: gif.height }, size, pixelArt);
      });
      return { frames, aspect: gif.height / gif.width, delays: gif.delays };
    }
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(blob);
    } catch {
      return null; // undecodable: the surface keeps its colour
    }
    // A sheet is cut into equal frames, side by side or top to bottom. Big photos are scaled
    // down: a tiled floor never needs more, and memory stays small.
    const w = vertical ? bitmap.width : bitmap.width / count;
    const h = vertical ? bitmap.height / count : bitmap.height;
    const size = frameSize(w, h, count);
    const frames: THREE.Texture[] = [];
    for (let i = 0; i < count; i++) {
      frames.push(this.frameTexture(bitmap, { x: vertical ? 0 : i * w, y: vertical ? i * h : 0, w, h }, size, pixelArt));
    }
    bitmap.close();
    return { frames, aspect: h / w, delays: null };
  }

  /** One frame (the `from` part of the picture) on its own canvas of `size`, set up for tiling. */
  private frameTexture(src: CanvasImageSource, from: { x: number; y: number; w: number; h: number }, size: { w: number; h: number }, pixelArt: boolean): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = !pixelArt;
    ctx.drawImage(src, from.x, from.y, from.w, from.h, 0, 0, size.w, size.h);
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
    return texture;
  }

  private layoutWall(id: WallId): void {
    const f = wallFrame(id, this.dims);
    const mesh = this.surfaces.get(id)!.mesh;
    mesh.scale.set(f.length, this.dims.height, 1);
    mesh.position.set(f.origin.x, this.dims.height / 2, f.origin.z);
    // Plane faces +z by default; turn it to face the room (its normal).
    mesh.rotation.set(0, Math.atan2(f.normal.x, f.normal.z), 0);
  }

  /** Eases every surface towards its target opacity and plays animated pictures. */
  update(dt: number): void {
    this.clock += dt;
    for (const s of this.surfaces.values()) {
      if (s.tiles.length > 1 && s.tileSource) {
        const d = s.tileSource.delays;
        // A GIF (delays) or a sheet of frames; either can be held on its first frame in «Настройки графики».
        const plays = graphicsPref(d ? 'animGifs' : 'animSheets');
        const frame = !plays ? 0 : d ? frameAt(d, this.clock) : Math.floor(this.clock * s.fps) % s.tiles.length;
        if (frame !== s.shownFrame) {
          s.shownFrame = frame;
          s.mesh.material.map = s.tiles[frame]!;
        }
      }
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
      for (const t of s.tiles) t.dispose();
      s.mesh.material.alphaMap?.dispose();
      s.mesh.material.dispose();
    }
    for (const src of this.loaded.values()) for (const f of src.frames) f.dispose();
  }
}

/** Read at every draw, so the switch works at once. */
const CORNER_ON = {
  get value() {
    return graphicsPref('corners') ? CORNER_SHADE.strength : 0;
  },
};

/**
 * Size of one frame on the GPU: no bigger than a still picture, and all frames of an animation
 * together within the pixel budget.
 */
function frameSize(w: number, h: number, count: number): { w: number; h: number } {
  // «Качество текстур» may ask for smaller pictures than SURFACE.textureMaxSide.
  const maxSide = Math.min(SURFACE.textureMaxSide, textureLimits().surface);
  const k = Math.min(1, maxSide / Math.max(w, h), Math.sqrt(SURFACE.animationPixelBudget / count / (w * h)));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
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

import * as THREE from 'three';
import { RENDER, SURFACE } from '../../config/render';
import { CELL, partCorners, shapeOf, type Rect, type WallPart } from '../../model/roomShape';
import { isRemoved, surfaceLook } from '../../model/subspace';
import { partFrame, surfaceFrame } from '../../model/walls';
import type { AssetStore } from '../../storage/AssetStore';
import type { RoomDimensions, RoomSurfaces, SurfaceId, SurfaceLook, WallId } from '../../types/subspace';
import { WALL_IDS } from '../../types/subspace';
import { Spring } from '../../ui/motion/spring';
import { fadeSpring } from '../../ui/motion/tokens';
import { withAmbience } from '../ambience/lightingChunk';
import { graphicsPref, textureLimits } from '../graphics';
import { decodeGifAsync, frameAt, isGif } from '../rendering/gif';
import { CORNER_SHADE, cornerMap } from './cornerMap';
import { isRectangular, setRoomMask } from './roomMask';
import { WindowHoles, type WindowShape } from './windowHoles';

/** The name of one drawn surface: the side for its first part ('north'), 'north#2' for the third. */
export function surfaceKey(id: SurfaceId, part = 0): string {
  return part ? `${id}#${part}` : id;
}

/** How a surface works out its «Затенение углов»: 0 the room's box, 1 its own wall part, 2 the floor's shade map. */
const ShadeMode = { Box: 0, Part: 1, Map: 2 } as const;
type ShadeMode = (typeof ShadeMode)[keyof typeof ShadeMode];

interface ShadeUniforms {
  avShadeMode: { value: ShadeMode };
  avBoxMin: { value: THREE.Vector3 };
  avBoxMax: { value: THREE.Vector3 };
  /** Box: the six planes in SEAM_ORDER. Part: left end, right end, floor, ceiling. 1 = a seam is there. */
  avSeam: { value: number[] };
  avPartOrigin: { value: THREE.Vector3 };
  avPartRight: { value: THREE.Vector3 };
  /** Length and height of the wall part. */
  avPartSize: { value: THREE.Vector2 };
  avShadeMap: { value: THREE.Texture };
  /** minX, minZ, sizeX, sizeZ of the shade map. */
  avShadeRect: { value: THREE.Vector4 };
}

export interface Surface {
  key: string;
  /** Which surface it is: the floor, the ceiling, or the side of the wall it belongs to. */
  id: SurfaceId;
  /** Which part of its side (walls of a room drawn from cells); 0 for the floor and the ceiling. */
  part: number;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  opacity: Spring;
  /** The picture's frames as this surface tiles them (its own clones), and which one shows. */
  tiles: THREE.Texture[];
  tileSource: TileSource | null;
  shownFrame: number;
  fps: number;
  shade: ShadeUniforms;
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

/** The six planes a seam can meet in a box room, in the order of `avSeam`: walls west, east, north, south, then floor and ceiling. */
const SEAM_ORDER: readonly SurfaceId[] = ['west', 'east', 'north', 'south', 'floor', 'ceiling'];

const SHADE_PARS = /* glsl */ `
uniform float avShadeMode;
uniform vec3 avBoxMin;
uniform vec3 avBoxMax;
uniform float avSeam[6];
uniform vec3 avPartOrigin;
uniform vec3 avPartRight;
uniform vec2 avPartSize;
uniform sampler2D avShadeMap;
uniform vec4 avShadeRect;
uniform float avCorner;`;

/**
 * «Затенение углов»: a soft shade on a surface where it meets another, darker still in a corner
 * where two meet. Measured in the world: a box room (or the floor of one) by its box, a wall part by
 * its own ends, floor and ceiling and their seams, the floor of a room drawn from cells by a map of
 * its walls. A taken-away surface leaves no seam; the outer corner of a jut has none either.
 */
const CORNER_SHADE_GLSL = /* glsl */ `
if (avCorner > 0.0) {
  vec3 q = vAvWorld;
  float shade = 1.0;
  if (avShadeMode > 1.5) {
    float m = texture2D(avShadeMap, (q.xz - avShadeRect.xy) / avShadeRect.zw).r;
    shade = 1.0 - (1.0 - m) * (avCorner / ${CORNER_SHADE.strength.toFixed(2)});
  } else {
    float dd[6];
    if (avShadeMode > 0.5) {
      float along = dot(q - avPartOrigin, avPartRight);
      dd[0] = along + 0.5 * avPartSize.x;
      dd[1] = 0.5 * avPartSize.x - along;
      dd[2] = q.y;
      dd[3] = avPartSize.y - q.y;
      dd[4] = 1000.0;
      dd[5] = 1000.0;
    } else {
      dd[0] = q.x - avBoxMin.x;
      dd[1] = avBoxMax.x - q.x;
      dd[2] = q.z - avBoxMin.z;
      dd[3] = avBoxMax.z - q.z;
      dd[4] = q.y;
      dd[5] = avBoxMax.y - q.y;
    }
    for (int i = 0; i < 6; i++) {
      float f = 1.0 - smoothstep(0.0, ${CORNER_SHADE.reach.toFixed(2)}, max(dd[i], 0.0));
      shade *= 1.0 - avCorner * avSeam[i] * f * f;
    }
  }
  outgoingLight *= shade;
}
#include <opaque_fragment>`;

/** Stands in for the shade map on surfaces that do not use one. */
const NO_MAP = (() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})();

/**
 * The room: floor, ceiling and its walls — nothing else. A room drawn from cells has a wall mesh
 * for every stretch of its outline (see `model/roomShape.ts`), each of them looking like the wall
 * of its side. Each surface is its own mesh with its own material so the camera can fade exactly
 * the ones in the way. Near-white by default; the editors can paint any side a colour or lay a
 * picture on it in tiles, take the ceiling or walls away, and cut windows into any surface.
 */
export class RoomView {
  readonly group = new THREE.Group();
  /** By `surfaceKey`. */
  readonly surfaces = new Map<string, Surface>();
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
  private readonly holeKeys = new Map<string, string>();
  private clock = 0;
  /** The floor's shade map (rooms drawn from cells that are no rectangle), shared by floor and ceiling. */
  private readonly shadeMap: { value: THREE.Texture } = { value: NO_MAP };
  private readonly shadeRect = { value: new THREE.Vector4(0, 0, 1, 1) };
  private shadeMapKey = '';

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
    for (const id of ['floor', 'ceiling'] as const) this.addSurface(id, 0, new THREE.BufferGeometry());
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

  /** The surface a poster hangs on (its wall's part), or its side's first part if that part is gone. */
  surfaceOf(id: SurfaceId, part = 0): Surface | undefined {
    return this.surfaces.get(surfaceKey(id, part)) ?? this.surfaces.get(id);
  }

  /** The way into the room from a surface: its room side (up from the floor, down from the ceiling, a wall part's inside). */
  normalOf(s: Surface): { x: number; y: number; z: number } {
    if (s.id === 'floor') return { x: 0, y: 1, z: 0 };
    if (s.id === 'ceiling') return { x: 0, y: -1, z: 0 };
    const p = shapeOf(this.dims).parts[s.id][s.part];
    return p ? partFrame(p).normal : { x: 0, y: 0, z: 0 };
  }

  /** How visible a surface is now (posters fade together with their surface). */
  opacityOf(id: SurfaceId, part = 0): number {
    return this.surfaceOf(id, part)?.mesh.material.opacity ?? 1;
  }

  setWindows(windows: WindowShape[]): void {
    this.windows = windows;
    this.cutHoles();
  }

  /** Repaints the hole mask of every surface whose windows changed. */
  private cutHoles(): void {
    if (this.disposed) return;
    for (const s of this.surfaces.values()) {
      const key = this.holes.key(s.id, s.part, this.dims, this.windows);
      if (key === (this.holeKeys.get(s.key) ?? '')) continue;
      this.holeKeys.set(s.key, key);
      const m = s.mesh.material;
      const old = m.alphaMap;
      m.alphaMap = this.holes.paint(s.id, s.part, this.dims, this.windows);
      old?.dispose();
      if (!!old !== !!m.alphaMap) m.needsUpdate = true;
    }
  }

  private addSurface(id: SurfaceId, part: number, geometry: THREE.BufferGeometry): Surface {
    const key = surfaceKey(id, part);
    // Dithered: the soft shade of «Затенение углов» on a plain white wall would show 8-bit bands.
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, transparent: true, dithering: true });
    const shade: ShadeUniforms = {
      avShadeMode: { value: ShadeMode.Box },
      avBoxMin: { value: new THREE.Vector3() },
      avBoxMax: { value: new THREE.Vector3() },
      avSeam: { value: [0, 0, 0, 0, 0, 0] },
      avPartOrigin: { value: new THREE.Vector3() },
      avPartRight: { value: new THREE.Vector3(1, 0, 0) },
      avPartSize: { value: new THREE.Vector2(1, 1) },
      avShadeMap: id === 'floor' || id === 'ceiling' ? this.shadeMap : { value: NO_MAP },
      avShadeRect: this.shadeRect,
    };
    withAmbience(material, (shader) => {
      cutWindows(shader);
      Object.assign(shader.uniforms, shade, { avCorner: CORNER_ON });
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${SHADE_PARS}`).replace('#include <opaque_fragment>', CORNER_SHADE_GLSL);
    }, id === 'floor' ? 'floor' : id === 'ceiling' ? undefined : 'wall');
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `surface:${key}`;
    mesh.userData.surfaceId = id;
    mesh.userData.part = part;
    this.group.add(mesh);
    const s: Surface = { key, id, part, mesh, opacity: new Spring(1, fadeSpring), tiles: [], tileSource: null, shownFrame: 0, fps: SURFACE.defaultFps, shade };
    this.surfaces.set(key, s);
    return s;
  }

  private dropSurface(s: Surface): void {
    s.mesh.removeFromParent();
    s.mesh.geometry.dispose();
    for (const t of s.tiles) t.dispose();
    s.mesh.material.alphaMap?.dispose();
    s.mesh.material.dispose();
    this.surfaces.delete(s.key);
    this.holeKeys.delete(s.key);
  }

  private layout(): void {
    const { height } = this.dims;
    const shape = shapeOf(this.dims);
    setRoomMask(this.dims);
    // Floor and ceiling: the room's cells (one rectangle in a plain room), mapped like one plane
    // over the surface frame, so pictures and window holes line up as they always did.
    const floor = this.surfaces.get('floor')!;
    floor.mesh.geometry.dispose();
    floor.mesh.geometry = flatGeometry('floor', shape.rects, this.dims);
    const ceiling = this.surfaces.get('ceiling')!;
    ceiling.mesh.geometry.dispose();
    ceiling.mesh.geometry = flatGeometry('ceiling', shape.rects, this.dims);
    const box = shape.box;
    for (const s of [floor, ceiling]) {
      s.shade.avBoxMin.value.set(box.minX, 0, box.minZ);
      s.shade.avBoxMax.value.set(box.maxX, height, box.maxZ);
    }
    // Walls: one mesh per part; parts that are gone leave, new ones come.
    const keep = new Set<string>();
    for (const side of WALL_IDS) {
      for (const p of shape.parts[side]) {
        const key = surfaceKey(side, p.index);
        keep.add(key);
        const s = this.surfaces.get(key) ?? this.addSurface(side, p.index, wallGeometry(side));
        this.layoutWall(s, p);
        // A wall inside the room's bounding box (a cut-out corner's, a hole's, a maze's) is a wall only
        // from the room's side: from behind it is not drawn and nothing can be clicked or put on it
        // there (raycasts skip a front-only face from behind). The outer walls stay as they always were.
        const side2 = isInnerPart(p, box) ? THREE.FrontSide : THREE.DoubleSide;
        if (s.mesh.material.side !== side2) {
          s.mesh.material.side = side2;
          s.mesh.material.needsUpdate = true;
        }
      }
    }
    for (const s of [...this.surfaces.values()]) if (s.id !== 'floor' && s.id !== 'ceiling' && !keep.has(s.key)) this.dropSurface(s);
    this.paint();
    this.cutHoles();
  }

  /** Seams for «Затенение углов», colours and pictures of every surface, with the tiles sized to the current room. */
  private paint(): void {
    this.shadeSeams();
    const used = new Set<string>();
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
      if (source) for (const t of s.tiles) this.tile(t, s, look, source.aspect);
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

  /** Where each surface has seams with the others, after what was taken away. */
  private shadeSeams(): void {
    const shape = shapeOf(this.dims);
    const removed = (id: SurfaceId) => this.isRemoved(id);
    const plain = isRectangular(this.dims);
    for (const s of this.surfaces.values()) {
      if (s.id === 'floor' || s.id === 'ceiling') {
        s.shade.avShadeMode.value = plain ? ShadeMode.Box : ShadeMode.Map;
        s.shade.avSeam.value = SEAM_ORDER.map((other) => (other === s.id || removed(other) ? 0 : 1));
        continue;
      }
      const p = shape.parts[s.id][s.part];
      if (!p) continue;
      const c = partCorners(shape, p);
      s.shade.avShadeMode.value = ShadeMode.Part;
      s.shade.avSeam.value = [c.left && !removed(c.left) ? 1 : 0, c.right && !removed(c.right) ? 1 : 0, 1, removed('ceiling') ? 0 : 1, 0, 0];
    }
    if (plain) return;
    const key = `${shape.cells?.join(',')}|${WALL_IDS.filter(removed).join(',')}`;
    if (key === this.shadeMapKey) return;
    this.shadeMapKey = key;
    const map = cornerMap(shape, (side: WallId) => removed(side));
    const tex = new THREE.DataTexture(map.data, map.width, map.height, THREE.RedFormat, THREE.UnsignedByteType);
    tex.unpackAlignment = 1;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    if (this.shadeMap.value !== NO_MAP) this.shadeMap.value.dispose();
    this.shadeMap.value = tex;
    this.shadeRect.value.set(...map.rect);
  }

  /**
   * Tiles of a picture. In a room drawn from cells a tile is 12 m / `repeat` wide whatever the
   * room's size (12 m is the usual room, which looks as it always did), and every surface starts its
   * pattern where the usual room's walls stand, so a picture runs on unbroken over the parts of a
   * wall and stays put when cells come and go. A room made before the grid tiles as it always did:
   * across its width (or an own-look wall's length) divided by `repeat`.
   */
  private tile(tex: THREE.Texture, s: Surface, look: SurfaceLook, aspect: number): void {
    const { width, depth, height } = this.dims;
    const flat = s.id === 'floor' || s.id === 'ceiling';
    const shape = shapeOf(this.dims);
    if (shape.legacy) {
      const across = flat ? width : surfaceFrame(s.id, this.dims, s.part).length;
      const up = flat ? depth : height;
      const reference = flat || !this.looks.wallOverrides[s.id as WallId] ? width : across;
      const tileW = reference / Math.max(1, look.repeat);
      tex.repeat.set(across / tileW, up / (tileW * aspect));
      tex.offset.set(0, 0);
      return;
    }
    const usualHalf = CELL;
    const tileW = (2 * CELL) / Math.max(1, look.repeat);
    const tileH = tileW * aspect;
    const fract = (v: number) => v - Math.floor(v);
    if (flat) {
      const f = surfaceFrame(s.id, this.dims);
      tex.repeat.set(f.length / tileW, f.height / tileH);
      tex.offset.set(-fract((f.length / 2 - usualHalf) / tileW), -fract((f.height / 2 - usualHalf) / tileH));
      return;
    }
    const p = shape.parts[s.id as WallId][s.part]!;
    const f = partFrame(p);
    // Along the wall's own right: where its left end is, measured like the usual room's walls (which start at -6).
    const leftEnd = f.origin.x * f.right.x + f.origin.z * f.right.z - f.length / 2;
    tex.repeat.set(f.length / tileW, height / tileH);
    tex.offset.set(fract((leftEnd + usualHalf) / tileW), 0);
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

  private layoutWall(s: Surface, p: WallPart): void {
    const f = partFrame(p);
    const { height } = this.dims;
    s.mesh.scale.set(f.length, height, 1);
    s.mesh.position.set(f.origin.x, height / 2, f.origin.z);
    // Plane faces +z by default; turn it to face the room (its normal).
    s.mesh.rotation.set(0, Math.atan2(f.normal.x, f.normal.z), 0);
    s.shade.avPartOrigin.value.set(f.origin.x, 0, f.origin.z);
    s.shade.avPartRight.value.set(f.right.x, 0, f.right.z);
    s.shade.avPartSize.value.set(f.length, height);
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
    for (const s of [...this.surfaces.values()]) this.dropSurface(s);
    if (this.shadeMap.value !== NO_MAP) this.shadeMap.value.dispose();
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

/** A wall part not on the bounding box's edge: inside the room's box, with the void (not the outside) behind it. */
function isInnerPart(p: WallPart, box: Rect): boolean {
  switch (p.side) {
    case 'north':
      return p.line > box.minZ;
    case 'south':
      return p.line < box.maxZ;
    case 'west':
      return p.line > box.minX;
    case 'east':
      return p.line < box.maxX;
  }
}

/** A unit plane with a soft foot shade, the wall tone of its side. */
function wallGeometry(id: WallId): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(1, 1);
  const base = new THREE.Color(RENDER.surfaceTones[id]);
  const foot = base.clone().multiplyScalar(RENDER.wallFootShade);
  // Vertex order of PlaneGeometry(1,1): top-left, top-right, bottom-left, bottom-right.
  // THREE.Color already stores hex colours in linear working space, as vertex colours expect.
  const colors = [base, base, foot, foot].flatMap((c) => [c.r, c.g, c.b]);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

/**
 * The floor or the ceiling over the room's rectangles, in world coordinates. Its picture and hole
 * coordinates are those of one plane spanning the surface frame (see `surfaceFrame`): u runs from
 * its west end, v towards the north on the floor and the south on the ceiling.
 */
function flatGeometry(id: 'floor' | 'ceiling', rects: readonly Rect[], room: RoomDimensions): THREE.BufferGeometry {
  const f = surfaceFrame(id, room);
  const y = id === 'floor' ? 0 : room.height;
  const tone = new THREE.Color(RENDER.surfaceTones[id]);
  const position: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const u = (x: number) => x / f.length + 0.5;
  const v = (z: number) => (id === 'floor' ? -z : z) / f.height + 0.5;
  for (const r of rects) {
    const base = position.length / 3;
    for (const [x, z] of [
      [r.minX, r.minZ],
      [r.maxX, r.minZ],
      [r.minX, r.maxZ],
      [r.maxX, r.maxZ],
    ] as const) {
      position.push(x, y, z);
      uv.push(u(x), v(z));
      color.push(tone.r, tone.g, tone.b);
    }
    index.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(rects.flatMap(() => [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]).map((n, i) => (id === 'ceiling' && i % 3 === 1 ? -n : n)), 3));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

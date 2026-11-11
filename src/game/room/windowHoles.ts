import * as THREE from 'three';
import { surfaceFrame } from '../../model/walls';
import type { AssetStore } from '../../storage/AssetStore';
import type { RoomDimensions, SubspaceObject, SurfaceId } from '../../types/subspace';
import { loadImageCanvas } from './imageCanvas';

/** Resolution of a surface's hole mask: this many pixels per metre, the longer side at most `maxSide`. */
const HOLES = { pxPerMetre: 128, maxSide: 2048, maskMaxSide: 1024 } as const;
/** Anything this opaque counts as "no transparency" when telling alpha masks from black-and-white ones. */
const OPAQUE = 250;

/** One window as its surface sees it: surface-local centre and size in metres, turn and mirror. */
export interface WindowShape {
  wallId: SurfaceId;
  /** The part of its wall (0 on the floor, the ceiling and a plain room's walls). */
  part: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, clockwise as seen from inside the room (like the object's own turn). */
  rotation: number;
  /** What it turns around, in its frame (0,0 bottom-left); the centre for older windows. */
  pivot: { x: number; y: number };
  flipX: boolean;
  mask: string | null;
  invert: boolean;
  pixelArt: boolean;
}

/** The windows of a room: visible wall objects that cut a hole (in a wall, the floor or the ceiling). */
export function windowShapes(objects: readonly SubspaceObject[]): WindowShape[] {
  const out: WindowShape[] = [];
  for (const o of objects) {
    if (o.kind !== 'wall' || !o.cutout || !o.visible) continue;
    out.push({
      wallId: o.wallId,
      part: o.part ?? 0,
      x: o.local.x,
      y: o.local.y,
      w: o.size.w * o.scale,
      h: o.size.h * o.scale,
      rotation: o.rotation,
      pivot: o.pivot ?? { x: 0.5, y: 0.5 },
      flipX: o.flipX,
      mask: o.cutout.mask,
      invert: o.cutout.invert,
      pixelArt: o.sprite.pixelArt,
    });
  }
  return out;
}

/**
 * How open each pixel of a mask makes the wall, 0..255. A picture with transparency opens the wall
 * where it is transparent; a picture without any opens it where it is dark. `invert` swaps both.
 */
export function holeAlpha(rgba: Uint8ClampedArray, invert: boolean): Uint8ClampedArray {
  const n = rgba.length / 4;
  let hasAlpha = false;
  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3]! < OPAQUE) {
      hasAlpha = true;
      break;
    }
  }
  const out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const solid = hasAlpha ? rgba[p + 3]! : 0.2126 * rgba[p]! + 0.7152 * rgba[p + 1]! + 0.0722 * rgba[p + 2]!;
    out[i] = invert ? solid : 255 - solid;
  }
  return out;
}

/** The mask turned into "hole paint": black where the wall opens, clear where it stays. */
function holePaint(mask: HTMLCanvasElement, invert: boolean): HTMLCanvasElement {
  const ctx = mask.getContext('2d')!;
  const img = ctx.getImageData(0, 0, mask.width, mask.height);
  const open = holeAlpha(img.data, invert);
  for (let i = 0; i < open.length; i++) {
    const p = i * 4;
    img.data[p] = img.data[p + 1] = img.data[p + 2] = 0;
    img.data[p + 3] = open[i]!;
  }
  const out = document.createElement('canvas');
  out.width = mask.width;
  out.height = mask.height;
  out.getContext('2d')!.putImageData(img, 0, 0);
  return out;
}

/**
 * Paints each surface's hole mask (white = solid, black = open) from the windows on it. Masks are
 * pictures that may still be on their way; `onReady` asks for a repaint once one arrives.
 */
export class WindowHoles {
  private readonly paints = new Map<string, HTMLCanvasElement | null>();
  private readonly loading = new Set<string>();
  /** Masks not here yet, by asset id; retried when they arrive. */
  private readonly waiting = new Set<string>();
  private readonly unsubscribe: () => void;
  private disposed = false;

  constructor(
    private readonly assets: AssetStore,
    private readonly onReady: () => void,
  ) {
    this.unsubscribe = assets.events.on('added', (id) => {
      if (!this.waiting.delete(id)) return;
      for (const key of [...this.paints.keys()]) if (key.startsWith(id)) this.paints.delete(key);
      this.onReady();
    });
  }

  /** Changes whenever what `paint` would draw changes: the windows, the room, masks arriving. */
  key(wall: SurfaceId, part: number, dims: RoomDimensions, shapes: readonly WindowShape[]): string {
    const mine = shapes.filter((s) => s.wallId === wall && s.part === part);
    if (!mine.length) return '';
    const ready = mine.map((s) => (s.mask ? this.paints.has(maskKey(s)) : true));
    return JSON.stringify([dims, mine, ready]);
  }

  /** The hole mask of a surface (a wall's part), or null when it has no windows. */
  paint(wall: SurfaceId, part: number, dims: RoomDimensions, shapes: readonly WindowShape[]): THREE.Texture | null {
    const mine = shapes.filter((s) => s.wallId === wall && s.part === part);
    if (!mine.length) return null;
    const { length, height, bottom } = surfaceFrame(wall, dims, part);
    const ppm = Math.min(HOLES.pxPerMetre, HOLES.maxSide / Math.max(length, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(length * ppm));
    canvas.height = Math.max(1, Math.round(height * ppm));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const s of mine) {
      const hole = s.mask ? this.hole(s) : null;
      if (s.mask && !hole) continue; // the mask is on its way: the surface stays closed until then
      const w = s.w * ppm;
      const h = s.h * ppm;
      ctx.save();
      // The canvas is the surface seen from inside: x from its left end, y down from the top.
      // Turned around the pivot, then back to the centre to draw.
      const ox = (s.pivot.x - 0.5) * w;
      const oy = (s.pivot.y - 0.5) * h;
      ctx.translate((s.x + length / 2) * ppm + ox, (bottom + height - s.y) * ppm - oy);
      ctx.rotate((s.rotation * Math.PI) / 180);
      ctx.translate(-ox, oy);
      ctx.scale(s.flipX ? -1 : 1, 1);
      if (hole) {
        ctx.imageSmoothingEnabled = !s.pixelArt;
        ctx.drawImage(hole, -w / 2, -h / 2, w, h);
      } else {
        ctx.fillStyle = '#000000';
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
      ctx.restore();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  /** The hole paint of a window's mask; null while it loads or if it can't be read. */
  private hole(s: WindowShape): HTMLCanvasElement | null {
    const key = maskKey(s);
    if (this.paints.has(key)) return this.paints.get(key)!;
    if (!this.loading.has(key)) {
      this.loading.add(key);
      void loadImageCanvas(this.assets, s.mask!, HOLES.maskMaxSide, !s.pixelArt).then((canvas) => {
        this.loading.delete(key);
        if (this.disposed) return;
        if (canvas === 'missing') {
          this.waiting.add(s.mask!);
          return;
        }
        // An unreadable mask opens nothing rather than the whole frame.
        this.paints.set(key, canvas ? holePaint(canvas, s.invert) : null);
        this.onReady();
      });
    }
    return null;
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
  }
}

function maskKey(s: WindowShape): string {
  return `${s.mask}:${s.invert ? 'i' : 'n'}:${s.pixelArt ? 'p' : 's'}`;
}

import { partDistance, type RoomShape, type WallPart } from '../../model/roomShape';
import type { WallId } from '../../types/subspace';

/** «Затенение углов»: how dark a seam gets right at it, and how far (m) the shade reaches. */
export const CORNER_SHADE = { strength: 0.3, reach: 0.55 } as const;

/** Pixels per metre of the floor's shade map, and its longest side. */
const MAP = { pxPerMetre: 16, maxSide: 1024 } as const;

export interface CornerMap {
  /** One byte per pixel, rows from minZ to maxZ, columns from minX to maxX: 255 = no shade. */
  data: Uint8Array;
  width: number;
  height: number;
  /** World rectangle the map covers: minX, minZ, sizeX, sizeZ. */
  rect: [number, number, number, number];
}

/** How much a seam darkens at `d` metres from it (1 = not at all), at full strength. */
export function seamFactor(d: number): number {
  const t = Math.min(1, Math.max(0, d / CORNER_SHADE.reach));
  // 1 - smoothstep(0, reach, d), as the wall shader has it.
  const f = 1 - t * t * (3 - 2 * t);
  return 1 - CORNER_SHADE.strength * f * f;
}

/**
 * The shade of the floor (and the ceiling) along the walls of a room drawn from cells, where a
 * single box no longer says where the seams are: every standing wall part darkens a strip of the
 * floor along it, and where two strips cross (an inside corner) the shade multiplies, as in a box.
 */
export function cornerMap(shape: RoomShape, removed: (side: WallId) => boolean): CornerMap {
  const { box } = shape;
  const sx = box.maxX - box.minX;
  const sz = box.maxZ - box.minZ;
  const ppm = Math.min(MAP.pxPerMetre, MAP.maxSide / Math.max(sx, sz));
  const width = Math.max(1, Math.round(sx * ppm));
  const height = Math.max(1, Math.round(sz * ppm));
  const shade = new Float32Array(width * height).fill(1);
  const reach = CORNER_SHADE.reach;
  const sides: WallId[] = ['north', 'south', 'east', 'west'];
  for (const side of sides) {
    if (removed(side)) continue;
    for (const p of shape.parts[side]) darken(shade, width, height, box.minX, box.minZ, sx / width, sz / height, p, reach);
  }
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = Math.round(shade[i]! * 255);
  return { data, width, height, rect: [box.minX, box.minZ, sx, sz] };
}

function darken(shade: Float32Array, w: number, h: number, x0: number, z0: number, px: number, pz: number, p: WallPart, reach: number): void {
  const ns = p.side === 'north' || p.side === 'south';
  // The strip the part can shade, in world units, then in pixels.
  const minX = (ns ? p.from : p.line) - reach;
  const maxX = (ns ? p.to : p.line) + reach;
  const minZ = (ns ? p.line : p.from) - reach;
  const maxZ = (ns ? p.line : p.to) + reach;
  const i0 = Math.max(0, Math.floor((minX - x0) / px));
  const i1 = Math.min(w - 1, Math.ceil((maxX - x0) / px));
  const j0 = Math.max(0, Math.floor((minZ - z0) / pz));
  const j1 = Math.min(h - 1, Math.ceil((maxZ - z0) / pz));
  for (let j = j0; j <= j1; j++) {
    const z = z0 + (j + 0.5) * pz;
    for (let i = i0; i <= i1; i++) {
      const x = x0 + (i + 0.5) * px;
      const d = partDistance(p, x, z);
      if (d < reach) shade[j * w + i] = shade[j * w + i]! * seamFactor(d);
    }
  }
}

import * as THREE from 'three';
import { shapeOf, type Rect } from '../../model/roomShape';
import { WALL_IDS, type WallId } from '../../types/subspace';
import type { RoomDimensions } from '../../types/subspace';
import { editorColors } from './editorColors';
import { editorGrid, snapToStep } from './editorGrid';
import { labelTexture } from './CoordMarkers';

/** Every fifth line (and the room's axes through 0) is drawn stronger. */
const MAJOR = 5;
/** Dashes: drawn length and gap, metres. */
const DASH = 0.18;
const GAP = 0.12;
/** Wall lines stand this far off the wall, into the room. */
const WALL_LIFT = 0.012;
/** Lifted off the floor just enough not to flicker with its picture. */
const LIFT = 0.012;
const LABEL_H = 0.26;

type Seg = [number, number, number, number];

/** The parts of [from, to] on the line `fixed` (along x when `alongX`) that lie on the room's floor. */
function insideSpans(rects: readonly Rect[], alongX: boolean, fixed: number, from: number, to: number): [number, number][] {
  const spans: [number, number][] = [];
  for (const r of rects) {
    const [lo, hi, a, b] = alongX ? [r.minZ, r.maxZ, r.minX, r.maxX] : [r.minX, r.maxX, r.minZ, r.maxZ];
    if (fixed < lo - 1e-6 || fixed > hi + 1e-6) continue;
    const s = Math.max(a, from);
    const e = Math.min(b, to);
    if (e > s) spans.push([s, e]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], s[1]);
    else out.push([...s]);
  }
  return out;
}

/** The grid's lines in `area` (clipped to the floor), split into minor and major ones, as x0 z0 x1 z1. */
export function gridSegments(room: RoomDimensions, step: number, area?: Rect): { minor: Seg[]; major: Seg[] } {
  const shape = shapeOf(room);
  const b = area ?? shape.box;
  const minor: Seg[] = [];
  const major: Seg[] = [];
  const isMajor = (k: number) => k === 0 || k % MAJOR === 0;
  // Lines of constant x, running along z.
  for (let k = Math.ceil(b.minX / step - 1e-6); k * step <= b.maxX + 1e-6; k++) {
    const x = k * step;
    for (const [s, e] of insideSpans(shape.rects, false, x, b.minZ, b.maxZ)) (isMajor(k) ? major : minor).push([x, s, x, e]);
  }
  // Lines of constant z, running along x.
  for (let k = Math.ceil(b.minZ / step - 1e-6); k * step <= b.maxZ + 1e-6; k++) {
    const z = k * step;
    for (const [s, e] of insideSpans(shape.rects, true, z, b.minX, b.maxX)) (isMajor(k) ? major : minor).push([s, z, e, z]);
  }
  return { minor, major };
}

/** The wall grid as x0 y0 z0 x1 y1 z1: upright lines every `step` along each wall part and level ones every `step` up. */
export function wallSegments(room: RoomDimensions, step: number): { side: WallId; index: number; minor: number[][]; major: number[][] }[] {
  const shape = shapeOf(room);
  const out: { side: WallId; index: number; minor: number[][]; major: number[][] }[] = [];
  const isMajor = (k: number) => k === 0 || k % MAJOR === 0;
  for (const side of WALL_IDS) {
    // Which way is into the room from this side.
    const d = side === 'north' || side === 'west' ? WALL_LIFT : -WALL_LIFT;
    const alongZ = side === 'east' || side === 'west';
    for (const p of shape.parts[side]) {
      const minor: number[][] = [];
      const major: number[][] = [];
      const at = p.line + d;
      const pt = (a: number, y: number) => (alongZ ? [at, y, a] : [a, y, at]);
      for (let k = Math.ceil(p.from / step - 1e-6); k * step <= p.to + 1e-6; k++) {
        const a = k * step;
        (isMajor(k) ? major : minor).push([...pt(a, 0), ...pt(a, room.height)]);
      }
      for (let k = 0; k * step <= room.height + 1e-6; k++) {
        const y = k * step;
        (isMajor(k) ? major : minor).push([...pt(p.from, y), ...pt(p.to, y)]);
      }
      out.push({ side, index: p.index, minor, major });
    }
  }
  return out;
}

/** «x 2.4  z -1.3», the way the editor's fields write them. */
export function cursorText(x: number, z: number): string {
  const f = (v: number) => {
    const r = Math.round(v * 10) / 10;
    return (Object.is(r, -0) ? 0 : r).toFixed(1).replace(/\.0$/, '');
  };
  return `x ${f(x)}  z ${f(z)}`;
}

function dashed(segs: number[][], mat: THREE.LineDashedMaterial): THREE.LineSegments {
  const pos = new Float32Array(segs.length * 6);
  segs.forEach((sg, i) => pos.set(sg, i * 6));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const l = new THREE.LineSegments(geo, mat);
  l.computeLineDistances();
  return l;
}

const onFloor = (segs: Seg[], y: number): number[][] => segs.map(([x0, z0, x1, z1]) => [x0, y, z0, x1, y, z1]);

/**
 * The editor's coordinate grid in the room: dashed lines on the floor, on the walls too when asked,
 * and under the cursor a dot with its x and z.
 */
export class GridLayer {
  readonly group = new THREE.Group();
  private floor = new THREE.Group();
  private walls = new THREE.Group();
  private wallParts: { side: WallId; index: number; group: THREE.Group }[] = [];
  private cursor = new THREE.Group();
  private room: RoomDimensions;
  private builtKey = '';
  private cursorKey = '';
  private mats: THREE.LineDashedMaterial[] = [];
  private dotMat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  private dot = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.09, 24), this.dotMat);
  private label: THREE.Sprite | null = null;
  private offs: (() => void)[] = [];

  constructor(room: RoomDimensions) {
    this.room = room;
    this.group.visible = false;
    this.group.add(this.floor, this.walls, this.cursor);
    this.dot.rotation.x = -Math.PI / 2;
    this.cursor.add(this.dot);
    this.cursor.visible = false;
    this.cursor.renderOrder = 1001;
    this.dot.renderOrder = 1001;
    const redraw = () => {
      this.builtKey = '';
      this.cursorKey = '';
    };
    this.offs.push(editorColors.subscribe(redraw), editorGrid.subscribe(redraw));
  }

  setRoom(room: RoomDimensions): void {
    this.room = room;
    this.builtKey = '';
  }

  private color(): number {
    return parseInt(editorColors.get().grid.slice(1), 16);
  }

  private clear(g: THREE.Group): void {
    for (const c of [...g.children]) {
      g.remove(c);
      if (c instanceof THREE.LineSegments) c.geometry.dispose();
    }
  }

  private material(opacity: number, depthTest: boolean): THREE.LineDashedMaterial {
    const m = new THREE.LineDashedMaterial({ color: this.color(), transparent: true, opacity, depthTest, depthWrite: false, dashSize: DASH, gapSize: GAP });
    this.mats.push(m);
    return m;
  }

  private build(): void {
    const step = editorGrid.get().step;
    const wallsOn = editorGrid.get().walls;
    const key = `${JSON.stringify(this.room)}|${step}|${editorColors.get().grid}|${wallsOn}`;
    if (key === this.builtKey) return;
    this.builtKey = key;
    this.clear(this.floor);
    this.clear(this.walls);
    this.wallParts = [];
    for (const m of this.mats) m.dispose();
    this.mats = [];
    const { minor, major } = gridSegments(this.room, step);
    this.floor.add(dashed(onFloor(minor, LIFT), this.material(0.32, true)), dashed(onFloor(major, LIFT), this.material(0.62, true)));
    this.floor.traverse((o) => (o.renderOrder = 999));
    if (wallsOn) {
      const minorMat = this.material(0.32, true);
      const majorMat = this.material(0.62, true);
      for (const w of wallSegments(this.room, step)) {
        const group = new THREE.Group();
        group.add(dashed(w.minor, minorMat), dashed(w.major, majorMat));
        this.walls.add(group);
        this.wallParts.push({ side: w.side, index: w.index, group });
      }
      this.walls.traverse((o) => (o.renderOrder = 999));
    }
  }

  /** Shown or hidden for this frame. `cursor`: the floor spot under the mouse, or null. */
  update(visible: boolean, cursor: { x: number; z: number } | null, wallShown: (side: WallId, index: number) => boolean = () => true): void {
    this.group.visible = visible;
    if (!visible) return;
    this.build();
    const step = editorGrid.get().step;
    // A wall that is faded out or taken away carries no grid.
    for (const w of this.wallParts) w.group.visible = wallShown(w.side, w.index);

    this.cursor.visible = !!cursor;
    if (!cursor) return;
    const snap = editorGrid.get().snap ? step : null;
    const x = snap ? snapToStep(cursor.x, snap) : cursor.x;
    const z = snap ? snapToStep(cursor.z, snap) : cursor.z;
    this.cursor.position.set(x, LIFT + 0.004, z);
    const text = cursorText(x, z);
    const ck = `${text}|${this.builtKey}`;
    if (ck === this.cursorKey) return;
    this.cursorKey = ck;
    const color = this.color();
    this.dotMat.color.setHex(color);
    if (this.label) {
      this.cursor.remove(this.label);
      this.label.material.map?.dispose();
      this.label.material.dispose();
    }
    const { texture, aspect } = labelTexture(text, color);
    const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
    this.label = new THREE.Sprite(mat);
    this.label.scale.set(LABEL_H * aspect, LABEL_H, 1);
    // Beside the dot, so the cursor never covers the numbers.
    this.label.center.set(-0.08, -0.15);
    this.label.renderOrder = 1001;
    this.cursor.add(this.label);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.clear(this.floor);
    this.clear(this.walls);
    for (const m of this.mats) m.dispose();
    this.dot.geometry.dispose();
    this.dotMat.dispose();
    this.label?.material.map?.dispose();
    this.label?.material.dispose();
  }
}

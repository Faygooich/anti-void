import * as THREE from 'three';
import { surfaceFrame, surfacePoint } from '../../model/walls';
import type { RoomDimensions, SurfaceId } from '../../types/subspace';
import { editorColors } from './editorColors';

/** What a marker stands for; each has its own colour so several can be told apart at a glance. */
export type MarkerTone = 'spawn' | 'object' | 'matia' | 'arrival' | 'ghost';

/**
 * A spot the editor points at in the world. `floor`: a point on the floor (x, z); `space`: a point
 * in the air, with a beam down to the floor; `surface`: a surface-local point on a wall, the floor
 * or the ceiling.
 */
export type CoordMarker =
  | { kind: 'floor'; x: number; z: number; label: string; tone: MarkerTone }
  | { kind: 'space'; x: number; y: number; z: number; label: string; tone: MarkerTone }
  /** On a surface; `part`: the stretch of wall (0 or absent in a plain room, on the floor and ceiling). */
  | { kind: 'surface'; surface: SurfaceId; part?: number; x: number; y: number; label: string; tone: MarkerTone }
  /** A route on the floor: a line through the points. */
  | { kind: 'path'; points: { x: number; z: number }[]; label: string; tone: MarkerTone }
  /** A rule's zone on the floor around (x, z): a circle of `radius`, or a `w` × `d` rectangle. */
  | { kind: 'zone'; x: number; z: number; shape: 'circle' | 'rect'; radius: number; w: number; d: number; label: string; tone: MarkerTone; y?: number; yaw?: number };

/** A tone's colour: the ghost is always white, the rest are the player's editor colours. */
function toneColor(tone: MarkerTone): number {
  return tone === 'ghost' ? 0xffffff : parseInt(editorColors.get()[tone].slice(1), 16);
}

/** A floor marker's beam, metres: tall enough to find it behind furniture. */
const BEAM = 1.6;
/** How far a label sits above its beam, metres. */
const LABEL_LIFT = 0.28;
/** Label height in the world, metres. */
const LABEL_H = 0.3;
/** Drawn after everything else and through it: a marker behind a wall is still a marker. */
const ORDER = 1000;

function material(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
}

export function labelTexture(text: string, color: number): { texture: THREE.CanvasTexture; aspect: number } {
  const font = '600 88px "Inter Variable", system-ui, sans-serif';
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  // Drawn at twice the size it needs: the label stays crisp when the camera comes close.
  const h = 144;
  const w = Math.ceil(ctx.measureText(text).width) + 88 + 48;
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  ctx.fillStyle = 'rgba(16, 18, 28, 0.82)';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.beginPath();
  ctx.arc(56, h / 2, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 88, h / 2 + 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: w / h };
}

const Z = new THREE.Vector3(0, 0, 1);

/** The line around a zone and its faint fill, lying flat on the floor. */
function zoneMeshes(m: Extract<CoordMarker, { kind: 'zone' }>, color: number, keep: { dispose(): void }[]): THREE.Object3D[] {
  const line = 0.05;
  let outline: THREE.BufferGeometry;
  let fill: THREE.BufferGeometry;
  if (m.shape === 'circle') {
    outline = new THREE.RingGeometry(Math.max(0.01, m.radius - line), m.radius + line, 96);
    fill = new THREE.CircleGeometry(m.radius, 96);
  } else {
    const shape = new THREE.Shape();
    shape.moveTo(-m.w / 2 - line, -m.d / 2 - line).lineTo(m.w / 2 + line, -m.d / 2 - line).lineTo(m.w / 2 + line, m.d / 2 + line).lineTo(-m.w / 2 - line, m.d / 2 + line).closePath();
    const hole = new THREE.Path();
    const iw = Math.max(0.01, m.w / 2 - line);
    const id = Math.max(0.01, m.d / 2 - line);
    hole.moveTo(-iw, -id).lineTo(-iw, id).lineTo(iw, id).lineTo(iw, -id).closePath();
    shape.holes.push(hole);
    outline = new THREE.ShapeGeometry(shape);
    fill = new THREE.PlaneGeometry(m.w, m.d);
  }
  const lineMat = material(color, 0.85);
  const fillMat = material(color, 0.12);
  keep.push(outline, fill, lineMat, fillMat);
  return [new THREE.Mesh(outline, lineMat), new THREE.Mesh(fill, fillMat)].map((mesh) => {
    // Flat, then turned about the vertical (a positive turn takes +x towards -z, as the objects turn).
    mesh.rotation.set(-Math.PI / 2, 0, ((m.yaw ?? 0) * Math.PI) / 180);
    mesh.position.set(m.x, (m.y ?? 0) + 0.025, m.z);
    return mesh;
  });
}

/** One marker's meshes: a ring on the surface, a beam, a dot for points in the air, a label. */
class MarkerView {
  readonly group = new THREE.Group();
  private ring: THREE.Mesh | null = null;
  private label: THREE.Sprite | null = null;
  private disposables: { dispose(): void }[] = [];

  constructor(m: CoordMarker, room: RoomDimensions) {
    const color = toneColor(m.tone);
    if (m.kind === 'path') {
      // A thin band along each leg, lying on the floor.
      const mat = material(color, 0.8);
      this.disposables.push(mat);
      for (let i = 0; i + 1 < m.points.length; i++) {
        const a = m.points[i]!;
        const b = m.points[i + 1]!;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 1e-3) continue;
        const geo = new THREE.PlaneGeometry(len, 0.06);
        this.disposables.push(geo);
        const leg = new THREE.Mesh(geo, mat);
        leg.rotation.set(-Math.PI / 2, 0, -Math.atan2(b.z - a.z, b.x - a.x));
        leg.position.set((a.x + b.x) / 2, 0.022, (a.z + b.z) / 2);
        this.group.add(leg);
      }
      this.group.traverse((o) => (o.renderOrder = ORDER));
      return;
    }
    if (m.kind === 'zone') {
      // A zone is a region, not a point: it lies still on the floor, without a beam or a pulse.
      this.group.add(...zoneMeshes(m, color, this.disposables));
      if (m.label) this.addLabel(m.label, color, new THREE.Vector3(m.x, 0.35, m.z), false);
      this.group.traverse((o) => (o.renderOrder = ORDER));
      return;
    }
    const ghost = m.tone === 'ghost';
    const ringGeo = new THREE.RingGeometry(0.2, 0.3, 48);
    const ringMat = material(color, ghost ? 0.55 : 0.9);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    this.ring = ring;
    this.disposables.push(ringGeo, ringMat);
    const dotGeo = new THREE.CircleGeometry(0.07, 24);
    const dot = new THREE.Mesh(dotGeo, ringMat);
    this.disposables.push(dotGeo);

    // Where the ring lies, which way it faces, and where the beam goes from there.
    let base: THREE.Vector3;
    let normal: THREE.Vector3;
    let beamLen: number;
    if (m.kind === 'surface') {
      const f = surfaceFrame(m.surface, room, m.part ?? 0);
      const p = surfacePoint(f, m.x, m.y, 0.02);
      base = new THREE.Vector3(p.x, p.y, p.z);
      normal = new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z);
      beamLen = 0.6;
    } else {
      base = new THREE.Vector3(m.x, 0.02, m.z);
      normal = new THREE.Vector3(0, 1, 0);
      beamLen = m.kind === 'space' ? Math.max(0.05, m.y) : BEAM;
    }
    const top = base.clone().addScaledVector(normal, beamLen);

    const facing = new THREE.Quaternion().setFromUnitVectors(Z, normal);
    for (const mesh of [ring, dot]) {
      mesh.position.copy(base);
      mesh.quaternion.copy(facing);
    }
    this.group.add(ring, dot);

    const beamGeo = new THREE.CylinderGeometry(0.018, 0.018, beamLen, 8);
    const beamMat = material(color, ghost ? 0.4 : 0.75);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.copy(base).addScaledVector(normal, beamLen / 2);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.group.add(beam);
    this.disposables.push(beamGeo, beamMat);

    if (m.kind === 'space') {
      const ballGeo = new THREE.SphereGeometry(0.09, 20, 12);
      const ball = new THREE.Mesh(ballGeo, ringMat);
      ball.position.set(m.x, m.y, m.z);
      this.group.add(ball);
      this.disposables.push(ballGeo);
    }

    // Labels always stand upright above the point, whatever the surface faces.
    if (m.label) this.addLabel(m.label, color, top.clone().add(new THREE.Vector3(0, LABEL_LIFT, 0)), ghost);
    this.group.traverse((o) => (o.renderOrder = ORDER));
  }

  private addLabel(text: string, color: number, at: THREE.Vector3, ghost: boolean): void {
    const { texture, aspect } = labelTexture(text, color);
    const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, opacity: ghost ? 0.7 : 1 });
    this.label = new THREE.Sprite(spriteMat);
    this.label.scale.set(LABEL_H * aspect, LABEL_H, 1);
    this.label.position.copy(at);
    this.group.add(this.label);
    this.disposables.push(texture, spriteMat);
  }

  pulse(t: number): void {
    const s = 1 + 0.12 * Math.sin(t);
    this.ring?.scale.set(s, s, 1);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

/**
 * The editor's in-world pointers: where the spawn is, where a rule sends a Матия, where the open
 * object stands. Owners (editor forms) publish their own lists; the layer draws all of them, plus
 * a ghost under the cursor while a spot is being picked.
 */
export class CoordMarkers {
  readonly group = new THREE.Group();
  private owners = new Map<string, CoordMarker[]>();
  private views: MarkerView[] = [];
  private ghost: MarkerView | null = null;
  private ghostKey = '';
  private shownKey = '';
  private room: RoomDimensions;
  private offColors: () => void;

  constructor(room: RoomDimensions) {
    this.room = room;
    this.group.visible = false;
    // New editor colours: draw everything again in them.
    this.offColors = editorColors.subscribe(() => this.setRoom(this.room));
  }

  set(owner: string, list: CoordMarker[] | null): void {
    if (list && list.length) this.owners.set(owner, list);
    else this.owners.delete(owner);
    this.rebuild();
  }

  setRoom(room: RoomDimensions): void {
    this.room = room;
    this.shownKey = '';
    this.rebuild();
    const g = this.ghostKey;
    this.ghostKey = '';
    if (g) this.setGhost(JSON.parse(g) as CoordMarker);
  }

  setGhost(m: CoordMarker | null): void {
    const key = m ? JSON.stringify(m) : '';
    if (key === this.ghostKey) return;
    this.ghostKey = key;
    if (this.ghost) {
      this.group.remove(this.ghost.group);
      this.ghost.dispose();
      this.ghost = null;
    }
    if (m) {
      this.ghost = new MarkerView(m, this.room);
      this.group.add(this.ghost.group);
    }
  }

  update(visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    const t = performance.now() / 260;
    for (const v of this.views) v.pulse(t);
    this.ghost?.pulse(t * 1.6);
  }

  private rebuild(): void {
    // Two forms can point at the same spot (a Blinkie's section and its rule): draw it once.
    const all = [...new Map([...this.owners.values()].flat().map((m) => [JSON.stringify(m), m])).values()];
    const key = JSON.stringify(all);
    if (key === this.shownKey) return;
    this.shownKey = key;
    for (const v of this.views) {
      this.group.remove(v.group);
      v.dispose();
    }
    this.views = all.map((m) => new MarkerView(m, this.room));
    for (const v of this.views) this.group.add(v.group);
  }

  dispose(): void {
    this.offColors();
    for (const v of this.views) v.dispose();
    this.ghost?.dispose();
    this.views = [];
    this.ghost = null;
  }
}

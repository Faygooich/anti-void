import * as THREE from 'three';
import { RENDER, ROOM_DEFAULTS } from '../../config/render';

/**
 * The slice of an ordinary room the editor stands a Матия in, metres: the room's real height, cut
 * to 6 m across so its corners stay in the frame, the back wall 3 m behind the Матия, open at the front.
 */
const BOX = { halfWidth: 3, back: -3, front: 1.2, height: ROOM_DEFAULTS.height };
/** Shade of each side: how much of the ink lies over the stage's paper. */
const SHADE = { ceiling: 0.13, floor: 0.05, back: 0.035, side: 0.1 };
const INK = 0x3c3832;
/**
 * The camera stands this far from the Матия at the room's mid-height, backs off once the Матия
 * outgrows the room, and looks a little down, so the floor clears the walking arrow under the stage.
 */
const DISTANCE = 10.4;
const LOOK_DOWN = 0.15;

function shade(amount: number): THREE.Color {
  return new THREE.Color(RENDER.background).lerp(new THREE.Color(INK), amount);
}

/** A flat quad through four corners, in order round its edge. */
function quad(corners: [number, number, number][], amount: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const material = new THREE.MeshBasicMaterial({ color: shade(amount), side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(geometry, material);
  // Under everything: the Матия and its contact shadow always draw over the room.
  mesh.renderOrder = -1;
  return mesh;
}

/**
 * The editor's size marks: a diorama of an ordinary room around the Матия at true size, its walls,
 * floor and ceiling told apart by shade alone, no lines and no captions.
 */
export class ScaleMarks {
  readonly root = new THREE.Group();

  constructor() {
    const { halfWidth: x, back: b, front: f, height: h } = BOX;
    this.root.add(
      quad([[-x, h, f], [x, h, f], [x, h, b], [-x, h, b]], SHADE.ceiling),
      quad([[-x, 0, f], [x, 0, f], [x, 0, b], [-x, 0, b]], SHADE.floor),
      quad([[-x, 0, b], [x, 0, b], [x, h, b], [-x, h, b]], SHADE.back),
      quad([[-x, 0, f], [-x, 0, b], [-x, h, b], [-x, h, f]], SHADE.side),
      quad([[x, 0, f], [x, 0, b], [x, h, b], [x, h, f]], SHADE.side),
    );
  }

  /** Where the camera stands and looks so the room and a Матия of height `h` are whole. */
  static frame(h: number): { y: number; back: number; lookY: number } {
    const zoom = Math.max(1, (h * 1.1) / BOX.height);
    const y = (BOX.height / 2) * zoom;
    return { y, back: DISTANCE * zoom, lookY: y * (1 - LOOK_DOWN) };
  }

  dispose(): void {
    for (const child of this.root.children) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}

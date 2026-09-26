import * as THREE from 'three';
import { Engine } from '../../game/Engine';

/*
 * The home screen's Матия lives on a see-through layer over the whole page. Its "home" is the
 * stage in the layout (an empty box now); the tops of the title, the chip, the big buttons and
 * the cards are floors it can walk, sit or stand on, and the bottom of the main button is a bar
 * to hang from. World units are the game's metres; the camera is set so a Матия at home looks the
 * same size as it did on its own little stage.
 */

/** A camera this narrow is nearly orthographic: no perspective across the page. */
const FOV = 5;
/** Looking a little down, so the soft shadow under the feet still shows. */
const PITCH = THREE.MathUtils.degToRad(9);

export type SurfaceKind = 'home' | 'title' | 'chip' | 'button' | 'news' | 'guestbook' | 'bottom';

/** A floor: a horizontal segment in world units (feet at `y`, between `x0` and `x1`). */
export interface Surface {
  kind: SurfaceKind;
  x0: number;
  x1: number;
  y: number;
  /** The page element, for "is it still there". */
  el: Element | null;
}

/** Something to hang from: the underside of an element. */
export interface Bar {
  x0: number;
  x1: number;
  y: number;
}

const SELECTORS: [SurfaceKind, string][] = [
  ['title', '.home .title'],
  ['chip', '.home .matia-chip'],
  ['button', '.home .btn-big'],
  ['news', '.whats-new'],
  ['guestbook', '.home .gb-preview'],
];

/** The box of a heading's letters (the element itself is as wide as the column), cap height on top. */
function textBox(el: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(el);
  const r = range.getBoundingClientRect();
  const top = r.top + r.height * 0.2;
  return new DOMRect(r.left, top, r.width, r.bottom - top);
}

export class HomeView {
  readonly engine: Engine;
  readonly camera: THREE.PerspectiveCamera;
  /** CSS px per world unit at the Матия's plane. */
  scale = 64;
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly ray = new THREE.Raycaster();
  private readonly v = new THREE.Vector3();
  private cache: { at: number; surfaces: Surface[]; bar: Bar | null } = { at: -1, surfaces: [], bar: null };

  constructor(
    canvas: HTMLCanvasElement,
    /** The empty box in the layout where the Матия lives. */
    private readonly home: HTMLElement,
  ) {
    this.engine = new Engine(canvas, { transparent: true });
    this.camera = this.engine.camera;
    this.camera.fov = FOV;
    this.camera.near = 1;
    this.camera.far = 5000;
  }

  /** Re-aims the camera: `height` is the Матия's height, framed like on the old 180×200 stage. */
  frame(height: number): void {
    const cam = this.camera;
    const box = this.home.getBoundingClientRect();
    const stageH = Math.max(80, box.height || 200);
    // The old stage showed 2·tan(15°)·(2.9h + 1.2) metres over its height.
    this.scale = stageH / (2 * Math.tan(THREE.MathUtils.degToRad(15)) * (height * 2.9 + 1.2));
    const viewH = window.innerHeight / this.scale;
    const dist = viewH / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    cam.position.set(0, Math.sin(PITCH) * dist, Math.cos(PITCH) * dist);
    cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** The world point on the Матия's plane under a page point (client px). */
  toWorld(clientX: number, clientY: number): THREE.Vector3 {
    const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const out = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, out) ?? out;
  }

  /** A world point on the page, client px. */
  toScreen(world: THREE.Vector3): { x: number; y: number } | null {
    this.v.copy(world).project(this.camera);
    if (!Number.isFinite(this.v.x)) return null;
    return { x: ((this.v.x + 1) / 2) * window.innerWidth, y: ((1 - this.v.y) / 2) * window.innerHeight };
  }

  raycaster(clientX: number, clientY: number): THREE.Raycaster {
    const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    return this.ray;
  }

  /** Where the Матия stands at home: the middle of the stage's floor. */
  homePoint(): THREE.Vector3 {
    const r = this.home.getBoundingClientRect();
    // The old camera put the feet a little above the stage's bottom.
    return this.toWorld(r.left + r.width / 2, r.top + r.height * 0.8);
  }

  /** Half the page's width in world units (a Матия past this is off screen). */
  get halfWidth(): number {
    return window.innerWidth / 2 / this.scale;
  }

  /** The floors of the page right now (re-read a few times a second). */
  surfaces(now: number): Surface[] {
    this.refresh(now);
    return this.cache.surfaces;
  }

  /** The underside of the main button, to hang from. */
  bar(now: number): Bar | null {
    this.refresh(now);
    return this.cache.bar;
  }

  private refresh(now: number): void {
    if (now - this.cache.at < 0.3 && this.cache.at >= 0) return;
    const out: Surface[] = [];
    const home = this.homePoint();
    const hw = this.halfWidth + 3;
    out.push({ kind: 'home', x0: -hw, x1: hw, y: home.y, el: this.home });
    for (const [kind, sel] of SELECTORS) {
      for (const el of document.querySelectorAll(sel)) {
        const r = kind === 'title' ? textBox(el) : el.getBoundingClientRect();
        if (r.width < 20 || r.bottom < 0 || r.top > window.innerHeight) continue;
        const a = this.toWorld(r.left + 6, r.top);
        const b = this.toWorld(r.right - 6, r.top);
        out.push({ kind, x0: a.x, x1: b.x, y: a.y, el });
      }
    }
    const bottom = this.toWorld(0, window.innerHeight - 4);
    out.push({ kind: 'bottom', x0: -hw, x1: hw, y: bottom.y, el: null });
    let bar: Bar | null = null;
    const main = document.querySelector('.home .btn-big.btn-primary');
    if (main) {
      const r = main.getBoundingClientRect();
      const a = this.toWorld(r.left + 20, r.bottom);
      const b = this.toWorld(r.right - 20, r.bottom);
      bar = { x0: a.x, x1: b.x, y: a.y };
    }
    this.cache = { at: now, surfaces: out, bar };
  }

  /** Forget the cached floors (after a resize or a layout change). */
  invalidate(): void {
    this.cache.at = -1;
  }

  dispose(): void {
    this.engine.dispose();
  }
}

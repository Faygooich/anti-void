import * as THREE from 'three';
import { CAMERA, FIRST_PERSON } from '../../config/render';
import { Spring } from '../../ui/motion/spring';
import { cameraSpring } from '../../ui/motion/tokens';
import { clamp } from '../../utils/timing';

export type CameraMode = 'follow' | 'editor';

/** Angular velocity decay after the user lets go of a drag, per second. */
const THROW_DECAY = 5;
/** FOV changes smaller than this don't rebuild the projection. */
const FOV_EPSILON = 1e-3;
/** Editor pan: metres per dragged pixel, per metre of camera distance (the room follows the hand). */
const PAN_PER_PX = 0.0016;
/** Editor pan with the keys: metres per second, per metre of camera distance. */
const PAN_KEY_SPEED = 0.35;
/** The free editor focus stays within this far of the room's centre. */
const PAN_LIMIT = 60;

/**
 * Pseudo-isometric orbit camera: narrow FOV, high pitch. Follows Матия softly; orbit and zoom
 * have a little inertia (a flick keeps turning briefly) but every motion goes through
 * near-critically-damped springs, so nothing sways.
 *
 * In `editor` mode it pulls back and stops tracking Матия, looking at a free focus point.
 *
 * Zooming in past the closest distance steps into the Матия's eyes (first person): the camera
 * glides from its orbit spot into the head while the lens widens; zooming out steps back. Both
 * views share one yaw, so walking "up" always means "where I'm looking".
 */
export class IsoCameraController {
  mode: CameraMode = 'follow';
  /**
   * Editor only: the camera is frozen where it is — no orbit, zoom, pan, and no glide to the
   * selected object — so the room can be worked on without it drifting.
   */
  locked = false;
  /** Editor only: how far the camera may pull back to see the whole room (a big room needs more than the game's limit). */
  editorReach: number = CAMERA.maxDistance;
  private yaw = new Spring(CAMERA.defaultYaw, cameraSpring);
  private pitch = new Spring(CAMERA.defaultPitch, cameraSpring);
  private distance = new Spring(CAMERA.defaultDistance, cameraSpring);
  private fx = new Spring(0, cameraSpring);
  private fy = new Spring(CAMERA.focusHeight, cameraSpring);
  private fz = new Spring(0, cameraSpring);
  private yawVelocity = 0;
  private userDistance: number = CAMERA.defaultDistance;
  private dragging = false;
  readonly focus = new THREE.Vector3();

  /** 0 = orbit, 1 = looking out of the eyes; springs between the two. */
  private fp = new Spring(0, cameraSpring);
  private firstPersonOn = false;
  /** First-person look angle from level, radians (up is positive). */
  private lookPitch: number = FIRST_PERSON.startPitch;
  /** Zoom pushed past a limit, in wheel steps: enough of it switches the view. */
  private overscroll = 0;
  private readonly eye = new THREE.Vector3();
  private readonly orbitPos = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    this.camera.rotation.order = 'YXZ';
  }

  /** Current horizontal viewing angle; movement input is rotated by it. */
  get viewYaw(): number {
    return this.yaw.value;
  }

  get firstPerson(): boolean {
    return this.firstPersonOn;
  }

  /** How far the camera has travelled into the eyes (0…1). */
  get firstPersonBlend(): number {
    return clamp(this.fp.value, 0, 1);
  }

  setFollowTarget(x: number, y: number, z: number): void {
    if (this.mode !== 'follow') return;
    this.fx.target = x;
    this.fy.target = y + CAMERA.focusHeight;
    this.fz.target = z;
  }

  /** Where the Матия's eyes are this frame (first person looks out of them). */
  setEye(x: number, y: number, z: number): void {
    this.eye.set(x, y, z);
  }

  /** Snap straight to a target (first frame, teleports). */
  jumpTo(x: number, y: number, z: number): void {
    this.fx.snap(x);
    this.fy.snap(y + CAMERA.focusHeight);
    this.fz.snap(z);
  }

  /** Step into the eyes or back out; `instant` skips the glide (a view carried into a new room). */
  setFirstPerson(on: boolean, instant = false): void {
    if (on && this.mode !== 'follow') return;
    if (on && !this.firstPersonOn) this.lookPitch = FIRST_PERSON.startPitch;
    this.firstPersonOn = on;
    this.overscroll = 0;
    this.yawVelocity = 0;
    if (on) this.distance.target = CAMERA.minDistance;
    if (instant) this.fp.snap(on ? 1 : 0);
    else this.fp.target = on ? 1 : 0;
  }

  enterEditor(focus: { x: number; z: number }): void {
    this.setFirstPerson(false);
    this.mode = 'editor';
    this.fx.target = focus.x;
    this.fy.target = CAMERA.focusHeight * 0.8;
    this.fz.target = focus.z;
    this.distance.target = clamp(this.userDistance * CAMERA.editorDistanceBoost, CAMERA.minDistance, this.maxDistance);
    this.pitch.target = clamp(this.pitch.target + 0.08, CAMERA.minPitch, CAMERA.maxPitch);
  }

  /** The farthest the camera may be now: the game's limit, further in the editor of a big room. */
  private get maxDistance(): number {
    return this.mode === 'editor' ? Math.max(CAMERA.maxDistance, this.editorReach) : CAMERA.maxDistance;
  }

  /** Frozen by the editor's lock: input and glides leave it alone. */
  private get frozen(): boolean {
    return this.mode === 'editor' && this.locked;
  }

  /**
   * Editor: slide the free focus over the room, as if dragging the floor — right drags it right,
   * down pulls the far side closer. Speed grows with the distance, so it keeps under the hand.
   */
  pan(dxPx: number, dyPx: number): void {
    if (this.mode !== 'editor' || this.frozen) return;
    const k = PAN_PER_PX * this.distance.value;
    this.panBy(-dxPx * k, dyPx * k);
  }

  /** Editor: pan with the movement keys; `x` right, `z` towards the far side, each -1..1. */
  panKeys(x: number, z: number, dt: number): void {
    if (this.mode !== 'editor' || this.frozen || (x === 0 && z === 0)) return;
    const k = PAN_KEY_SPEED * this.distance.value * dt;
    this.panBy(x * k, z * k);
  }

  /** Moves the focus `right` metres to the screen's right and `ahead` metres away from the camera. */
  private panBy(right: number, ahead: number): void {
    const yaw = this.yaw.value;
    const dx = Math.cos(yaw) * right - Math.sin(yaw) * ahead;
    const dz = -Math.sin(yaw) * right - Math.cos(yaw) * ahead;
    this.fx.target = clamp(this.fx.target + dx, -PAN_LIMIT, PAN_LIMIT);
    this.fz.target = clamp(this.fz.target + dz, -PAN_LIMIT, PAN_LIMIT);
  }

  /** Turns the camera (following the Матия) to look along (dx, dz) on the floor: a rule's «Повернуть камеру». */
  faceToward(dx: number, dz: number): void {
    if (Math.hypot(dx, dz) < 1e-3) return;
    const want = Math.atan2(-dx, -dz);
    // The nearest way round from where it is.
    let d = want - this.yaw.target;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw.target += d;
    this.yawVelocity = 0;
  }

  /** Editor mode: glide the free focus towards something (e.g. the selected object). */
  lookAt(x: number, y: number, z: number): void {
    if (this.mode !== 'editor' || this.frozen) return;
    this.fx.target = x;
    this.fy.target = y;
    this.fz.target = z;
  }

  exitEditor(): void {
    this.mode = 'follow';
    this.yawVelocity = 0;
    this.distance.target = this.userDistance;
    this.pitch.target = clamp(this.pitch.target - 0.08, CAMERA.minPitch, CAMERA.maxPitch);
  }

  beginDrag(): void {
    if (this.frozen) return;
    this.dragging = true;
    this.yawVelocity = 0;
  }

  drag(dxPx: number, dyPx: number, dt: number): void {
    if (this.frozen) return;
    if (this.firstPersonOn) {
      this.look(dxPx * FIRST_PERSON.dragSpeed, dyPx * FIRST_PERSON.dragSpeed);
      return;
    }
    const dYaw = -dxPx * CAMERA.dragYawSpeed;
    this.yaw.target += dYaw;
    this.pitch.target = clamp(this.pitch.target + dyPx * CAMERA.dragPitchSpeed, CAMERA.minPitch, CAMERA.maxPitch);
    if (dt > 0) this.yawVelocity = dYaw / dt;
  }

  endDrag(): void {
    this.dragging = false;
  }

  /** Mouse under pointer lock: turns the head directly, no easing (easing here feels like lag). */
  mouseLook(dxPx: number, dyPx: number): void {
    if (this.firstPersonOn) this.look(dxPx * FIRST_PERSON.mouseSpeed, dyPx * FIRST_PERSON.mouseSpeed);
  }

  private look(dYaw: number, dPitch: number): void {
    this.yaw.value -= dYaw;
    this.yaw.target -= dYaw;
    this.lookPitch = clamp(this.lookPitch - dPitch, -FIRST_PERSON.maxPitch, FIRST_PERSON.maxPitch);
  }

  rotateBy(radians: number): void {
    if (this.frozen) return;
    this.yaw.target += radians;
  }

  zoom(steps: number): void {
    if (this.frozen || this.overscrolled(steps)) return;
    const next = this.distance.target * Math.pow(CAMERA.zoomStep, steps);
    this.distance.target = clamp(next, CAMERA.minDistance, this.maxDistance);
    if (this.mode === 'follow') this.userDistance = this.distance.target;
  }

  /** Pinch: multiply the distance directly, so the room follows the fingers. */
  zoomScale(scale: number): void {
    if (this.frozen) return;
    if (scale > 0 && this.overscrolled(Math.log(scale) / Math.log(CAMERA.zoomStep))) return;
    this.distance.target = clamp(this.distance.target * scale, CAMERA.minDistance, this.maxDistance);
    if (this.mode === 'follow') this.userDistance = this.distance.target;
  }

  /**
   * Zooming on past the closest distance steps into the eyes; from there, zooming out steps back
   * to the closest orbit. Returns true when the zoom was spent on that (and the distance stays).
   */
  private overscrolled(steps: number): boolean {
    if (this.mode !== 'follow') return false;
    if (this.firstPersonOn) {
      this.overscroll = steps > 0 ? this.overscroll + steps : 0;
      if (this.overscroll >= FIRST_PERSON.enterOverscroll) this.setFirstPerson(false);
      return true;
    }
    if (steps < 0 && this.distance.target <= CAMERA.minDistance + 1e-3) {
      this.overscroll -= steps;
      if (this.overscroll >= FIRST_PERSON.enterOverscroll) this.setFirstPerson(true);
      return true;
    }
    this.overscroll = 0;
    return false;
  }

  update(dt: number): void {
    if (!this.dragging && Math.abs(this.yawVelocity) > 1e-3) {
      // Gentle "throw": a flicked orbit keeps turning and eases out.
      this.yaw.target += this.yawVelocity * dt;
      this.yawVelocity *= Math.exp(-THROW_DECAY * dt);
    }
    const yaw = this.yaw.update(dt);
    const pitch = this.pitch.update(dt);
    const dist = this.distance.update(dt);
    const t = clamp(this.fp.update(dt), 0, 1);
    this.focus.set(this.fx.update(dt), this.fy.update(dt), this.fz.update(dt));
    const horizontal = Math.cos(pitch) * dist;
    this.orbitPos.set(this.focus.x + Math.sin(yaw) * horizontal, this.focus.y + Math.sin(pitch) * dist, this.focus.z + Math.cos(yaw) * horizontal);
    // Orbit looks at the focus: along the yaw, tipped down by the orbit pitch. First person looks
    // along the same yaw at its own pitch; in between the two blend, so the view never flips.
    this.camera.position.lerpVectors(this.orbitPos, this.eye, t);
    this.camera.rotation.set(-pitch + (this.lookPitch + pitch) * t, yaw, 0);
    const fov = CAMERA.fov + (FIRST_PERSON.fov - CAMERA.fov) * t;
    if (Math.abs(this.camera.fov - fov) > FOV_EPSILON) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}

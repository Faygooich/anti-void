import * as THREE from 'three';
import { CAMERA, FIRST_PERSON } from '../../config/render';
import { Spring } from '../../ui/motion/spring';
import { cameraSpring } from '../../ui/motion/tokens';
import { clamp } from '../../utils/timing';
import { billboardLean } from './billboardLean';
import { isFlatMode, nearestQuarter, quarterOffset, resolveRoomCamera, viewYawFor, type ResolvedCamera } from '../../model/roomCamera';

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
 * Isometry is a long lens from far away: the view hardly narrows with distance, so the room keeps its
 * shape (parallel lines stay parallel), while shadows, outlines and fading walls work as ever.
 */
const ISO_FOV = 1.5;
/** In isometry the near plane comes up to this far in front of the camera's focus (the biggest room fits), so depth stays precise. */
const ISO_NEAR_REACH = 120;
/** ...and the far plane goes this far past it. */
const ISO_FAR_REACH = 160;
const DEG = Math.PI / 180;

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
  /** The far plane outside isometry (GameSession.fitEditorCamera grows it for big rooms). */
  baseFar: number = CAMERA.far;
  /** The middle of the room's floor (GameSession.fitEditorCamera): «сбоку» keeps its depth there. */
  roomCenter = { x: 0, z: 0 };
  /** The room's «Камера»: how players see it (the editor keeps its own). */
  private room: ResolvedCamera = resolveRoomCamera(undefined);
  /** 0 = the usual lens, 1 = isometry's long one; springs between, so the room flattens smoothly. */
  private iso = new Spring(0, cameraSpring);
  /** The lens before isometry: the game's own, or a fixed camera's «Угол обзора». */
  private lens = new Spring(CAMERA.fov, cameraSpring);
  /** The editor shows the room's camera («Посмотреть»); where its own camera was, to go back to. */
  private previewing = false;
  private saved: { yaw: number; pitch: number; distance: number; x: number; y: number; z: number } | null = null;
  /** The room's camera while another one is shown by «Посмотреть». */
  private roomBeforePreview: ResolvedCamera | null = null;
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

  /** The room's camera is what the screen shows: playing, or the editor's «Посмотреть». */
  private get playing(): boolean {
    return this.mode === 'follow' || this.previewing;
  }

  /** A flat view is on (isometry, «сбоку», «сверху»): the room's camera says so and the player is not in the editor. */
  private get isoOn(): boolean {
    return this.playing && isFlatMode(this.room.mode);
  }

  /** The four yaws the flat view settles on. */
  private quarter(yaw: number): number {
    return nearestQuarter(yaw, quarterOffset(this.room.mode));
  }

  /** The room's fixed camera is on. */
  private get fixedOn(): boolean {
    return this.playing && this.room.mode === 'fixed';
  }

  /** The room's free camera is on: it stays where the player leaves it and never follows the Матия. */
  get freeOn(): boolean {
    return this.playing && this.room.mode === 'free';
  }

  /** The view may be slid over the room now: in the editor, or by a player under a free camera. */
  get canPan(): boolean {
    return this.mode === 'editor' || (this.freeOn && !this.firstPersonOn);
  }

  /** Free camera: «К Матии» glides the view back over her (it stays there after). */
  toMatia(x: number, y: number, z: number): void {
    if (!this.freeOn || this.firstPersonOn) return;
    this.fx.target = x;
    this.fy.target = y + CAMERA.focusHeight;
    this.fz.target = z;
  }

  /** Looking at a room through a flat view now (not in the editor, not out of the eyes). */
  get isometric(): boolean {
    return this.isoOn && !this.firstPersonOn;
  }

  /** What ×1 of the room's zoom is: the game's own distance, or the fixed camera's. */
  private get zoomUnit(): number {
    return this.fixedOn ? this.room.distance : CAMERA.defaultDistance;
  }

  /** The nearest the camera may come now: the room's own limit while playing. */
  private get minDistance(): number {
    return this.playing ? this.room.zoom.min * this.zoomUnit : CAMERA.minDistance;
  }

  /**
   * The room's «Камера» changed (or one came in: `instant`). Isometry turns to its side when it starts or
   * the side is changed, and always looks down at its tilt; a fixed camera takes its angle, distance and
   * point; the zoom is kept within the room's limits.
   */
  setRoomCamera(next: ResolvedCamera, instant: boolean): void {
    // «Посмотреть» shows what the editor gives it; the room's camera waits for it to end.
    if (this.previewing) {
      this.roomBeforePreview = next;
      return;
    }
    const was = this.room;
    this.room = next;
    if (!this.playing) return;
    // Out of «от первого лица»: the eyes were the room's doing, so the orbit comes back.
    if (was.mode === 'first' && next.mode !== 'first') this.setFirstPerson(false, instant);
    if (next.mode === 'fixed' && (was.mode !== 'fixed' || was.distance !== next.distance)) this.userDistance = next.distance;
    this.applyRoom(instant || was.mode !== next.mode || was.side !== next.side, instant);
  }

  private applyRoom(turnToSide: boolean, instant: boolean): void {
    const r = this.room;
    if (!r.firstPerson && this.firstPersonOn) this.setFirstPerson(false, instant);
    this.userDistance = clamp(this.userDistance, this.minDistance, this.maxDistance);
    if (!this.firstPersonOn) this.distance.target = this.userDistance;
    if (isFlatMode(r.mode)) {
      if (turnToSide) this.turnTo(viewYawFor(r.mode, r.side));
      else this.yaw.target = this.quarter(this.yaw.target);
      this.pitch.target = r.tilt * DEG;
      this.yawVelocity = 0;
    }
    if (r.mode === 'fixed') {
      this.turnTo(r.yaw);
      this.pitch.target = r.pitch;
      if (!r.follow) {
        this.fx.target = r.look.x;
        this.fy.target = CAMERA.focusHeight;
        this.fz.target = r.look.z;
      }
    }
    if (instant) {
      this.yaw.snap(this.yaw.target);
      this.pitch.snap(this.pitch.target);
      this.distance.snap(this.distance.target);
      this.iso.snap(this.isoOn && !this.firstPersonOn ? 1 : 0);
      if (r.mode === 'fixed' && !r.follow) {
        this.fx.snap(this.fx.target);
        this.fy.snap(this.fy.target);
        this.fz.snap(this.fz.target);
      }
    }
    // «От первого лица»: the player is in the eyes at once and cannot step out.
    if (r.mode === 'first') this.setFirstPerson(true, instant);
  }

  /** The room lets players look only out of the eyes now. */
  get firstPersonOnly(): boolean {
    return this.mode === 'follow' && this.room.mode === 'first';
  }

  /** Turns the orbit to `yaw` the nearest way round (the editor showing an isometric side, a room's side). */
  faceYaw(yaw: number): void {
    if (this.frozen) return;
    this.turnTo(yaw);
  }

  private turnTo(yaw: number): void {
    const d = yaw - this.yaw.target;
    this.yaw.target += Math.atan2(Math.sin(d), Math.cos(d));
    this.yawVelocity = 0;
  }

  /**
   * Editor «Посмотреть»: the editor's camera glides to where players will see from, stays there (no orbit,
   * zoom or pan) and follows the fields as they change; off, it goes back where it was.
   */
  setPreview(camera: ResolvedCamera | null): void {
    if (camera) {
      if (this.mode !== 'editor') return;
      if (!this.previewing) {
        this.saved = { yaw: this.yaw.target, pitch: this.pitch.target, distance: this.distance.target, x: this.fx.target, y: this.fy.target, z: this.fz.target };
        this.roomBeforePreview = this.room;
        this.previewing = true;
      }
      // The camera shown: the room's own as it is being edited, or a rule step's.
      this.room = camera;
      if (camera.mode === 'fixed') this.userDistance = camera.distance;
      this.applyRoom(true, false);
      return;
    }
    if (!this.previewing) return;
    this.previewing = false;
    if (this.roomBeforePreview) this.room = this.roomBeforePreview;
    this.roomBeforePreview = null;
    const s = this.saved;
    this.saved = null;
    if (!s) return;
    this.yaw.target = s.yaw;
    this.pitch.target = s.pitch;
    this.distance.target = s.distance;
    this.fx.target = s.x;
    this.fy.target = s.y;
    this.fz.target = s.z;
  }

  get preview(): boolean {
    return this.previewing;
  }

  /** Isometry: one press of a turn key turns the room a quarter (+1 to the left), if the room allows it. */
  turnQuarter(dir: 1 | -1): void {
    if (!this.isoOn || !this.room.turn || this.firstPersonOn) return;
    this.yaw.target = this.quarter(this.yaw.target) + (dir * Math.PI) / 2;
    this.yawVelocity = 0;
  }

  setFollowTarget(x: number, y: number, z: number): void {
    // A fixed camera that doesn't follow, and a free one, look at their own point.
    if (!this.playing || (this.fixedOn && !this.room.follow) || this.freeOn) return;
    [x, z] = this.alongSide(x, z);
    this.fx.target = x;
    this.fy.target = y + CAMERA.focusHeight;
    this.fz.target = z;
  }

  /**
   * «Сбоку» follows the Матия left and right only: her way into the room and back doesn't move the
   * camera, which keeps looking at the room's middle line (a stage seen from the stalls).
   */
  private alongSide(x: number, z: number): [number, number] {
    if (!this.isoOn || this.room.mode !== 'side' || this.firstPersonOn) return [x, z];
    const yaw = this.quarter(this.yaw.target);
    const ax = -Math.sin(yaw);
    const az = -Math.cos(yaw);
    const ahead = (x - this.roomCenter.x) * ax + (z - this.roomCenter.z) * az;
    return [x - ax * ahead, z - az * ahead];
  }

  /** Where the Матия's eyes are this frame (first person looks out of them). */
  setEye(x: number, y: number, z: number): void {
    this.eye.set(x, y, z);
  }

  /** Snap straight to a target (first frame, teleports). */
  jumpTo(x: number, y: number, z: number): void {
    if (this.fixedOn && !this.room.follow) return;
    [x, z] = this.alongSide(x, z);
    this.fx.snap(x);
    this.fy.snap(y + CAMERA.focusHeight);
    this.fz.snap(z);
  }

  /** Step into the eyes or back out; `instant` skips the glide (a view carried into a new room). */
  setFirstPerson(on: boolean, instant = false): void {
    if (on && (this.mode !== 'follow' || !this.room.firstPerson)) return;
    if (on && !this.firstPersonOn) this.lookPitch = FIRST_PERSON.startPitch;
    this.firstPersonOn = on;
    this.overscroll = 0;
    this.yawVelocity = 0;
    if (on) this.distance.target = this.minDistance;
    if (instant) this.fp.snap(on ? 1 : 0);
    else this.fp.target = on ? 1 : 0;
  }

  enterEditor(focus: { x: number; z: number }): void {
    this.setFirstPerson(false);
    // The editor starts from the room's middle at the game's own lens, whatever the room's camera.
    if (this.fixedOn && !this.room.follow) this.userDistance = CAMERA.defaultDistance;
    this.mode = 'editor';
    this.fx.target = focus.x;
    this.fy.target = CAMERA.focusHeight * 0.8;
    this.fz.target = focus.z;
    this.distance.target = clamp(this.userDistance * CAMERA.editorDistanceBoost, this.minDistance, this.maxDistance);
    this.pitch.target = clamp(this.pitch.target + 0.08, CAMERA.minPitch, CAMERA.maxPitch);
  }

  /** The farthest the camera may be now: the game's limit, further in the editor of a big room. */
  private get maxDistance(): number {
    return this.playing ? this.room.zoom.max * this.zoomUnit : Math.max(CAMERA.maxDistance, this.editorReach);
  }

  /** Frozen by the editor's lock or its «Посмотреть»: input and glides leave it alone. */
  private get frozen(): boolean {
    return (this.mode === 'editor' && this.locked) || this.previewing;
  }

  /**
   * Editor: slide the free focus over the room, as if dragging the floor — right drags it right,
   * down pulls the far side closer. Speed grows with the distance, so it keeps under the hand.
   */
  pan(dxPx: number, dyPx: number): void {
    if (!this.canPan || this.frozen) return;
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
    const c = this.roomCenter;
    this.fx.target = clamp(this.fx.target + dx, c.x - PAN_LIMIT, c.x + PAN_LIMIT);
    this.fz.target = clamp(this.fz.target + dz, c.z - PAN_LIMIT, c.z + PAN_LIMIT);
  }

  /** Turns the camera (following the Матия) to look along (dx, dz) on the floor: a rule's «Повернуть камеру». */
  faceToward(dx: number, dz: number): void {
    // A fixed camera keeps the author's angle.
    if (Math.hypot(dx, dz) < 1e-3 || this.fixedOn) return;
    const want = Math.atan2(-dx, -dz);
    // The nearest way round from where it is.
    let d = want - this.yaw.target;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw.target += d;
    // Isometry can only face a side: the one nearest that way.
    if (this.isoOn) this.yaw.target = this.quarter(this.yaw.target);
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
    this.setPreview(null);
    this.mode = 'follow';
    if (this.room.mode === 'fixed') this.userDistance = this.room.distance;
    this.yawVelocity = 0;
    this.distance.target = this.userDistance;
    this.pitch.target = clamp(this.pitch.target - 0.08, CAMERA.minPitch, CAMERA.maxPitch);
    // Isometry comes back square to the nearest side the editor was looking from.
    this.applyRoom(false, false);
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
    // A fixed camera keeps the author's angle.
    if (this.fixedOn) return;
    if (this.isoOn) {
      // Isometry turns only round, and settles on a side when let go; its tilt is the room's.
      if (this.room.turn) this.yaw.target += dYaw;
      return;
    }
    this.yaw.target += dYaw;
    this.pitch.target = clamp(this.pitch.target + dyPx * CAMERA.dragPitchSpeed, CAMERA.minPitch, CAMERA.maxPitch);
    if (dt > 0) this.yawVelocity = dYaw / dt;
  }

  endDrag(): void {
    this.dragging = false;
    if (this.isoOn && !this.firstPersonOn) this.yaw.target = this.quarter(this.yaw.target);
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
    if (this.frozen || this.isoOn || this.fixedOn) return;
    this.yaw.target += radians;
  }

  zoom(steps: number): void {
    if (this.frozen || this.overscrolled(steps)) return;
    const next = this.distance.target * Math.pow(CAMERA.zoomStep, steps);
    this.distance.target = clamp(next, this.minDistance, this.maxDistance);
    if (this.mode === 'follow') this.userDistance = this.distance.target;
  }

  /** Pinch: multiply the distance directly, so the room follows the fingers. */
  zoomScale(scale: number): void {
    if (this.frozen) return;
    if (scale > 0 && this.overscrolled(Math.log(scale) / Math.log(CAMERA.zoomStep))) return;
    this.distance.target = clamp(this.distance.target * scale, this.minDistance, this.maxDistance);
    if (this.mode === 'follow') this.userDistance = this.distance.target;
  }

  /**
   * Zooming on past the closest distance steps into the eyes; from there, zooming out steps back
   * to the closest orbit. Returns true when the zoom was spent on that (and the distance stays).
   */
  private overscrolled(steps: number): boolean {
    if (this.mode !== 'follow') return false;
    if (this.firstPersonOn) {
      if (this.firstPersonOnly) return true;
      this.overscroll = steps > 0 ? this.overscroll + steps : 0;
      if (this.overscroll >= FIRST_PERSON.enterOverscroll) this.setFirstPerson(false);
      return true;
    }
    if (steps < 0 && this.room.firstPerson && this.distance.target <= this.minDistance + 1e-3) {
      this.overscroll -= steps;
      if (this.overscroll >= FIRST_PERSON.enterOverscroll) this.setFirstPerson(true);
      return true;
    }
    this.overscroll = 0;
    return false;
  }

  update(dt: number): void {
    if (!this.dragging && !this.isoOn && Math.abs(this.yawVelocity) > 1e-3) {
      // Gentle "throw": a flicked orbit keeps turning and eases out.
      this.yaw.target += this.yawVelocity * dt;
      this.yawVelocity *= Math.exp(-THROW_DECAY * dt);
    }
    const yaw = this.yaw.update(dt);
    const pitch = this.pitch.update(dt);
    const dist = this.distance.update(dt);
    const t = clamp(this.fp.update(dt), 0, 1);
    this.focus.set(this.fx.update(dt), this.fy.update(dt), this.fz.update(dt));
    // Isometry: the lens narrows and the camera backs off so that the focus stays the same size on the
    // screen (a dolly zoom); `dist` keeps meaning the usual lens's distance, so zoom limits read the same.
    this.iso.target = this.isoOn && !this.firstPersonOn ? 1 : 0;
    const k = clamp(this.iso.update(dt), 0, 1);
    this.lens.target = this.fixedOn ? this.room.fov : CAMERA.fov;
    let base = this.lens.update(dt);
    let span = dist;
    if (this.fixedOn && !this.room.follow) {
      // A fixed camera that stays put zooms with its lens, not by moving.
      const ratio = dist / this.room.distance;
      base = (2 * Math.atan(Math.tan((base * DEG) / 2) * ratio)) / DEG;
      span = this.room.distance;
    }
    // «Сверху» the pictures lie back to face the camera, as the view flattens.
    billboardLean.value = this.room.mode === 'top' ? k * pitch * (1 - t) : 0;
    const lens = Math.exp(Math.log(base) + (Math.log(ISO_FOV) - Math.log(base)) * k);
    const orbit = span *(Math.tan((base * DEG) / 2) / Math.tan((lens * DEG) / 2));
    const horizontal = Math.cos(pitch) * orbit;
    this.orbitPos.set(this.focus.x + Math.sin(yaw) * horizontal, this.focus.y + Math.sin(pitch) * orbit, this.focus.z + Math.cos(yaw) * horizontal);
    // Orbit looks at the focus: along the yaw, tipped down by the orbit pitch. First person looks
    // along the same yaw at its own pitch; in between the two blend, so the view never flips.
    this.camera.position.lerpVectors(this.orbitPos, this.eye, t);
    this.camera.rotation.set(-pitch + (this.lookPitch + pitch) * t, yaw, 0);
    const fov = lens + (FIRST_PERSON.fov - lens) * t;
    // From far off the near plane comes up close to the room, or depth would blur (walls flicker).
    const away = this.camera.position.distanceTo(this.focus);
    const near = k > 1e-3 ? Math.max(CAMERA.near, away - ISO_NEAR_REACH) : CAMERA.near;
    const far = k > 1e-3 ? Math.max(this.baseFar, away + ISO_FAR_REACH) : this.baseFar;
    if (Math.abs(this.camera.fov - fov) > FOV_EPSILON || this.camera.near !== near || this.camera.far !== far) {
      this.camera.fov = fov;
      this.camera.near = near;
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
  }
}

import * as THREE from 'three';
import { CAMERA } from '../../config/render';
import { Spring } from '../../ui/motion/spring';
import { cameraSpring } from '../../ui/motion/tokens';
import { clamp } from '../../utils/timing';

export type CameraMode = 'follow' | 'editor';

/** Angular velocity decay after the user lets go of a drag, per second. */
const THROW_DECAY = 5;

/**
 * Pseudo-isometric orbit camera: narrow FOV, high pitch. Follows Матия softly; orbit and zoom
 * have a little inertia (a flick keeps turning briefly) but every motion goes through
 * near-critically-damped springs, so nothing sways.
 *
 * In `editor` mode it pulls back and stops tracking Матия, looking at a free focus point.
 */
export class IsoCameraController {
  mode: CameraMode = 'follow';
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

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  /** Current horizontal viewing angle; movement input is rotated by it. */
  get viewYaw(): number {
    return this.yaw.value;
  }

  setFollowTarget(x: number, y: number, z: number): void {
    if (this.mode !== 'follow') return;
    this.fx.target = x;
    this.fy.target = y + CAMERA.focusHeight;
    this.fz.target = z;
  }

  /** Snap straight to a target (first frame, teleports). */
  jumpTo(x: number, y: number, z: number): void {
    this.fx.snap(x);
    this.fy.snap(y + CAMERA.focusHeight);
    this.fz.snap(z);
  }

  enterEditor(focus: { x: number; z: number }): void {
    this.mode = 'editor';
    this.fx.target = focus.x;
    this.fy.target = CAMERA.focusHeight * 0.8;
    this.fz.target = focus.z;
    this.distance.target = clamp(this.userDistance * CAMERA.editorDistanceBoost, CAMERA.minDistance, CAMERA.maxDistance);
    this.pitch.target = clamp(this.pitch.target + 0.08, CAMERA.minPitch, CAMERA.maxPitch);
  }

  /** Editor mode: glide the free focus towards something (e.g. the selected object). */
  lookAt(x: number, y: number, z: number): void {
    if (this.mode !== 'editor') return;
    this.fx.target = x;
    this.fy.target = y;
    this.fz.target = z;
  }

  exitEditor(): void {
    this.mode = 'follow';
    this.distance.target = this.userDistance;
    this.pitch.target = clamp(this.pitch.target - 0.08, CAMERA.minPitch, CAMERA.maxPitch);
  }

  beginDrag(): void {
    this.dragging = true;
    this.yawVelocity = 0;
  }

  drag(dxPx: number, dyPx: number, dt: number): void {
    const dYaw = -dxPx * CAMERA.dragYawSpeed;
    this.yaw.target += dYaw;
    this.pitch.target = clamp(this.pitch.target + dyPx * CAMERA.dragPitchSpeed, CAMERA.minPitch, CAMERA.maxPitch);
    if (dt > 0) this.yawVelocity = dYaw / dt;
  }

  endDrag(): void {
    this.dragging = false;
  }

  rotateBy(radians: number): void {
    this.yaw.target += radians;
  }

  zoom(steps: number): void {
    const next = this.distance.target * Math.pow(CAMERA.zoomStep, steps);
    this.distance.target = clamp(next, CAMERA.minDistance, CAMERA.maxDistance);
    if (this.mode === 'follow') this.userDistance = this.distance.target;
  }

  /** Pinch: multiply the distance directly, so the room follows the fingers. */
  zoomScale(scale: number): void {
    this.distance.target = clamp(this.distance.target * scale, CAMERA.minDistance, CAMERA.maxDistance);
    if (this.mode === 'follow') this.userDistance = this.distance.target;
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
    this.focus.set(this.fx.update(dt), this.fy.update(dt), this.fz.update(dt));
    const horizontal = Math.cos(pitch) * dist;
    this.camera.position.set(
      this.focus.x + Math.sin(yaw) * horizontal,
      this.focus.y + Math.sin(pitch) * dist,
      this.focus.z + Math.cos(yaw) * horizontal,
    );
    this.camera.lookAt(this.focus);
  }
}

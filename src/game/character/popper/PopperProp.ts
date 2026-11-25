import * as THREE from 'three';
import { createSpriteGeometry, createSpriteMaterial } from '../../rendering/sprite';
import { seg } from '../animMath';
import { POPPER_CORD_H, POPPER_FOOT, POPPER_MOUTH, POPPER_SIZE, popperPalette } from './popperArt';
import { PopperFx, popperTexture } from './PopperFx';

/*
 * «Хлопушка» on a Матия: the popper in her front hand while the emote plays, the string to her
 * other hand before the bang, and the shot itself (PopperFx, in the room).
 *
 * The emote's own timeline (emotes.ts `popper`) says where the hands are; this follows it.
 */

/** Emote times (seconds), the same beats as emotes.ts `popper`. */
export const POPPER_T = { show: [1.1, 1.16], bang: 1.42, string: [1.12, 1.47], away: [3.0, 3.3], headLand: 3.3 } as const;
/** The popper's picture is this many heads tall (the author's cone is short and wide). */
const SIZE = 0.72;
/** Where the hand holds it, from its bottom (fraction of its height). */
const GRIP = 0.24;

export interface PopperHost {
  /** The group the Матия's parts live in (billboard space). */
  lift: THREE.Group;
  /** The arm holding the popper and the other one (their meshes, for draw order and depth). */
  arm(side: 'L' | 'R'): THREE.Mesh;
  /** Shoulder and hand tip of an arm, world space. */
  shoulder(side: 'L' | 'R'): THREE.Vector3;
  hand(side: 'L' | 'R'): THREE.Vector3;
  headTop(): THREE.Vector3;
  /** One head's height in billboard units. */
  headH(): number;
  /** The figure's feet, world space (the floor under her). */
  feet(): THREE.Vector3;
  /** The admin's /size. */
  scale(): number;
  /** The player's @nick (their own confetti colours); null for NPCs and previews. */
  nick(): string | null;
}

export class PopperProp {
  private readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly full = popperTexture('popper', 3);
  private readonly empty = popperTexture('popper-empty', 3);
  private readonly cord: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** The room's shared paper (PopperFx.acquire), taken on the first shot. */
  fx: PopperFx | null = null;
  private readonly mouth = new THREE.Vector3((POPPER_MOUTH.x - 0.5) * 0, 1 - POPPER_MOUTH.y - GRIP, 0);
  private readonly foot = new THREE.Vector3(0, 1 - POPPER_FOOT.y - GRIP, 0);

  constructor(private readonly host: PopperHost) {
    this.mesh = new THREE.Mesh(createSpriteGeometry(0.5, GRIP), createSpriteMaterial(this.full));
    this.mesh.material.alphaTest = 0.3;
    this.mesh.visible = false;
    this.mesh.name = 'popper';
    this.cord = new THREE.Mesh(createSpriteGeometry(0, 0.5), new THREE.MeshBasicMaterial({ map: popperTexture('popper-cord', 2), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.cord.visible = false;
    host.lift.add(this.mesh, this.cord);
  }

  private gone = false;

  /**
   * Each frame: `t` = the popper emote's time (null when it is not playing), `k` its envelope,
   * `side` the popper hand, `fired` = the emote's bang came this frame.
   */
  update(t: number | null, k: number, side: 'L' | 'R', fired: boolean, cameraYaw: number): void {
    const show = t === null ? 0 : seg(t, POPPER_T.show[0], POPPER_T.show[1]) * (1 - seg(t, POPPER_T.away[0], POPPER_T.away[1])) * Math.min(1, k * 2);
    this.mesh.visible = show > 0.01;
    if (this.mesh.visible) this.place(t!, show, side);
    this.cord.visible = this.mesh.visible && t! >= POPPER_T.string[0] && t! < POPPER_T.string[1];
    if (this.cord.visible) this.placeCord(side === 'R' ? 'L' : 'R');
    if (fired) this.shoot(t ?? POPPER_T.bang);
    this.fx?.step(cameraYaw);
  }

  private place(t: number, show: number, side: 'L' | 'R'): void {
    const host = this.host;
    const lift = host.lift;
    const hand = lift.worldToLocal(host.hand(side));
    const shoulder = lift.worldToLocal(host.shoulder(side));
    const dx = hand.x - shoulder.x;
    const len = Math.hypot(dx, hand.y - shoulder.y) || 1;
    // Mouth up, leaning the way the arm points (a fist round the cone, not a straight extension).
    const lean = Math.max(-1, Math.min(1, dx / len)) * 0.55;
    const h = host.headH() * SIZE * show;
    const m = this.mesh;
    m.scale.set(h * (POPPER_SIZE.w / POPPER_SIZE.h), h, 1);
    m.rotation.z = -lean;
    const arm = host.arm(side);
    // Just over the arm, at the arm's own depth in the billboard (behind the torso when it is).
    const armZ = lift.worldToLocal(arm.getWorldPosition(new THREE.Vector3())).z;
    m.position.set(hand.x, hand.y, armZ + 0.0012);
    m.renderOrder = arm.renderOrder + 0.0001;
    const tex = t >= POPPER_T.bang ? this.empty : this.full;
    if (m.material.map !== tex) {
      m.material.map = tex;
      m.material.needsUpdate = true;
    }
  }

  /** The string from the popper's foot to the other hand, taut: the author's stroke, stretched. */
  private placeCord(other: 'L' | 'R'): void {
    const lift = this.host.lift;
    this.mesh.updateMatrixWorld();
    const a = lift.worldToLocal(this.mesh.localToWorld(this.foot.clone()));
    const b = lift.worldToLocal(this.host.hand(other));
    const c = this.cord;
    c.position.set(a.x, a.y, this.mesh.position.z + 0.0005);
    c.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
    c.scale.set(Math.hypot(b.x - a.x, b.y - a.y), this.host.headH() * SIZE * (POPPER_CORD_H / POPPER_SIZE.h), 1);
    c.renderOrder = this.mesh.renderOrder + 0.00005;
  }

  private shoot(t: number): void {
    const host = this.host;
    // The shot goes where the popper points now.
    this.mesh.updateMatrixWorld(true);
    const mouth = this.mesh.localToWorld(this.mouth.clone());
    const below = this.mesh.localToWorld(this.mouth.clone().setY(this.mouth.y - 0.3));
    // Mostly up, and a little back over her own head: a fountain that rains round her.
    const lean = mouth.clone().sub(below).normalize();
    const over = host.headTop().sub(mouth).setY(0);
    const dir = new THREE.Vector3(0, 3, 0).addScaledVector(lean, 0.6).addScaledVector(over, 1.6).normalize();
    const world = host.lift.parent ? rootOf(host.lift) : host.lift;
    if (!this.fx || this.fx.group.parent !== world) {
      this.fx?.release();
      this.fx = PopperFx.acquire(world);
    }
    const fx = this.fx;
    fx.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(fx.group.matrixWorld).invert();
    const local = mouth.applyMatrix4(inv);
    const floor = host.feet().applyMatrix4(inv).y;
    // The aimed bit follows her crown (in the fx's space) while she is here.
    const target = () => (this.gone ? null : host.headTop().applyMatrix4(new THREE.Matrix4().copy(fx.group.matrixWorld).invert()));
    fx.shoot(local, dir.transformDirection(inv), floor, host.scale(), { land: POPPER_T.headLand - t, target }, popperPalette(host.nick()));
  }

  dispose(): void {
    this.gone = true;
    this.fx?.release();
    this.fx = null;
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.cord.geometry.dispose();
    this.cord.material.dispose();
    this.mesh.removeFromParent();
    this.cord.removeFromParent();
  }
}

/**
 * The room the Матия stands in: the paper is left there when she walks off. Two levels above her
 * own groups is the scene or the room's group; climbing to the top would also do, but a preview
 * (the character editor) has its own little scene.
 */
function rootOf(o: THREE.Object3D): THREE.Object3D {
  let top = o;
  while (top.parent) top = top.parent;
  return top;
}

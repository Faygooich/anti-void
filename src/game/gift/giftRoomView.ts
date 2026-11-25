import * as THREE from 'three';
import { createSpriteMaterial } from '../rendering/sprite';
import { GiftActor } from './giftActor';
import { drawGift, giftArt, type GiftArt } from './giftDraw';
import type { GiftBrainMode } from './giftBrain';
import type { ColorwayId } from './giftPencil';
import { GiftRig, LIFT } from './giftRig';
import { rng } from '../../ui/season/pencil';

/**
 * The New Year 2027 gift in a subspace, as its player sees it (nobody else has it): the same rig and
 * drawing as on the home screen, painted onto a canvas each frame and shown on an upright plane
 * turned to the camera, like a Матия. The room's server says where it is and what it does (GIFT);
 * here it is only drawn, moved smoothly between the server's words.
 */

/** How tall the gift stands with its legs, m (the author: up to a Матия's waist). */
export const GIFT_HEIGHT = 0.85;
/** Rig units in that height (box + legs + lid + bow). */
const RIG_TALL = LIFT + 44 + 22;
const UNITS_PER_M = RIG_TALL / GIFT_HEIGHT;
/** The canvas, rig units: room round the gift for a jump's arc, the lid flying off, the badge rising. */
const CAN_W = 180;
const CAN_H = 300;
const FOOT_Y = 270;
/** Canvas px per rig unit. */
const RES = 2;

export interface GiftState {
  id: string;
  gift: 1 | 2 | 3;
  x: number;
  z: number;
  vx: number;
  vz: number;
  mode: GiftBrainMode;
  count: number;
}

export class GiftRoomView {
  readonly mesh: THREE.Mesh;
  readonly id: string;
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly rig: GiftRig;
  private readonly actor: GiftActor;
  private readonly art: GiftArt;
  /** The last word from the server and when it came (performance.now). */
  private target: GiftState;
  private heardAt = performance.now();
  /** Where it is drawn (follows the target softly). */
  private shown: { x: number; z: number };
  private facing: 1 | -1 = 1;
  /** «1 из 3» over an opened gift (null = none). */

  constructor(
    first: GiftState,
  ) {
    this.id = first.id;
    this.target = first;
    this.shown = { x: first.x, z: first.z };
    this.canvas.width = CAN_W * RES;
    this.canvas.height = CAN_H * RES;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const w = CAN_W / UNITS_PER_M;
    const h = CAN_H / UNITS_PER_M;
    const geo = new THREE.PlaneGeometry(w, h);
    // the feet on the floor point
    geo.translate(0, h / 2 - (CAN_H - FOOT_Y) / UNITS_PER_M, 0);
    this.mesh = new THREE.Mesh(geo, createSpriteMaterial(this.texture));
    this.mesh.name = 'ny-gift';
    this.rig = new GiftRig(rng(71 + first.gift));
    this.actor = new GiftActor(this.rig, rng(91 + first.gift));
    this.actor.reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.art = giftArt(`gift${first.gift}` as ColorwayId);
    if (first.mode === 'spawn') this.actor.play('spawn');
    else this.rig.plantAll();
    this.mesh.position.set(first.x, 0, first.z);
  }

  /** Where it stands now (drawn). */
  get position(): { x: number; z: number } {
    return this.shown;
  }

  get opened(): boolean {
    return this.target.mode === 'open';
  }

  /** The server's word: its place, its way, a one-shot to play. */
  heard(s: GiftState, cue?: 'notice' | 'jump'): void {
    this.target = s;
    this.heardAt = performance.now();
    if (cue === 'notice' && !this.actor.busy) this.actor.play('notice');
    if (cue === 'jump') {
      const dur = 1.15;
      this.actor.play('jump', { to: { x: this.rig.pose.x + this.facing * 1.4 * UNITS_PER_M, y: this.rig.pose.y }, dur, height: 70 });
    }
  }

  /** Caught: the lid lifts (empty, or the badge rises out with the third). */
  open(count: number, badge: boolean, onBadgeOff: () => void): void {
    this.target = { ...this.target, mode: 'open', count };
    // then it vanishes (the author, 2026-11-25: no «N из 3»); the server sends GIFT_GONE after it
    this.actor.play(badge ? 'finale' : 'open', { onDone: () => this.actor.play('vanish') });
    // the badge leaves the box at 1.8 s of the finale (giftActor's beats): the award scene takes it on
    if (badge) setTimeout(onBadgeOff, 1800);
  }

  /** A click from too far: it teases (the bow on end), nothing is sent. */
  tease(): void {
    if (!this.actor.busy) this.actor.play('notice');
  }

  /** The world point of the badge as it leaves the box (for the award scene to start from). */
  badgePoint(): THREE.Vector3 {
    return new THREE.Vector3(this.shown.x, (LIFT + 44 + 40) / UNITS_PER_M, this.shown.z);
  }

  update(dt: number, cameraYaw: number): void {
    // Where the server says it is, run on by its speed for the moment since (never past 0.3 s).
    const ahead = Math.min(0.3, (performance.now() - this.heardAt) / 1000);
    const tx = this.target.x + this.target.vx * ahead;
    const tz = this.target.z + this.target.vz * ahead;
    const k = Math.min(1, dt * 10);
    this.shown = { x: this.shown.x + (tx - this.shown.x) * k, z: this.shown.z + (tz - this.shown.z) * k };
    this.mesh.position.set(this.shown.x, 0, this.shown.z);
    this.mesh.rotation.y = cameraYaw;
    // Its walk: as fast as it goes, facing the way it goes across the screen.
    const speed = Math.hypot(this.target.vx, this.target.vz);
    const across = this.target.vx * Math.cos(cameraYaw) - this.target.vz * Math.sin(cameraYaw);
    if (Math.abs(across) > 0.15 * speed && speed > 0.05) this.facing = across > 0 ? 1 : -1;
    if (!this.actor.busy) this.actor.state = this.target.mode === 'tired' ? 'tired' : 'move';
    const vx = speed > 0.05 ? this.facing * speed * UNITS_PER_M : 0;
    this.actor.update(dt, { vx, vy: 0 });
    this.draw();
  }

  private draw(): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    drawGift(ctx, this.rig, this.art, (CAN_W / 2) * RES, FOOT_Y * RES, RES);
    this.texture.needsUpdate = true;
  }

  /** Is it under this ray (its box and legs, not the empty canvas round it)? */
  pick(raycaster: THREE.Raycaster): boolean {
    const hit = raycaster.intersectObject(this.mesh, false)[0];
    if (!hit?.uv) return false;
    // canvas units from the feet: the gift is about 70 units wide and RIG_TALL high
    const ux = (hit.uv.x - 0.5) * CAN_W;
    const uy = (1 - hit.uv.y) * CAN_H;
    return Math.abs(ux) < 40 && uy > FOOT_Y - RIG_TALL - 14 && uy < FOOT_Y + 6;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}

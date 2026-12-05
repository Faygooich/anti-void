import * as THREE from 'three';
import type { NpcObject } from '../../types/subspace';
import type { TextureCache } from '../rendering/TextureCache';
import { ObjectView, STACK_GAP } from './ObjectView';
import { pathAt } from '../../model/path';
import { SpriteCharacterRenderer } from '../character/SpriteCharacterRenderer';
import { resolveProfile } from '../../model/profiles';
import { MOVEMENT } from '../../config/player';
import type { EmoteId } from '../../types/character';
import { billboardLean } from '../camera/billboardLean';

/** A number in 0..1 from a text, the same on every screen. */
function unit(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

/** How far below its spot a new NPC starts before floating up. */
const RISE_DISTANCE = 0.25;
/** The click box's width next to the figure's height. */
const BOX_WIDTH = 0.45;

/**
 * An NPC: the Матия it wears, walking its temperament's gait on a walk, facing the way it goes.
 * Its own picture is an invisible box the size of the figure, there to be clicked and to carry
 * speech bubbles over the head.
 */
export class NpcObjectView extends ObjectView<NpcObject> {
  private readonly pivot = new THREE.Group();
  private readonly tmp = new THREE.Vector3();
  private readonly tip = new THREE.Quaternion();
  private readonly tipEuler = new THREE.Euler();
  private readonly figure: SpriteCharacterRenderer;
  private facing: 1 | -1 = 1;
  /** The pose (sitting, lying) it is shown holding. */
  private shownPose: 'sit' | 'lie' | null = null;
  /** The last second its idle gag was rolled for. */
  private gagSecond = -1;

  /** Where the Матии in the room are (the game sets it): an NPC turns to the nearest. */
  static players: () => readonly { id: string; x: number; z: number }[] = () => [];

  constructor(textures: TextureCache, object: NpcObject) {
    super(textures, object);
    this.pictureHidden = true;
    this.group.remove(this.mesh);
    this.group.add(this.pivot);
    this.pivot.add(this.mesh);
    this.figure = new SpriteCharacterRenderer(textures, object.npc.character);
    // Its idle gags are rolled by the room's clock (below), the same on every screen.
    this.figure.setIdleGags(false);
    this.figure.castLampShadow();
    this.group.add(this.figure.root);
    this.init();
  }

  /** Which way the camera was from it last frame (its picture turns that way). */
  private yaw = 0;

  /** The top of its head in the world, this frame; seen «сверху» the figure lies back, the head with it. */
  headPoint(target: THREE.Vector3): void {
    const root = this.figure.root.position;
    const h = this.figure.height;
    const o = this.object;
    const lean = o.tilt.x || o.tilt.z ? 0 : billboardLean.value;
    const back = Math.sin(lean) * h;
    target.set(this.group.position.x - Math.sin(this.yaw) * back, root.y + Math.cos(lean) * h, this.group.position.z - Math.cos(this.yaw) * back);
  }

  protected anchor(): { x: number; y: number } {
    return { x: 0.5, y: 0 };
  }

  protected override frameSize(): { w: number; h: number } {
    const h = this.figure ? this.figure.height / Math.max(0.01, this.figure.root.scale.y) : 1.6;
    return { w: h * BOX_WIDTH, h };
  }

  protected placementKey(o: NpcObject): string {
    return `${o.position.x}|${o.position.y}|${o.position.z}`;
  }

  protected layout(): void {
    const o = this.object;
    // Called once by the base before the figure exists.
    if (this.figure && this.figure.data !== o.npc.character) this.figure.setCharacter(o.npc.character);
    this.setAnchor(0.5, 0);
    this.px.target = o.position.x;
    this.py.target = o.position.y;
    this.pz.target = o.position.z;
    this.mesh.position.z = this.stack * STACK_GAP;
  }

  protected frameUpdate(dt: number, camera: THREE.Camera): void {
    const o = this.object;
    // On a walk: where the walk is now, by the authority's clock (the same on every screen).
    let speed = 0;
    let dirX = 0;
    let dirZ = 0;
    if (o.path) {
      const p = pathAt(o.path, ObjectView.clock());
      this.px.target = p.x;
      this.px.snap(p.x);
      this.pz.target = p.z;
      this.pz.snap(p.z);
      // Waiting for someone to step out of its way: standing, still facing where it goes.
      if (!p.done && o.path.pausedAt === undefined) {
        speed = o.path.speed;
        dirX = p.dx;
        dirZ = p.dz;
      }
    }
    const rise = (1 - Math.min(1, this.appear.value)) * RISE_DISTANCE;
    const y = this.py.update(dt);
    this.group.position.set(this.px.update(dt), 0, this.pz.update(dt));
    this.pivot.position.y = y - rise;

    camera.getWorldPosition(this.tmp);
    const yaw = Math.atan2(this.tmp.x - this.group.position.x, this.tmp.z - this.group.position.z);
    this.yaw = yaw;
    // The click box turns to the camera like the figure does (and leans back with it, seen «сверху»).
    this.pivot.rotation.set(o.tilt.x || o.tilt.z ? 0 : -billboardLean.value, yaw, 0, 'YXZ');
    // Tipped over (lying, fallen) after facing the camera: the figure and its click box together.
    const rad = Math.PI / 180;
    if (o.tilt.x || o.tilt.z) this.pivot.quaternion.multiply(this.tip.setFromEuler(this.tipEuler.set(o.tilt.x * rad, 0, o.tilt.z * rad, 'YXZ')));
    this.figure.tip(o.tilt.x, o.tilt.z, yaw);
    // Screen-right is the camera's right: a walk towards it faces right.
    if (speed > 0) this.faceAlong(dirX, dirZ, yaw);
    else this.faceNearest(yaw);
    const r = this.figure;
    this.holdPose(speed);
    this.rollIdleGag(speed);
    r.setSize(this.shown.scale);
    r.root.position.set(0, this.pivot.position.y, 0);
    r.root.visible = o.visible || this.editorMode;
    const profile = resolveProfile(r.data);
    r.update(dt, { speed, walkSpeed: MOVEMENT.walkSpeed * profile.walkSpeed, motion: speed > 0 ? 'walk' : 'idle', grounded: true, facing: this.facing, cameraYaw: yaw, cameraPos: camera.getWorldPosition(this.tmp), lift: 0 });
  }

  private faceAlong(dx: number, dz: number, yaw: number): void {
    const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    if (Math.abs(side) > 1e-3) this.facing = side > 0 ? 1 : -1;
  }

  /** Standing in a state that looks at players: turned to the nearest within its reach (talking: to whom it talks with). */
  private faceNearest(yaw: number): void {
    const o = this.object;
    const talk = o.npc.live?.talk;
    const partner = talk ? NpcObjectView.players().find((p) => p.id === talk) : undefined;
    if (partner) return this.faceAlong(partner.x - this.group.position.x, partner.z - this.group.position.z, yaw);
    const state = o.npc.brain.states.find((s) => s.id === o.npc.live?.state);
    if (!state?.lookAtPlayer || o.npc.live?.pose) return;
    let best: { x: number; z: number } | null = null;
    let bestD = state.lookRadius;
    for (const p of NpcObjectView.players()) {
      const d = Math.hypot(p.x - this.group.position.x, p.z - this.group.position.z);
      if (d < bestD && d > 0.05) {
        bestD = d;
        best = p;
      }
    }
    if (best) this.faceAlong(best.x - this.group.position.x, best.z - this.group.position.z, yaw);
  }

  /** Sitting or lying as the room has it: sits down once, and gets up when the pose is gone. */
  private holdPose(speed: number): void {
    const pose = speed > 0 ? null : (this.object.npc.live?.pose ?? null);
    if (pose === this.shownPose) return;
    if (pose) this.figure.playEmote(pose === 'lie' ? 'lieDown' : 'sitDown');
    else if (this.shownPose && speed === 0) this.figure.stopEmote();
    this.shownPose = pose;
  }

  /** Once a second, by the room's clock: maybe an idle gag of its temperament (every screen rolls the same). */
  private rollIdleGag(speed: number): void {
    const o = this.object;
    const second = Math.floor(ObjectView.clock() / 1000);
    if (second === this.gagSecond) return;
    this.gagSecond = second;
    if (!o.npc.idle || speed > 0 || this.shownPose || this.figure.emote) return;
    const profile = resolveProfile(o.npc.character);
    const pool = profile.idleGags ?? profile.emotes;
    if (!pool.length || unit(`${o.id}:${second}`) >= profile.idleEmoteChance) return;
    this.figure.playEmote(pool[Math.floor(unit(`${second}:${o.id}`) * pool.length)]!);
  }

  /** Plays an emote (a rule's «Эмоция NPC»). */
  playEmote(id: string): void {
    // A rule's emote ends the loop an earlier one left; the seat of the NPC's own state stays under it.
    this.figure.playEmote(id as EmoteId, !this.shownPose);
  }

  override dispose(): void {
    this.figure.dispose();
    this.figure.root.removeFromParent();
    super.dispose();
  }
}

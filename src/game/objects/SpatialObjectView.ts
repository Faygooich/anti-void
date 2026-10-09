import * as THREE from 'three';
import { DEFAULT_SHADOW } from '../../model/subspace';
import type { SpatialObject } from '../../types/subspace';
import { withAmbience } from '../ambience/lightingChunk';
import type { TextureCache } from '../rendering/TextureCache';
import { LAYER_GAP, ObjectView, STACK_GAP } from './ObjectView';
import { pathAt } from '../../model/path';
import { SpriteCharacterRenderer } from '../character/SpriteCharacterRenderer';
import { resolveProfile } from '../../model/profiles';
import { MOVEMENT } from '../../config/player';
import type { EmoteId } from '../../types/character';

/** How far below its spot a new object starts before floating up. */
const RISE_DISTANCE = 0.25;

/** A flat sprite standing in the room, turning towards the camera (fully, yaw-only or not at all). */
export class SpatialObjectView extends ObjectView<SpatialObject> {
  private readonly pivot = new THREE.Group();
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly tmp = new THREE.Vector3();
  private npc: SpriteCharacterRenderer | null = null;
  private npcFacing: 1 | -1 = 1;

  constructor(textures: TextureCache, object: SpatialObject) {
    super(textures, object);
    this.group.remove(this.mesh);
    this.group.add(this.pivot);
    this.pivot.add(this.mesh);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      withAmbience(new THREE.MeshBasicMaterial({ map: textures.shadowTexture(), transparent: true, depthWrite: false, opacity: 0 })),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = -0.5;
    this.group.add(this.shadow);
    this.init();
  }

  protected anchor(): { x: number; y: number } {
    return this.object.anchor;
  }

  protected placementKey(o: SpatialObject): string {
    return `${o.position.x}|${o.position.y}|${o.position.z}`;
  }

  protected layout(): void {
    const o = this.object;
    this.bindNpc();
    this.setAnchor(o.anchor.x, o.anchor.y);
    this.px.target = o.position.x;
    this.py.target = o.position.y;
    this.pz.target = o.position.z;
    const w = o.size.w * o.scale;
    const sh = o.shadow ?? DEFAULT_SHADOW;
    this.shadow.scale.set(Math.max(0.3, w * 0.9) * sh.width || 1e-3, Math.max(0.2, w * 0.35) * sh.depth || 1e-3, 1);
    this.shadow.position.x = sh.x;
    this.shadow.position.z = sh.z;
    // A fixed sprite can lie on the floor or against a wall: it wins the depth tie by bias, with only
    // a hair per object under it. Billboards step towards the viewer instead: a stable order, no flicker.
    const fixed = o.billboard === 'none';
    this.mesh.position.z = fixed ? this.layer * LAYER_GAP : this.stack * STACK_GAP;
    this.biasDepth(fixed);
  }

  protected frameUpdate(dt: number, camera: THREE.Camera): void {
    const o = this.object;
    // On a walk: where the walk is now, by the authority's clock (the same on every screen).
    let walking = 0;
    let dirX = 0;
    let dirZ = 0;
    if (o.path) {
      const p = pathAt(o.path, ObjectView.clock());
      this.px.target = p.x;
      this.px.snap(p.x);
      this.pz.target = p.z;
      this.pz.snap(p.z);
      if (!p.done) {
        walking = o.path.speed;
        dirX = p.dx;
        dirZ = p.dz;
      }
    }
    const rise = (1 - Math.min(1, this.appear.value)) * RISE_DISTANCE;
    const y = this.py.update(dt);
    this.group.position.set(this.px.update(dt), 0, this.pz.update(dt));
    this.pivot.position.y = y - rise;
    this.shadow.position.y = 0.01 + this.stack * 0.0005;
    const sh = o.shadow ?? DEFAULT_SHADOW;
    this.shadow.material.opacity = sh.on ? this.mesh.material.opacity * sh.opacity * Math.max(0, 1 - y / 1.5) : 0;
    this.shadow.visible = this.shadow.material.opacity > 0.005 && !this.npc;

    if (o.billboard === 'full') {
      this.pivot.quaternion.copy(camera.quaternion);
    } else if (o.billboard === 'yaw') {
      camera.getWorldPosition(this.tmp);
      this.pivot.rotation.set(0, Math.atan2(this.tmp.x - this.group.position.x, this.tmp.z - this.group.position.z), 0);
    } else {
      // Turned around y, then tipped forwards/back (x) and sideways (z) — lying flat is x = -90°.
      const rad = Math.PI / 180;
      this.pivot.rotation.set(o.tilt.x * rad, this.shown.rotation * rad, o.tilt.z * rad, 'YXZ');
    }
    if (o.billboard !== 'none') this.mesh.rotation.z = (-this.shown.rotation * Math.PI) / 180;
    else this.mesh.rotation.z = 0;
    this.updateNpc(dt, camera, walking, dirX, dirZ);
  }

  /** An NPC: the Матия it wears, walking its temperament's gait when on a walk, facing the way it goes. */
  private updateNpc(dt: number, camera: THREE.Camera, speed: number, dirX: number, dirZ: number): void {
    const r = this.npc;
    if (!r) return;
    camera.getWorldPosition(this.tmp);
    const yaw = Math.atan2(this.tmp.x - this.group.position.x, this.tmp.z - this.group.position.z);
    // Screen-right is the camera's right: a walk towards it faces right.
    if (speed > 0) {
      const side = dirX * Math.cos(yaw) - dirZ * Math.sin(yaw);
      if (Math.abs(side) > 1e-3) this.npcFacing = side > 0 ? 1 : -1;
    }
    r.root.position.set(0, this.pivot.position.y, 0);
    r.root.visible = this.object.visible || this.editorMode;
    const profile = resolveProfile(r.data);
    r.update(dt, { speed, walkSpeed: MOVEMENT.walkSpeed * profile.walkSpeed, motion: speed > 0 ? 'walk' : 'idle', grounded: true, facing: this.npcFacing, cameraYaw: yaw, lift: 0 });
  }

  /** The Матия an NPC wears: made, changed or dropped with the object's data. */
  private bindNpc(): void {
    const npc = this.object.npc;
    this.pictureHidden = !!npc;
    if (!npc) {
      this.npc?.dispose();
      this.npc?.root.removeFromParent();
      this.npc = null;
      return;
    }
    if (!this.npc) {
      this.npc = new SpriteCharacterRenderer(this.textures, npc.character);
      this.group.add(this.npc.root);
    } else if (this.npc.data !== npc.character) this.npc.setCharacter(npc.character);
  }

  /** An NPC plays an emote (a rule's «Эмоция NPC»). */
  playEmote(id: string): void {
    this.npc?.playEmote(id as EmoteId);
  }

  override dispose(): void {
    this.npc?.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    super.dispose();
  }
}

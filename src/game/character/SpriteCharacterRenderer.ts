import * as THREE from 'three';
import { RENDER } from '../../config/render';
import { resolveProfile } from '../../model/profiles';
import { BONE_ORDER, SKELETON } from '../../model/skeleton';
import type { BodyPartId, CharacterData, EmoteId, FrameState } from '../../types/character';
import { Spring } from '../../ui/motion/spring';
import { softSpring } from '../../ui/motion/tokens';
import type { SpriteTexture, TextureCache } from '../rendering/TextureCache';
import { createSpriteMaterial, setAnchor, setFrameUV, setUvRect, sheetSize } from '../rendering/sprite';
import { CharacterAnimator, type MotionInput, type Pose } from './CharacterAnimator';
import { CharacterFx } from './CharacterFx';
import { computeLayout, type CharacterLayout } from './layout';

/** Depth step between layers inside the billboard, metres — enough to sort, too small to see. */
const LAYER_DEPTH = 0.02;
/**
 * Parts on the same layer (both legs, both arms) still get their own depth, in bone order, so
 * overlapping ones never z-fight. BONE_ORDER.length × this stays below one LAYER_DEPTH.
 */
const TIE_DEPTH = 0.0025;
/** Two Матии standing in one spot get slightly different depths, so they never flicker. */
const INSTANCE_DEPTH_JITTER = 0.03;

interface PartNode {
  joint: THREE.Group;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  texture: SpriteTexture | null;
  textureKey: string;
  unsubscribe: (() => void) | null;
  frameCount: number;
  vertical: boolean;
  fps: number;
  frames: Record<FrameState, number[]>;
  flipX: boolean;
  shownFrame: number;
}

export interface CharacterFrameInput extends MotionInput {
  /** Camera orbit angle — the billboard turns to face it. */
  cameraYaw: number;
  /** Jump height above the floor, metres. */
  lift: number;
}

/**
 * Draws any Матия (or any character built from the same skeleton) as camera-facing sprite parts
 * that move independently. Reused by the game (local and remote players) and the editor preview.
 * One quad + one material per part; textures are shared through the TextureCache.
 */
export class SpriteCharacterRenderer {
  readonly root = new THREE.Group();
  private readonly scaleGroup = new THREE.Group();
  private readonly billboard = new THREE.Group();
  private readonly lift = new THREE.Group();
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly nodes = {} as Record<BodyPartId, PartNode>;
  private readonly animator: CharacterAnimator;
  private readonly facing = new Spring(1, softSpring);
  private readonly fx = new CharacterFx();
  /** Cuts the figure at the floor while an emote sinks it below (stairs down, diving). */
  private readonly floorClip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly floorClipList = [this.floorClip];
  private clipping = false;
  private readonly tmp = new THREE.Vector3();
  private character: CharacterData;
  private layoutCache: CharacterLayout;

  constructor(
    private readonly textures: TextureCache,
    character: CharacterData,
  ) {
    this.character = character;
    this.layoutCache = computeLayout(character);
    this.animator = new CharacterAnimator(resolveProfile(character));

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: textures.shadowTexture(), transparent: true, depthWrite: false, opacity: RENDER.contactShadowOpacity }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    this.shadow.renderOrder = -1000;

    this.root.add(this.shadow, this.scaleGroup, this.fx.group);
    // A Group's renderOrder keeps this Матия's parts together when sorting (see `setDrawOrder`).
    this.root.renderOrder = 1;
    this.scaleGroup.add(this.billboard);
    this.billboard.add(this.lift);
    this.lift.position.z = Math.random() * INSTANCE_DEPTH_JITTER;

    for (const id of BONE_ORDER) {
      const joint = new THREE.Group();
      joint.name = `joint:${id}`;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), createSpriteMaterial(new THREE.Texture()));
      mesh.name = `part:${id}`;
      joint.add(mesh);
      this.nodes[id] = {
        joint,
        mesh,
        texture: null,
        textureKey: '',
        unsubscribe: null,
        frameCount: 1,
        vertical: false,
        fps: 8,
        frames: { idle: [], walk: [], run: [], jump: [] },
        flipX: false,
        shownFrame: -1,
      };
    }
    for (const id of BONE_ORDER) {
      const parent = SKELETON[id].parent;
      (parent === 'root' ? this.lift : this.nodes[parent].joint).add(this.nodes[id].joint);
    }
    this.setCharacter(character);
  }

  get data(): CharacterData {
    return this.character;
  }

  /** Top of the head in world units above the feet (for name labels and camera occlusion). */
  get height(): number {
    return this.layoutCache.totalHeight * this.character.proportions.height;
  }

  /** Rebuilds after any edit; unchanged textures are kept. */
  setCharacter(character: CharacterData): void {
    this.character = character;
    this.layoutCache = computeLayout(character);
    this.animator.setProfile(resolveProfile(character));
    this.animator.setArtForward(character.artFacing === 'left' ? -1 : 1);
    this.scaleGroup.scale.setScalar(character.proportions.height);
    const layout = this.layoutCache;
    for (const id of BONE_ORDER) {
      const part = layout.parts[id];
      const node = this.nodes[id];
      const src = character.parts[part.source];
      node.joint.visible = part.visible;
      node.joint.position.set(part.joint.x, id === 'torso' ? layout.hipY : part.joint.y, 0);
      node.mesh.scale.set(part.width, part.height, 1);
      // Absolute depth inside the billboard = layer (joints themselves sit at z = 0).
      const index = BONE_ORDER.indexOf(id);
      node.mesh.position.z = part.layer * LAYER_DEPTH + index * TIE_DEPTH;
      // A fixed draw order inside the Матия: soft (semi-transparent) edges never flicker as the
      // parts swing and their distances to the camera trade places.
      node.mesh.renderOrder = part.layer * BONE_ORDER.length + index;
      setAnchor(node.mesh.geometry, part.anchor.x, part.anchor.y);
      // Without an image the placeholder is a single frame, whatever the sheet settings say.
      const hasImage = src.sprite.assetId !== null;
      node.frameCount = hasImage ? src.sprite.frameCount : 1;
      node.fps = src.sprite.fps;
      node.frames = hasImage ? src.frames : { idle: [], walk: [], run: [], jump: [] };
      node.flipX = part.flipX;
      node.shownFrame = -1;
      node.vertical = !!src.sprite.vertical;
      const sheet = sheetSize(src.sprite, node.frameCount);
      this.bindTexture(node, part.source, src.sprite.assetId, src.sprite.pixelArt, sheet.w, sheet.h);
    }
    const torso = layout.parts.torso;
    this.shadow.scale.set(Math.max(0.5, torso.width * 1.5) * character.proportions.height, 0.45 * character.proportions.height, 1);
  }

  private bindTexture(node: PartNode, shape: BodyPartId, assetId: string | null, pixelArt: boolean, w: number, h: number): void {
    const key = `${assetId ?? shape}|${pixelArt}|${w}x${h}`;
    if (key === node.textureKey) return;
    node.unsubscribe?.();
    node.texture?.release();
    const tex = this.textures.acquire(assetId, pixelArt, shape, w, h);
    node.texture = tex;
    node.textureKey = key;
    node.mesh.material.map = tex.texture;
    node.mesh.material.needsUpdate = true;
    node.unsubscribe = tex.onChange((t) => {
      node.mesh.material.map = t;
      node.mesh.material.needsUpdate = true;
      node.shownFrame = -1;
    });
  }

  /** Several Матии: the caller orders them back to front so they draw as whole figures. */
  setDrawOrder(order: number): void {
    this.root.renderOrder = order;
  }

  playEmote(id: EmoteId): void {
    this.animator.playEmote(id);
  }

  get emote(): EmoteId | null {
    return this.animator.currentEmote;
  }

  update(dt: number, input: CharacterFrameInput): void {
    const pose = this.animator.step(dt, input);
    this.billboard.rotation.y = input.cameraYaw;
    // Art drawn looking left is mirrored, so the Матия always faces where it walks.
    this.facing.target = input.facing * (this.character.artFacing === 'left' ? -1 : 1);
    this.billboard.scale.x = this.facing.update(dt) * pose.spin;
    this.applyPose(pose, input.lift);
    this.updateFrames(pose.frameState);
    for (const ev of this.animator.fx.splice(0)) this.fx.spawn(ev, this.height);
    this.fx.update(dt);
    const fade = Math.max(0, 1 - input.lift / 2);
    this.shadow.material.opacity = RENDER.contactShadowOpacity * fade;
  }

  private applyPose(pose: Pose, lift: number): void {
    const n = this.nodes;
    const layout = this.layoutCache;
    // The whole figure tilts around a point `figurePivot` above the feet (lying down, somersaults).
    const h = this.character.proportions.height;
    const r = pose.figureRot;
    const c = pose.figurePivot;
    this.lift.rotation.z = r;
    this.lift.position.x = (c * Math.sin(r)) / h;
    this.lift.position.y = (lift + pose.bodyY + pose.figureY + c * (1 - Math.cos(r))) / h;
    const clip = pose.figureY < -0.001;
    if (clip) this.floorClip.constant = -this.root.getWorldPosition(this.tmp).y;
    if (clip !== this.clipping) {
      this.clipping = clip;
      for (const id of BONE_ORDER) {
        n[id].mesh.material.clippingPlanes = clip ? this.floorClipList : null;
        n[id].mesh.material.needsUpdate = true;
      }
    }
    n.torso.joint.rotation.z = pose.bodyRot;
    n.torso.joint.scale.set(1 / Math.sqrt(Math.max(0.5, pose.squash)), pose.squash, 1);
    n.head.joint.rotation.z = pose.headRot;
    n.head.joint.position.y = layout.parts.head.joint.y + pose.headY;
    n.leftArm.joint.rotation.z = pose.armL;
    n.rightArm.joint.rotation.z = pose.armR;
    n.leftLeg.joint.rotation.z = pose.legL;
    n.rightLeg.joint.rotation.z = pose.legR;
    n.tail.joint.rotation.z = pose.tail;
  }

  private updateFrames(state: FrameState): void {
    const t = this.animator.frameTime;
    for (const id of BONE_ORDER) {
      const node = this.nodes[id];
      const anim = node.texture?.anim;
      if (anim) {
        // An animated GIF part plays by its own timing, whatever the Матия is doing.
        const f = anim.frameAt(t);
        if (f === node.shownFrame) continue;
        node.shownFrame = f;
        setUvRect(node.mesh.geometry, anim.frames[f]!, node.flipX);
        continue;
      }
      // An empty list means "cycle through the whole sheet"; one frame means a still image.
      const list = node.frames[state].length ? node.frames[state] : node.frames.idle.length && state === 'idle' ? node.frames.idle : null;
      const frame = list ? list[Math.floor(t * node.fps) % list.length]! : Math.floor(t * node.fps) % node.frameCount;
      if (frame === node.shownFrame) continue;
      node.shownFrame = frame;
      setFrameUV(node.mesh.geometry, frame, node.frameCount, node.flipX, node.vertical);
    }
  }

  dispose(): void {
    for (const id of BONE_ORDER) {
      const node = this.nodes[id];
      node.unsubscribe?.();
      node.texture?.release();
      node.mesh.geometry.dispose();
      node.mesh.material.dispose();
    }
    this.fx.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.root.removeFromParent();
  }
}

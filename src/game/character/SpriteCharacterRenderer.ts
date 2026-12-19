import * as THREE from 'three';
import { RENDER } from '../../config/render';
import { resolveProfile } from '../../model/profiles';
import { BONE_ORDER, SKELETON } from '../../model/skeleton';
import type { Activity, AnimationProfile, BodyPartId, CharacterData, EmoteId, FrameState } from '../../types/character';
import { MAX_EXTRA_PARTS } from '../../types/character';
import type { PlaceholderShape } from '../rendering/placeholders';
import { Spring } from '../../ui/motion/spring';
import { softSpring } from '../../ui/motion/tokens';
import { withAmbience } from '../ambience/lightingChunk';
import { LampShadow } from '../ambience/lampShadow';
import { castRealShadow, setShadowBias } from '../ambience/realShadows';
import { graphicsPref } from '../graphics';
import { billboardLean } from '../camera/billboardLean';
import type { SpriteTexture, TextureCache } from '../rendering/TextureCache';
import type { HeldItem } from '../../types/interaction';
import { createSpriteGeometry, createSpriteMaterial, setAnchor, setFrameUV, setUvRect, sheetSize } from '../rendering/sprite';
import { setEdgeDepth, withEdgeDepth } from '../rendering/edgeDepth';
import { setSmudge, withSmudge, type Smudge } from '../oob/smudge';
import { setSkyFill, withSkyFill } from '../lowerspace/skyFill';
import type { SkyAtlas } from '../lowerspace/spaceGenerator';
import { CharacterAnimator, type AnimPin, type CharacterFxEvent, type MotionInput, type Pose, type PoseOverlay } from './CharacterAnimator';
import { CUSTOM_PARTICLES, type ParticleKey } from '../../model/particles';
import { CharacterFx } from './CharacterFx';
import { PopperProp } from './popper/PopperProp';
import { popperHand } from './emotes';
import { RedrawFx, type PartRect } from './RedrawFx';
import { penLoop, traceOutlines, type Pt } from './silhouette';
import { redrawStyle } from '../../model/redraw';
import { kolpakForNow } from '../../model/kolpak';
import { seasonStore } from '../../app/season';
import type { EmoteTable } from './emoteTable';
import { computeLayout, type CharacterLayout } from './layout';
import { arcPoint, ARM_TIE, armOnTop, computeRig, DEFAULT_RIG, limbLength, type Rig } from './rig';
import type { StyleTable } from './styleTable';

/** Depth step between layers inside the billboard, metres — enough to sort, too small to see. */
const LAYER_DEPTH = 0.02;
/**
 * Parts on the same layer (both legs, both arms) still get their own depth, in bone order, so
 * overlapping ones never z-fight. BONE_ORDER.length × this stays below one LAYER_DEPTH.
 */
const TIE_DEPTH = 0.02 / (BONE_ORDER.length + MAX_EXTRA_PARTS + 1);
/** A thing held in the hand is this many heads tall. */
const HELD_SIZE = 0.75;
/** A thing worn on the head fits into this many head widths and heights... */
const WORN_W = 0.95;
const WORN_H = 0.9;
/** ...and stands on this point of the head (0 = its centre, 0.5 = its top), sinking into the crown. */
const WORN_SEAT = 0.28;
/** In a stack each thing sinks this much of its height into the one below. */
const WORN_OVERLAP = 0.1;

/** A loaded picture's width to height (1 until it loads). */
function aspectOf(texture: SpriteTexture): number {
  const img = texture.texture.image as { width?: number; height?: number } | undefined;
  if (!img?.width || !img.height) return 1;
  // A GIF's texture is an atlas of frames: the shape of one frame counts.
  const f = texture.anim?.frames[0];
  return f ? (img.width * (f.u1 - f.u0)) / (img.height * (f.v1 - f.v0)) : img.width / img.height;
}
/** Two Матии standing in one spot get slightly different depths, so they never flicker. */
const INSTANCE_DEPTH_JITTER = 0.03;
/** Part layers run -MAX_LAYER..MAX_LAYER (see the character schema). */
const MAX_LAYER = 20;
/** Places on one layer: the bones, then the own parts («Своя часть»). */
const SLOTS = BONE_ORDER.length + MAX_EXTRA_PARTS;
/** Draw-order ranks inside one Матия: every layer × every place on it. */
const PART_RANKS = (2 * MAX_LAYER + 1) * SLOTS;
const NO_FRAMES: Record<FrameState, number[]> = { idle: [], walk: [], run: [], jump: [] };
/** Rows of the strip an arm or leg is drawn on, so it can curve smoothly. */
const LIMB_ROWS = 24;
/** Height of the mask the «Перерисовка» outline is traced on, px. */
const OUTLINE_MASK = 150;
/** The order the «Перерисовка» pen goes round the parts. */
const REDRAW_ORDER: readonly BodyPartId[] = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'tail', 'hat', 'kolpak'];
const LIMBS: readonly BodyPartId[] = ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

/**
 * Lays a limb image along an arc: the part above the pivot stays straight, below it the strip
 * curls by `bend` radians in total by the tip, and the length shrinks by `scale`. Positions are in
 * joint units (no mesh scale).
 */
function curveLimb(geo: THREE.PlaneGeometry, ax: number, ay: number, w: number, h0: number, bend: number, scale: number, elbow = 0): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  // Foreshortening shrinks the limb along its length only.
  const h = h0 * scale;
  const L = limbLength(ay, h);
  const rows = pos.count / 2;
  for (let iy = 0; iy < rows; iy++) {
    const v = 1 - iy / (rows - 1); // image height of this row, 0 = bottom
    const d = (ay - v) * h; // distance below the pivot along the limb
    const c = d > 0 ? arcPoint(L, bend, d, elbow) : { x: 0, y: -d, angle: 0 };
    const nx = Math.cos(c.angle);
    const ny = Math.sin(c.angle);
    for (let ix = 0; ix < 2; ix++) {
      const off = (ix - ax) * w;
      pos.setXY(iy * 2 + ix, c.x + off * nx, c.y + off * ny);
    }
  }
  pos.needsUpdate = true;
  geo.computeBoundingSphere();
}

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
  /** Arms and legs: drawn on a strip that curves (see curveLimb). */
  limb: { ax: number; ay: number; w: number; h: number; bend: number; scale: number; elbow: number } | null;
  /** Rest draw layer and the one currently shown (arms move behind the torso or over the head). */
  layer: number;
  shownLayer: number;
  /** Its place among the parts on one layer (ties in depth and draw order). */
  slot: number;
}

/**
 * An own part («Своя часть»): its joint hangs on a `ghost` of the body part it moves with, a
 * sibling of that part's joint that copies its motion `swing` times as much (or on the figure).
 */
interface ExtraNode extends PartNode {
  id: string;
  ghost: THREE.Group;
  follows: BodyPartId | null;
  swing: number;
}

export interface CharacterFrameInput extends MotionInput {
  /** Camera orbit angle — the billboard turns to face it. */
  cameraYaw: number;
  /**
   * Where the camera is (world). Given, the depth between her layers points at it, so seen from
   * above an arm on layer 10 stays on the torso on layer 5 instead of sliding up off it. Left out
   * (the editor, the home screen: seen straight from the front), the depth is level as before.
   */
  cameraPos?: THREE.Vector3;
  /** Jump height above the floor, metres. */
  lift: number;
}

const TIP_UP = new THREE.Vector3(0, 1, 0);
const FACE_AT = new THREE.Vector3();
const FACE_M = new THREE.Matrix4();
/** The camera is never taken as more than this far over her (rad): the card stays invertible. */
const FACE_MAX_PITCH = 1.45;
const TIP_FACE = new THREE.Quaternion();
const TIP_Q = new THREE.Quaternion();
const TIP_EULER = new THREE.Euler();
/** «Реалистичный свет»: how far in front of herself a Матия ignores shadow (m): about her height, so her head never shadows her arm. */
const MATIA_SHADOW_BIAS = 0.9;
/** How much of the blot under her stays when lamps cast real shadows too. */
const BLOT_WITH_SHADOWS = 0.55;
const ZERO2 = new THREE.Vector2();

function newNode(name: string, isLimb: boolean, slot: number): PartNode {
  const joint = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, isLimb ? LIMB_ROWS : 1), withEdgeDepth(withSkyFill(withSmudge(createSpriteMaterial(new THREE.Texture())))));
  mesh.name = name;
  joint.add(mesh);
  return {
    joint,
    mesh,
    texture: null,
    textureKey: '',
    unsubscribe: null,
    frameCount: 1,
    vertical: false,
    fps: 8,
    frames: NO_FRAMES,
    flipX: false,
    shownFrame: -1,
    limb: isLimb ? { ax: 0.5, ay: 1, w: 1, h: 1, bend: Number.NaN, scale: 1, elbow: 0 } : null,
    layer: 0,
    shownLayer: Number.NaN,
    slot,
  };
}

function disposeNode(node: PartNode): void {
  node.unsubscribe?.();
  node.texture?.release();
  node.mesh.geometry.dispose();
  node.mesh.material.dispose();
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
  /** «Тени от ламп»: only figures in a room cast one (castLampShadow). */
  private lampShadow: LampShadow | null = null;
  private readonly nodes = {} as Record<BodyPartId, PartNode>;
  /** Her own parts («Своя часть»), in the order of character.extras. */
  private extras: ExtraNode[] = [];
  private opacity = 1;
  private readonly animator: CharacterAnimator;
  private readonly facing = new Spring(1, softSpring);
  private readonly fx = new CharacterFx();
  /** «Хлопушка»: the popper in the hand and its paper in the room, made the first time it is played. */
  private popper: PopperProp | null = null;
  /** Whose Матия this is (@nick without the @): the «Хлопушка» paper takes its colours from it. */
  popperNick: string | null = null;
  /** «Перерисовка», made the first time a Матия is drawn in (it needs a canvas). */
  private redraw: RedrawFx | null = null;
  /** The next Матия's pictures, held from the scribble on so they load while the old one is crossed out. */
  private preload: SpriteTexture[] = [];
  /** Where the outline's mask is drawn (made once). */
  private outlineCanvas: HTMLCanvasElement | null = null;
  /** The owner's particle pictures, held while this character shows them. */
  private particleImages = new Map<ParticleKey, { assetId: string; texture: SpriteTexture }>();
  /** Cuts the figure at the floor while an emote sinks it below (stairs down, diving). */
  private readonly floorClip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly floorClipList = [this.floorClip];
  private clipping = false;
  private readonly tmp = new THREE.Vector3();
  private character: CharacterData;
  /** The Матия as she was given (before the колпак's season check), to draw again when the season turns. */
  private given: CharacterData | null = null;
  private offSeason: () => void = () => {};
  /** Parts kept out of sight for a moment whatever the Матия says (the колпак until its gift's picture lands on her). */
  private readonly hiddenParts = new Set<BodyPartId>();
  private layoutCache: CharacterLayout;
  /** This Матия's rig, for the arms' draw order. */
  private armRig: Rig = DEFAULT_RIG;
  /** Which arm is drawn over the other while they share a layer (see armOnTop). */
  private armTop: 'L' | 'R' = 'R';
  private armTopLefty = false;
  /** Temperament numbers shown instead of the Матия's own (see setProfileOverride). */
  private profileOverride: AnimationProfile | null = null;
  /** The thing in the right hand: a picture at the hand, drawn just over the arm. */
  /** Top of the things worn on the head, in world units above the feet (0 = none). */
  private wornTop = 0;
  private held: { key: string; onHead: boolean; parts: { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; texture: SpriteTexture; unsub: () => void; shownFrame: number }[] } | null = null;

  constructor(
    private readonly textures: TextureCache,
    character: CharacterData,
  ) {
    this.character = character;
    this.layoutCache = computeLayout(character);
    this.animator = new CharacterAnimator(resolveProfile(character));

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      withAmbience(new THREE.MeshBasicMaterial({ map: textures.shadowTexture(), transparent: true, depthWrite: false, opacity: RENDER.contactShadowOpacity })),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    // Right after the floor (a see-through surface at -1, see RoomView): before it, the floor hid it.
    this.shadow.renderOrder = -0.95;

    this.root.add(this.shadow, this.scaleGroup, this.fx.group);
    this.scaleGroup.add(this.billboard);
    this.billboard.add(this.lift);
    this.lift.position.z = Math.random() * INSTANCE_DEPTH_JITTER;

    BONE_ORDER.forEach((id, i) => {
      this.nodes[id] = newNode(`part:${id}`, LIMBS.includes(id), i);
      this.nodes[id].joint.name = `joint:${id}`;
    });
    for (const id of BONE_ORDER) {
      const parent = SKELETON[id].parent;
      (parent === 'root' ? this.lift : this.nodes[parent].joint).add(this.nodes[id].joint);
    }
    this.setCharacter(character);
    // The колпак comes off by itself when the gifts' window closes (5.01 00:00), with no reload.
    let open = seasonStore.get().photo;
    this.offSeason = seasonStore.subscribe(() => {
      if (seasonStore.get().photo === open) return;
      open = seasonStore.get().photo;
      if (this.given?.parts.kolpak?.enabled) this.apply(this.given);
    });
  }

  /** The Матия as she was given (the колпак's season check is only in what is drawn). */
  get data(): CharacterData {
    return this.given ?? this.character;
  }

  /** Top of the head in world units above the feet (for name labels and camera occlusion). */
  /** Every part shown has its real picture in (none still the placeholder of a picture on its way). */
  get picturesReady(): boolean {
    return this.allNodes().every((n) => !n.mesh.visible || (n.texture?.ready ?? true));
  }

  get height(): number {
    return this.layoutCache.totalHeight * this.character.proportions.height * this.root.scale.y;
  }

  /** Where the name and chat lines float: over the head, or over the things stacked on it. */
  get labelHeight(): number {
    return Math.max(this.height, this.wornTop);
  }

  /**
   * Tips the whole figure over around its feet, after she has turned to the camera: `x` degrees
   * forwards/back, `z` sideways (an NPC laid on its side, fallen over). The shadow stays on the floor.
   */
  tip(x: number, z: number, cameraYaw: number): void {
    if (!x && !z) {
      this.scaleGroup.quaternion.identity();
      return;
    }
    const rad = Math.PI / 180;
    const face = TIP_FACE.setFromAxisAngle(TIP_UP, cameraYaw);
    this.scaleGroup.quaternion.copy(face).multiply(TIP_Q.setFromEuler(TIP_EULER.set(x * rad, 0, z * rad, 'YXZ'))).multiply(face.invert());
  }

  /**
   * «Тени от ламп»: from now on this figure lays its silhouette on the floor away from the lamp
   * lighting it most (when the setting is on). Figures in a room only: the home screen and the
   * editors have no lamps.
   */
  castLampShadow(): void {
    if (this.lampShadow) return;
    const top = new THREE.Vector3();
    this.lampShadow = new LampShadow(
      this.root,
      this.billboard,
      this.allNodes().map((n) => n.mesh),
      () => Math.max(this.nodes.head.joint.getWorldPosition(top).y + this.height * 0.45, this.root.getWorldPosition(top).y + this.labelHeight),
    );
    // «Реалистичный свет»: every part casts, its card turned to each lamp round her feet; her own
    // parts never darken each other (they lie in one card, a shadow there would only be noise).
    for (const node of this.allNodes()) this.castReal(node);
  }

  /** «Реалистичный свет» for one part, once. */
  private castReal(node: PartNode): void {
    if (this.realCasters.has(node.mesh)) return;
    this.realCasters.add(node.mesh);
    castRealShadow(node.mesh, this.root);
    setShadowBias(node.mesh.material, MATIA_SHADOW_BIAS);
  }
  private readonly realCasters = new WeakSet<THREE.Object3D>();

  /** The body's parts and her own ones. */
  private allNodes(): PartNode[] {
    return [...BONE_ORDER.map((id) => this.nodes[id]), ...this.extras];
  }

  /** The «Перерисовка» pen's parts: the body's in its order, then her own ones. */
  private redrawMeshes(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] {
    return [...REDRAW_ORDER.map((id) => this.nodes[id].mesh), ...this.extras.map((x) => x.mesh)];
  }

  /** The admin's /size: the whole figure, shadow and effects included, `k` times bigger. */
  setSize(k: number): void {
    this.root.scale.setScalar(k);
  }

  /** Rebuilds after any edit; unchanged textures are kept. A «Перерисовка» under way is dropped. */
  setCharacter(character: CharacterData): void {
    this.redraw?.cancel();
    this.apply(character);
    this.dropPreload();
  }

  /**
   * Puts another Матия on with «Перерисовка»: the pen scribbles this one out, then sketches the new
   * one part by part in the new one's own pen. `instant`: just put her on. A new call while one is
   * drawing finishes that one first.
   */
  redrawInto(next: CharacterData, opts: { instant?: boolean } = {}): void {
    if (opts.instant || typeof document === 'undefined') {
      this.setCharacter(next);
      return;
    }
    if (!this.redraw) {
      this.redraw = new RedrawFx();
      this.lift.add(this.redraw.mesh);
    }
    this.redraw.finish();
    this.dropPreload();
    for (const [id, src] of Object.entries(next.parts) as [BodyPartId, CharacterData['parts'][BodyPartId]][]) {
      if (src.sprite.assetId === null) continue;
      const sheet = sheetSize(src.sprite, src.sprite.frameCount);
      this.preload.push(this.textures.acquire(src.sprite.assetId, src.sprite.pixelArt, id, sheet.w, sheet.h));
    }
    this.redraw.start(
      {
        rects: () => this.partRects(),
        outline: () => this.outline(),
        ready: () => this.preload.every((t) => t.ready) && this.picturesReady,
        unit: () => this.character.proportions.height,
        setAlpha: (a) => this.setOpacity(a),
        swap: () => {
          this.apply(next);
          this.dropPreload();
        },
      },
      redrawStyle(next),
    );
  }

  private dropPreload(): void {
    for (const t of this.preload) t.release();
    this.preload = [];
  }

  /** «Перерисовка» is drawing. */
  get redrawing(): boolean {
    return this.redraw?.active ?? false;
  }

  /** Each shown part as a box in the figure's plane (where the pen draws) times her height setting, head first; `z` in the plane's own units. */
  private partRects(): (PartRect & { z: number })[] {
    this.root.updateMatrixWorld(true);
    const out: (PartRect & { z: number })[] = [];
    const p = this.tmp;
    for (const mesh of this.redrawMeshes()) {
      if (!mesh.visible) continue;
      mesh.geometry.computeBoundingBox();
      const b = mesh.geometry.boundingBox;
      if (!b || b.isEmpty()) continue;
      const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, z: -Infinity };
      for (const x of [b.min.x, b.max.x])
        for (const y of [b.min.y, b.max.y]) {
          this.lift.worldToLocal(mesh.localToWorld(p.set(x, y, 0)));
          r.x0 = Math.min(r.x0, p.x);
          r.x1 = Math.max(r.x1, p.x);
          r.y0 = Math.min(r.y0, p.y);
          r.y1 = Math.max(r.y1, p.y);
          r.z = Math.max(r.z, p.z);
        }
      const u = this.character.proportions.height;
      if (r.x1 - r.x0 > 1e-4 && r.y1 - r.y0 > 1e-4) out.push({ x0: r.x0 * u, y0: r.y0 * u, x1: r.x1 * u, y1: r.y1 * u, z: r.z });
    }
    return out;
  }

  /**
   * The whole figure's outline, her parts merged, in the units of partRects: each shown part's
   * picture (its frame, as posed now) is laid into a small mask, and the mask's edge traced.
   */
  private outline(): Pt[][] {
    const rects = this.partRects();
    if (!rects.length) return [];
    const u = this.character.proportions.height;
    const pad = 3;
    const bx0 = Math.min(...rects.map((r) => r.x0));
    const bx1 = Math.max(...rects.map((r) => r.x1));
    const by0 = Math.min(...rects.map((r) => r.y0));
    const by1 = Math.max(...rects.map((r) => r.y1));
    // The mask's grid is tied to her height and to the figure's origin, not to the parts' box, so a
    // pose that hardly moves traces the same line (no shimmer as she breathes).
    const scale = OUTLINE_MASK / Math.max(1e-4, this.layoutCache.totalHeight * u);
    const gx0 = Math.floor(bx0 * scale) / scale;
    const gy1 = Math.ceil(by1 * scale) / scale;
    const W = Math.ceil((bx1 - gx0) * scale) + pad * 2;
    const H = Math.ceil((gy1 - by0) * scale) + pad * 2;
    const canvas = (this.outlineCanvas ??= document.createElement('canvas'));
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.clearRect(0, 0, W, H);
    const toMask = (p: THREE.Vector3): Pt => [(p.x * u - gx0) * scale + pad, (gy1 - p.y * u) * scale + pad];
    const p = this.tmp;
    for (const mesh of this.redrawMeshes()) {
      if (!mesh.visible) continue;
      const geo = mesh.geometry;
      const pos = geo.getAttribute('position');
      const uv = geo.getAttribute('uv');
      const index = geo.getIndex();
      const map = mesh.material.map;
      const img = drawableOf(map?.image);
      const drawable = !!img;
      const corner = (i: number) => toMask(this.lift.worldToLocal(mesh.localToWorld(p.set(pos.getX(i), pos.getY(i), 0))));
      const source = (i: number): Pt => [uv.getX(i) * img!.width, (map!.flipY ? 1 - uv.getY(i) : uv.getY(i)) * img!.height];
      const count = index ? index.count : pos.count;
      for (let k = 0; k + 2 < count; k += 3) {
        const tri = [0, 1, 2].map((j) => (index ? index.getX(k + j) : k + j));
        const dst = tri.map(corner);
        if (drawable) drawTriangle(g, img!.source, tri.map(source), dst);
        else {
          g.beginPath();
          g.moveTo(...dst[0]!);
          g.lineTo(...dst[1]!);
          g.lineTo(...dst[2]!);
          g.fill();
        }
      }
    }
    const data = g.getImageData(0, 0, W, H).data;
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3]! > 110 ? 1 : 0;
    return traceOutlines(mask, W, H, 20).map((loop) => penLoop(loop, 2).map(([x, y]): Pt => [(x - pad) / scale + gx0, gy1 - (y - pad) / scale]));
  }

  private apply(given: CharacterData): void {
    this.given = given;
    // The New Year колпак: only in the gifts' window, always the author's picture (model/kolpak).
    const character = kolpakForNow(given, seasonStore.get().photo);
    this.character = character;
    this.layoutCache = computeLayout(character);
    this.animator.setProfile(this.profileOverride ?? resolveProfile(character));
    this.animator.setArtForward(character.artFacing === 'left' ? -1 : 1);
    this.armRig = computeRig(this.layoutCache);
    this.animator.setRig(this.armRig);
    this.scaleGroup.scale.setScalar(character.proportions.height);
    this.bindParticles(character);
    const layout = this.layoutCache;
    for (const id of BONE_ORDER) {
      const part = layout.parts[id];
      const node = this.nodes[id];
      const src = character.parts[part.source];
      // Only the picture goes: the joint carries the parts hung on it (arms, head, hat on the torso…).
      node.mesh.visible = part.visible && !this.hiddenParts.has(id);
      node.joint.position.set(part.joint.x, id === 'torso' ? layout.hipY : part.joint.y, part.depth);
      node.layer = part.layer;
      node.shownLayer = Number.NaN;
      this.placeLayer(id, part.layer);
      if (node.limb) {
        // Limb strips are built in joint units, so they can curve without a mesh scale.
        node.mesh.scale.set(1, 1, 1);
        node.limb = { ax: part.anchor.x, ay: part.anchor.y, w: part.width, h: part.height, bend: Number.NaN, scale: 1, elbow: 0 };
        this.curve(node, 0, 1);
      } else {
        node.mesh.scale.set(part.width, part.height, 1);
        setAnchor(node.mesh.geometry, part.anchor.x, part.anchor.y);
      }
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
    this.syncExtras(character);
    const torso = layout.parts.torso;
    this.shadow.scale.set(Math.max(0.5, torso.width * 1.5) * character.proportions.height, 0.45 * character.proportions.height, 1);
  }

  private bindTexture(node: PartNode, shape: PlaceholderShape, assetId: string | null, pixelArt: boolean, w: number, h: number): void {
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

  /** Builds, keeps or drops her own parts to match `character.extras`. */
  private syncExtras(character: CharacterData): void {
    const list = this.layoutCache.extras;
    const old = new Map(this.extras.map((x) => [x.id, x]));
    const changed = list.length !== this.extras.length || list.some((x, i) => this.extras[i]?.id !== x.id);
    const next: ExtraNode[] = [];
    list.forEach((x, i) => {
      const src = character.extras![i]!;
      let node = old.get(x.id);
      if (node) old.delete(x.id);
      else {
        const ghost = new THREE.Group();
        ghost.name = `follow:${x.id}`;
        node = { ...newNode(`extra:${x.id}`, false, 0), id: x.id, ghost, follows: null, swing: 1 };
        ghost.add(node.joint);
        this.dressNew(node);
      }
      const parent = x.follows ? this.nodes[x.follows].joint.parent! : this.lift;
      if (node.ghost.parent !== parent) parent.add(node.ghost);
      node.follows = x.follows;
      node.swing = x.swing;
      node.slot = BONE_ORDER.length + i;
      node.joint.position.set(x.place.x, x.place.y, x.depth);
      node.joint.rotation.z = x.tilt;
      node.mesh.visible = x.visible;
      node.mesh.scale.set(x.width, x.height, 1);
      setAnchor(node.mesh.geometry, x.anchor.x, x.anchor.y);
      node.layer = x.layer;
      node.shownLayer = Number.NaN;
      this.placeNode(node, x.layer);
      const hasImage = src.sprite.assetId !== null;
      node.frameCount = hasImage ? src.sprite.frameCount : 1;
      node.fps = src.sprite.fps;
      node.flipX = x.flipX;
      node.shownFrame = -1;
      node.vertical = !!src.sprite.vertical;
      const sheet = sheetSize(src.sprite, node.frameCount);
      this.bindTexture(node, 'thing', src.sprite.assetId, src.sprite.pixelArt, sheet.w, sheet.h);
      this.restGhost(node);
      next.push(node);
    });
    for (const gone of old.values()) {
      gone.ghost.removeFromParent();
      disposeNode(gone);
    }
    this.extras = next;
    // The lamps' silhouette is cut from the parts she had when it was made: a new set, a new one.
    if (changed && this.lampShadow) {
      this.lampShadow.dispose();
      this.lampShadow = null;
      this.castLampShadow();
    }
  }

  /** A new own part takes on what the others already wear (see-through, sky, glass, shadows, the floor's cut). */
  private dressNew(node: PartNode): void {
    const m = node.mesh.material;
    if (this.opacity < 1) {
      m.opacity = this.opacity;
      m.transparent = true;
      m.depthWrite = false;
    }
    if (this.sky) setSkyFill(m, ...this.sky);
    if (this.glassPlane) setEdgeDepth(m, this.glassPlane);
    if (this.clipping) m.clippingPlanes = this.floorClipList;
    if (this.lampShadow) this.castReal(node);
  }

  /** Where the joint of the part an own part moves with sits at rest, its turn at rest. */
  private restOf(id: BodyPartId): { x: number; y: number; tilt: number } {
    const part = this.layoutCache.parts[id];
    return { x: part.joint.x, y: id === 'torso' ? this.layoutCache.hipY : part.joint.y, tilt: part.tilt };
  }

  private restGhost(node: ExtraNode): void {
    if (!node.follows) {
      node.ghost.position.set(0, 0, 0);
      node.ghost.rotation.z = 0;
      node.ghost.scale.set(1, 1, 1);
      return;
    }
    const rest = this.restOf(node.follows);
    node.ghost.position.set(rest.x, rest.y, this.nodes[node.follows].joint.position.z);
    node.ghost.rotation.z = rest.tilt;
    node.ghost.scale.set(1, 1, 1);
  }

  /** Each own part follows its body part's motion now, `swing` times as much. */
  private followExtras(): void {
    for (const x of this.extras) {
      if (!x.follows) continue;
      const j = this.nodes[x.follows].joint;
      const rest = this.restOf(x.follows);
      const k = x.swing;
      x.ghost.position.set(rest.x + k * (j.position.x - rest.x), rest.y + k * (j.position.y - rest.y), j.position.z);
      x.ghost.rotation.z = rest.tilt + k * (j.rotation.z - rest.tilt);
      x.ghost.scale.set(1 + k * (j.scale.x - 1), 1 + k * (j.scale.y - 1), 1);
    }
  }

  /** An own part's middle and its pivot, in world space (the editor looks at it and marks it), or null. */
  extraWorld(id: string, what: 'middle' | 'pivot', out = new THREE.Vector3()): THREE.Vector3 | null {
    const i = this.extras.findIndex((e) => e.id === id);
    const x = this.extras[i];
    const at = this.layoutCache.extras[i];
    if (!x || !at) return null;
    if (what === 'pivot') return x.joint.getWorldPosition(out);
    return x.mesh.localToWorld(out.set(0.5 - at.anchor.x, 0.5 - at.anchor.y, 0));
  }


  /**
   * Depth and draw order of a part for `layer`. Fixed per layer, so soft (semi-transparent) edges
   * never flicker as the parts swing and their distances to the camera trade places.
   */
  private placeLayer(id: BodyPartId, layer: number): void {
    this.placeNode(this.nodes[id], layer);
  }

  private placeNode(node: PartNode, layer: number): void {
    if (node.shownLayer === layer) return;
    node.shownLayer = layer;
    // Absolute depth inside the billboard = layer (joints themselves sit at z = 0).
    node.mesh.position.z = layer * LAYER_DEPTH + node.slot * TIE_DEPTH;
    this.orderPart(node);
  }

  /** The part's place inside this Матия's slot: back layers first, then bone order, own parts last. */
  private orderPart(node: PartNode): void {
    if (Number.isNaN(node.shownLayer)) return;
    const layer = Math.max(-MAX_LAYER, Math.min(MAX_LAYER, node.shownLayer));
    const rank = (layer + MAX_LAYER) * SLOTS + node.slot;
    node.mesh.renderOrder = this.drawSlot.start + (this.drawSlot.width * (rank + 1)) / (PART_RANKS + 1);
  }

  private curve(node: PartNode, bend: number, scale: number, elbow = 0): void {
    const l = node.limb;
    if (!l || (Math.abs(l.bend - bend) < 1e-4 && Math.abs(l.scale - scale) < 1e-4 && Math.abs(l.elbow - elbow) < 1e-4)) return;
    l.bend = bend;
    l.scale = scale;
    l.elbow = elbow;
    curveLimb(node.mesh.geometry, l.ax, l.ay, l.w, l.h, bend, scale, elbow);
  }

  /**
   * Spins a limb's image by `angle` around its own middle (half the way from the joint end to the
   * tip), so a half turn leaves it end for end in the same place.
   */
  private turnLimb(node: PartNode, angle: number): void {
    const l = node.limb;
    if (!l) return;
    const h = l.h * l.scale;
    const tip = arcPoint(limbLength(l.ay, h), l.bend, l.ay * h);
    const cx = (0.5 - l.ax) * l.w + tip.x / 2;
    const cy = ((1 - l.ay) * h + tip.y) / 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    node.mesh.rotation.z = angle;
    node.mesh.position.x = cx - (cx * c - cy * s);
    node.mesh.position.y = cy - (cx * s + cy * c);
  }

  /**
   * The span of render orders this Матия's parts draw in. The game hands out back-to-front slots
   * to Матии and standing objects, so each Матия draws as one whole figure in its place.
   */
  setDrawOrder(start: number, width: number): void {
    if (start === this.drawSlot.start && width === this.drawSlot.width) return;
    this.drawSlot = { start, width };
    for (const node of this.allNodes()) this.orderPart(node);
  }
  private drawSlot = { start: 1, width: 1 };

  /**
   * Behind a see-through picture (in water): her soft edge beyond the picture's `plane` (world, the
   * camera's side positive) keeps no depth, so the picture lies over it too. null: nothing in the way.
   */
  setBehindGlass(plane: THREE.Plane | null): void {
    if (!plane && !this.behindGlass) return;
    this.behindGlass = !!plane;
    this.glassPlane = plane;
    for (const node of this.allNodes()) setEdgeDepth(node.mesh.material, plane);
  }
  private behindGlass = false;
  private glassPlane: THREE.Plane | null = null;

  playEmote(id: EmoteId, solo = false): void {
    this.animator.playEmote(id, solo);
  }

  /** What its player is busy with: the temperament's loop for it plays meanwhile (null = nothing). */
  setActivity(kind: Activity | null): void {
    this.animator.setActivity(kind);
  }

  get activity(): Activity | null {
    return this.animator.activity;
  }

  /** The Матия's temperament with some numbers changed (a mood); null goes back to its own. */
  setProfileOverride(profile: AnimationProfile | null): void {
    this.profileOverride = profile;
    this.animator.setProfile(profile ?? resolveProfile(this.character));
  }

  /** See PoseOverlay; null removes it. */
  setOverlay(overlay: PoseOverlay | null): void {
    this.animator.setOverlay(overlay);
  }

  /** Takes hold of the owner's particle pictures (and lets go of those no longer used). */
  private bindParticles(character: CharacterData): void {
    const want = character.particles ?? {};
    for (const [key, held] of [...this.particleImages]) {
      if (want[key] === held.assetId) continue;
      held.texture.release();
      this.particleImages.delete(key);
    }
    for (const key of CUSTOM_PARTICLES) {
      const assetId = want[key];
      if (!assetId || this.particleImages.has(key)) continue;
      this.particleImages.set(key, { assetId, texture: this.textures.acquire(assetId, false, 'thing', 1, 1) });
    }
    this.fx.setImages(new Map([...this.particleImages].map(([k, v]) => [k, v.texture])));
  }

  /** Spawns a little effect over the Матия (a digit, a ripple), as an emote would. */
  spawnFx(ev: CharacterFxEvent): void {
    this.fx.spawn(ev, this.height);
  }

  /** The body part under a ray (the front-most one), or null. Mirrored parts count as themselves. */
  pickPart(raycaster: THREE.Raycaster): BodyPartId | null {
    const meshes = BONE_ORDER.filter((id) => this.nodes[id].mesh.visible).map((id) => this.nodes[id].mesh);
    this.root.updateMatrixWorld(true);
    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    // Parts sit a few millimetres apart in depth; the draw order says which one is in front.
    const near = hits[0]!.distance;
    const front = hits.filter((h) => h.distance - near < 0.05).sort((a, b) => b.object.renderOrder - a.object.renderOrder)[0]!;
    return front.object.name.slice('part:'.length) as BodyPartId;
  }

  stopEmote(): void {
    this.animator.stopEmote();
  }

  /** Off: no idle gags of its own (whoever drives it plays them). */
  setIdleGags(on: boolean): void {
    this.animator.idleGags = on;
  }

  /** See CharacterAnimator.setEmoteTable. */
  setEmoteTable(table: EmoteTable): void {
    this.animator.setEmoteTable(table);
  }

  // ─── For the animation studio (tools/anim-studio) ─────────────────────────────────────────

  setStyleTable(table: StyleTable): void {
    this.animator.setStyleTable(table);
  }

  setPin(pin: AnimPin | null): void {
    this.animator.setPin(pin);
  }

  get pose(): Pose | null {
    return this.animator.pose;
  }

  get clock() {
    return this.animator.clock;
  }

  /** Where this Матия's shoulders, hips and head are, torso space. */
  get rig(): Rig {
    return computeRig(this.layoutCache);
  }

  /** Which way the artwork looks inside the billboard (+1 = +x). */
  get artForward(): 1 | -1 {
    return this.character.artFacing === 'left' ? -1 : 1;
  }

  /** Out in the void, on the leaving Матия's own screen: one part smudged and broken (null mends it). */
  smudgePart(id: BodyPartId, s: Smudge | null): void {
    setSmudge(this.nodes[id].mesh, s);
  }

  /** Inside a snocube (Lowerspace): the whole Матия filled with its sky, chalk round her; null: herself again. */
  skyFill(sky: SkyAtlas | null, offset = 0, drift: THREE.Vector2 = ZERO2): void {
    this.sky = sky ? [sky, offset, drift] : null;
    for (const node of this.allNodes()) setSkyFill(node.mesh.material, sky, offset, drift);
  }

  private sky: [SkyAtlas, number, THREE.Vector2] | null = null;

  /** Draws the whole Матия see-through (onion skins). */
  setOpacity(opacity: number): void {
    this.opacity = opacity;
    for (const node of this.allNodes()) {
      const m = node.mesh.material;
      m.opacity = opacity;
      m.transparent = true;
      m.depthWrite = opacity >= 1;
    }
    this.shadow.visible = opacity >= 1;
    if (this.lampShadow) this.lampShadow.solid = opacity >= 1;
  }

  /** A point in world space, in torso space (the space poses and the rig are in). */
  toTorso(world: THREE.Vector3): { x: number; y: number } {
    const p = this.nodes.torso.joint.worldToLocal(world.clone());
    return { x: p.x, y: p.y };
  }

  /** A point in world space, in the figure's own upright plane (x mirrored with her facing, y up from her feet). */
  toFigure(world: THREE.Vector3): { x: number; y: number } {
    const p = this.billboard.worldToLocal(world.clone());
    return { x: p.x, y: p.y };
  }

  /** A torso-space point in world space. */
  fromTorso(x: number, y: number): THREE.Vector3 {
    return this.nodes.torso.joint.localToWorld(new THREE.Vector3(x, y, 0));
  }

  /** World positions of the hands, the feet and the joints the studio's handles rotate around. */
  handles(): Record<'handL' | 'handR' | 'footL' | 'footR' | 'hips' | 'neck' | 'headTop' | 'chestTop', THREE.Vector3> {
    const n = this.nodes;
    const tip = (id: BodyPartId) => {
      const node = n[id];
      const l = node.limb!;
      const h = l.h * l.scale;
      const L = limbLength(l.ay, h);
      const t = arcPoint(L, l.bend, L, l.elbow);
      return node.mesh.localToWorld(new THREE.Vector3(t.x, t.y, 0));
    };
    const rig = this.rig;
    const head = this.layoutCache.parts.head;
    return {
      handL: tip('leftArm'),
      handR: tip('rightArm'),
      footL: tip('leftLeg'),
      footR: tip('rightLeg'),
      hips: n.torso.joint.localToWorld(new THREE.Vector3()),
      chestTop: n.torso.joint.localToWorld(new THREE.Vector3(0, rig.torso.top, 0)),
      neck: n.head.joint.localToWorld(new THREE.Vector3()),
      headTop: n.head.joint.localToWorld(new THREE.Vector3(rig.head.x - head.joint.x, rig.head.y - head.joint.y + rig.head.h * 0.62, 0)),
    };
  }

  /**
   * Puts a thing in the right hand or on the head (its picture; null = a plain one), or takes it
   * away (`undefined`). Things `under` it on the head stand in a stack, the top one last.
   */
  setHeldItem(item: HeldItem | undefined): void {
    const stack = item ? [...(item.under ?? []), item] : [];
    const key = item ? `${!!item.onHead}|${stack.map((s) => `${s.image}:${!!s.pixelArt}`).join(',')}` : '';
    if (this.held && item && this.held.key === key) return;
    if (this.held) {
      for (const part of this.held.parts) {
        part.unsub();
        part.texture.release();
        part.mesh.geometry.dispose();
        part.mesh.material.dispose();
        part.mesh.removeFromParent();
      }
      this.held = null;
    }
    this.animator.setHolding(!!item && !item.onHead);
    if (!item) return;
    const parts = stack.map((s) => {
      const texture = this.textures.acquire(s.image, !!s.pixelArt, 'thing', 64, 64);
      const mesh = new THREE.Mesh(createSpriteGeometry(0.5, 0.15), createSpriteMaterial(texture.texture));
      mesh.material.alphaTest = 0.02;
      this.lift.add(mesh);
      const part = { mesh, texture, unsub: () => {}, shownFrame: -1 };
      part.unsub = texture.onChange((t) => {
        mesh.material.map = t;
        mesh.material.needsUpdate = true;
        part.shownFrame = -1; // the picture arrived: a GIF starts from its first frame
      });
      return part;
    });
    this.held = { key, onHead: !!item.onHead, parts };
  }

  /** The thing in the hand follows the hand's tip, upright, a head's height tall, over the arm. */
  private placeHeld(): void {
    const held = this.held;
    this.wornTop = 0;
    if (!held) return;
    if (held.onHead) return this.placeWorn(held.parts);
    const { mesh, texture } = held.parts[0]!;
    mesh.rotation.z = 0;
    // In the right hand, or in the left one of a left-handed temperament (the animator mirrors the arm's pose).
    const lefty = this.animator.leftHanded;
    const arm = lefty ? this.nodes.leftArm : this.nodes.rightArm;
    const tip = this.lift.worldToLocal(this.handles()[lefty ? 'handL' : 'handR']);
    const h = this.rig.head.h * HELD_SIZE;
    mesh.scale.set(h * aspectOf(texture), h, 1);
    mesh.position.set(tip.x, tip.y - h * 0.15, arm.mesh.position.z + TIE_DEPTH * 0.5);
    mesh.renderOrder = arm.mesh.renderOrder + 0.0001;
    mesh.visible = arm.mesh.visible;
  }

  /**
   * Things on the head stand on its crown, each on the one below, tilt with it, and are drawn over
   * the head and the hat, every one over the one under it.
   */
  private placeWorn(parts: { mesh: THREE.Mesh; texture: SpriteTexture }[]): void {
    const n = this.nodes;
    const rig = this.rig;
    const joint = this.layoutCache.parts.head.joint;
    const at = (up: number) => this.lift.worldToLocal(n.head.joint.localToWorld(new THREE.Vector3(rig.head.x - joint.x, rig.head.y - joint.y + up, 0)));
    const seat = at(rig.head.h * WORN_SEAT);
    const dir = at(rig.head.h * (WORN_SEAT + 1)).sub(seat).normalize();
    const angle = Math.atan2(dir.y, dir.x) - Math.PI / 2;
    const top = n.hat.mesh.visible && n.hat.mesh.renderOrder > n.head.mesh.renderOrder ? n.hat.mesh : n.head.mesh;
    let rise = 0;
    parts.forEach(({ mesh, texture }, i) => {
      const aspect = aspectOf(texture);
      const h = Math.min(rig.head.h * WORN_H, (rig.head.w * WORN_W) / aspect);
      mesh.scale.set(h * aspect, h, 1);
      // The geometry's pivot is 15% up from its bottom edge.
      const up = rise + h * 0.15;
      mesh.position.set(seat.x + dir.x * up, seat.y + dir.y * up, top.position.z + (TIE_DEPTH * 0.5 * (i + 1)) / parts.length);
      mesh.rotation.z = angle;
      mesh.renderOrder = top.renderOrder + 0.00001 * (i + 1);
      mesh.visible = n.head.mesh.visible;
      rise += h * (1 - WORN_OVERLAP);
    });
    const peak = new THREE.Vector3(seat.x + dir.x * rise, seat.y + dir.y * rise, 0);
    this.wornTop = this.lift.localToWorld(peak).y - this.root.getWorldPosition(new THREE.Vector3()).y;
  }

  /** Where a part turns (its joint), in world space: the editor marks it. */
  /** Keeps a part out of sight (or lets it be seen again as the Матия has it). */
  setPartHidden(id: BodyPartId, hidden: boolean): void {
    if (hidden) this.hiddenParts.add(id);
    else this.hiddenParts.delete(id);
    this.nodes[id].mesh.visible = !hidden && !!this.layoutCache.parts[id]?.visible;
  }

  /** Whether a part is worn and its picture is in (drawn or kept hidden). */
  partReady(id: BodyPartId): boolean {
    return !!this.layoutCache.parts[id]?.visible && !!this.nodes[id].texture?.ready;
  }

  /** A part's box on the screen (whether shown or hidden), or null when she doesn't wear it. */
  partOnScreen(id: BodyPartId, camera: THREE.Camera, rect: { left: number; top: number; width: number; height: number }): { x: number; y: number; w: number; flip: boolean } | null {
    if (!this.layoutCache.parts[id]?.visible) return null;
    const mesh = this.nodes[id].mesh;
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.getAttribute('position');
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    const v = this.tmp;
    // Mirrored on the screen: the picture's left edge (the lowest u) lands right of its right edge.
    const uv = mesh.geometry.getAttribute('uv');
    let uLo = { u: Infinity, x: 0 };
    let uHi = { u: -Infinity, x: 0 };
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i), pos.getY(i), 0).applyMatrix4(mesh.matrixWorld).project(camera);
      const sx = rect.left + ((v.x + 1) / 2) * rect.width;
      if (uv.getX(i) < uLo.u) uLo = { u: uv.getX(i), x: sx };
      if (uv.getX(i) > uHi.u) uHi = { u: uv.getX(i), x: sx };
      const sy = rect.top + ((1 - v.y) / 2) * rect.height;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      y0 = Math.min(y0, sy);
      y1 = Math.max(y1, sy);
    }
    if (!Number.isFinite(x0) || x1 - x0 < 1) return null;
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, flip: uLo.x > uHi.x };
  }

  pivotWorld(id: BodyPartId, out = new THREE.Vector3()): THREE.Vector3 {
    return this.nodes[id].joint.getWorldPosition(out);
  }

  /** The middle of a part's picture in the world (the editor's close-up looks at it). */
  partCenterWorld(id: BodyPartId, out = new THREE.Vector3()): THREE.Vector3 {
    return this.nodes[id].mesh.getWorldPosition(out);
  }

  get emote(): EmoteId | null {
    return this.animator.currentEmote;
  }

  get soloEmote(): boolean {
    return this.animator.soloEmote;
  }

  /**
   * Turns the card to the camera round the vertical (it stays upright), mirrored by `flip`. Its depth
   * axis — where her layers lie one in front of another — is tipped up to the camera at `eye`: the
   * layers then sit one behind another along the line of sight and never slide apart on screen,
   * however steeply she is looked down at. The picture plane itself is not tipped.
   */
  private faceCamera(yaw: number, flip: number, eye: THREE.Vector3 | undefined): void {
    let s = 0;
    let c = 1;
    // A figure tipped over (an NPC lying) keeps the level depth: the tip turns it out of this frame.
    if (eye && this.scaleGroup.quaternion.w > 0.99999) {
      const at = this.root.getWorldPosition(FACE_AT);
      const pitch = Math.min(FACE_MAX_PITCH, Math.atan2(eye.y - at.y - this.height * 0.5, Math.hypot(eye.x - at.x, eye.z - at.z)));
      s = Math.sin(pitch);
      c = Math.cos(pitch);
    }
    const b = this.billboard;
    b.matrixAutoUpdate = false;
    // Seen «сверху» the picture lies back to face the camera too (round her feet): y → (0, cos, -sin).
    const lean = this.scaleGroup.quaternion.w > 0.99999 ? billboardLean.value : 0;
    const lc = Math.cos(lean);
    const ls = Math.sin(lean);
    // Ry(yaw) · (y → (0, lc, -ls), z → (0, s, c)) · scale(flip, 1, 1)
    b.matrix.makeRotationY(yaw).multiply(FACE_M.set(flip, 0, 0, 0, 0, lc, s, 0, 0, -ls, c, 0, 0, 0, 0, 1));
    b.matrixWorldNeedsUpdate = true;
  }

  update(dt: number, input: CharacterFrameInput): void {
    const pose = this.animator.step(dt, input);
    // Art drawn looking left is mirrored, so the Матия always faces where it walks.
    this.facing.target = input.facing * (this.character.artFacing === 'left' ? -1 : 1);
    this.faceCamera(input.cameraYaw, this.facing.update(dt) * pose.spin, input.cameraPos);
    this.applyPose(pose, input.lift);
    this.placeHeld();
    this.updateFrames(pose.frameState);
    let fired = false;
    for (const ev of this.animator.fx.splice(0)) {
      if (ev.kind === 'popper') fired = true;
      else this.fx.spawn(ev, this.height);
    }
    this.fx.update(dt);
    this.updatePopper(fired, input.cameraYaw);
    this.redraw?.update(dt);
    const fade = Math.max(0, 1 - input.lift / 2);
    // With real shadows («Тени» fast or real) the blot under her stays, fainter.
    this.shadow.material.opacity = RENDER.contactShadowOpacity * fade * (graphicsPref('shadows') === 'off' ? 1 : BLOT_WITH_SHADOWS);
    this.lampShadow?.update();
  }

  private updatePopper(fired: boolean, cameraYaw: number): void {
    const clock = this.animator.clock;
    const t = clock.emote === 'popper' ? clock.emoteT : null;
    if (!this.popper && t === null && !fired) return;
    this.popper ??= new PopperProp({
      lift: this.lift,
      arm: (side) => this.nodes[side === 'R' ? 'rightArm' : 'leftArm'].mesh,
      shoulder: (side) => this.nodes[side === 'R' ? 'rightArm' : 'leftArm'].joint.getWorldPosition(new THREE.Vector3()),
      hand: (side) => this.handles()[side === 'R' ? 'handR' : 'handL'],
      // The crown of the drawn head (the handle sits a little over its box, for the studio's grip).
      headTop: () => this.handles().headTop.add(new THREE.Vector3(0, -0.24 * this.rig.head.h * this.root.scale.y, 0)),
      headH: () => this.rig.head.h,
      feet: () => this.root.getWorldPosition(new THREE.Vector3()),
      scale: () => this.root.scale.y,
      nick: () => this.popperNick,
    });
    this.popper.update(t, this.animator.emoteK, popperHand(this.artForward), fired, cameraYaw);
  }

  private applyPose(pose: Pose, lift: number): void {
    const n = this.nodes;
    const layout = this.layoutCache;
    // The whole figure tilts around a point `figurePivot` above the feet (lying down, somersaults).
    const h = this.character.proportions.height;
    const r = pose.figureRot;
    const c = pose.figurePivot;
    // …and grows or shrinks around the same point (the point itself stays where it is).
    const sc = Math.max(0.001, pose.figureScale);
    this.lift.rotation.z = r;
    this.lift.scale.set(sc, sc, 1);
    this.lift.position.x = (c * sc * Math.sin(r)) / h;
    this.lift.position.y = (lift + pose.bodyY + pose.figureY + c * (1 - sc * Math.cos(r))) / h;
    const clip = pose.figureY < -0.001;
    if (clip) this.floorClip.constant = -this.root.getWorldPosition(this.tmp).y;
    if (clip !== this.clipping) {
      this.clipping = clip;
      for (const node of this.allNodes()) {
        node.mesh.material.clippingPlanes = clip ? this.floorClipList : null;
        node.mesh.material.needsUpdate = true;
      }
    }
    const P = layout.parts;
    // «Анимация части» off: that part keeps its rest place (its tilt), only carried by its parent.
    const parts = this.character.parts;
    const on = (id: BodyPartId) => !parts[id]?.still;
    const by = (id: BodyPartId, v: number, rest = 0) => (on(id) ? v : rest);
    n.torso.joint.rotation.z = by('torso', pose.bodyRot) + P.torso.tilt;
    const squash = by('torso', pose.squash, 1);
    n.torso.joint.scale.set(1 / Math.sqrt(Math.max(0.5, squash)), squash, 1);
    n.head.joint.rotation.z = by('head', pose.headRot) + P.head.tilt;
    n.head.joint.position.y = layout.parts.head.joint.y + by('head', pose.headY);
    n.leftArm.joint.rotation.z = by('leftArm', pose.armL) + P.leftArm.tilt;
    n.rightArm.joint.rotation.z = by('rightArm', pose.armR) + P.rightArm.tilt;
    n.leftLeg.joint.rotation.z = by('leftLeg', pose.legL) + P.leftLeg.tilt;
    n.rightLeg.joint.rotation.z = by('rightLeg', pose.legR) + P.rightLeg.tilt;
    this.curve(n.leftArm, by('leftArm', pose.armLBend), by('leftArm', pose.armLScale, 1), by('leftArm', pose.armLElbow));
    this.curve(n.rightArm, by('rightArm', pose.armRBend), by('rightArm', pose.armRScale, 1), by('rightArm', pose.armRElbow));
    this.curve(n.leftLeg, by('leftLeg', pose.legLBend), by('leftLeg', pose.legLScale, 1));
    this.curve(n.rightLeg, by('rightLeg', pose.legRBend), by('rightLeg', pose.legRScale, 1));
    n.leftLeg.joint.position.x = layout.parts.leftLeg.joint.x + by('leftLeg', pose.legLX);
    n.rightLeg.joint.position.x = layout.parts.rightLeg.joint.x + by('rightLeg', pose.legRX);
    this.turnLimb(n.leftLeg, by('leftLeg', pose.legLTurn));
    this.turnLimb(n.rightLeg, by('rightLeg', pose.legRTurn));
    // Arms behind the torso (hands behind the back) or over the head (a hand on the face).
    const torsoLayer = n.torso.layer;
    // "Over the head" includes headwear worn over it, so a hand can hold the cap.
    const headLayer = Math.max(n.head.layer, n.hat.mesh.visible ? n.hat.layer : -Infinity, n.kolpak.mesh.visible ? n.kolpak.layer : -Infinity);
    const armLayer = (id: BodyPartId, o: number) =>
      o < 0 ? torsoLayer - 0.5 : o > 0 ? Math.max(headLayer, n[id].layer) + 0.5 : n[id].layer;
    const layerL = armLayer('leftArm', pose.armLLayer);
    const layerR = armLayer('rightArm', pose.armRLayer);
    // Sharing a layer, the arm whose hand crosses the other's shoulder goes on top.
    // Unless a hand crosses, the right arm is on top - the left for a left-handed one, its mirror image.
    if (this.animator.leftHanded !== this.armTopLefty) {
      this.armTopLefty = this.animator.leftHanded;
      this.armTop = this.armTopLefty ? 'L' : 'R';
    }
    if (layerL === layerR) this.armTop = armOnTop(this.armRig, pose, this.armTop);
    const tie = layerL === layerR ? (this.armTop === 'L' ? ARM_TIE : -ARM_TIE) : 0;
    this.placeLayer('leftArm', layerL + tie);
    this.placeLayer('rightArm', layerR - tie);
    // Legs over the torso (lotus): just above it, but still under the arms.
    const legLayer = (id: BodyPartId, o: number) => (o > 0 ? Math.max(torsoLayer, n[id].layer) + 0.25 : n[id].layer);
    this.placeLayer('leftLeg', legLayer('leftLeg', pose.legLLayer));
    this.placeLayer('rightLeg', legLayer('rightLeg', pose.legRLayer));
    n.tail.joint.rotation.z = by('tail', pose.tail) + P.tail.tilt;
    n.hat.joint.position.set(layout.parts.hat.joint.x + by('hat', pose.hatX), layout.parts.hat.joint.y + by('hat', pose.hatY), layout.parts.hat.depth);
    n.hat.joint.rotation.z = by('hat', pose.hatRot) + P.hat.tilt;
    // Depth stays unscaled: the layers inside the billboard must keep their order.
    const hatScale = by('hat', pose.hatScale, 1);
    n.hat.joint.scale.set(Math.max(0.001, hatScale), Math.max(0.001, hatScale), 1);
    this.placeLayer('hat', pose.hatLayer < 0 ? Math.min(n.hat.layer, n.head.layer - 0.5) : n.hat.layer);
    this.followExtras();
  }

  private updateFrames(state: FrameState): void {
    const t = this.animator.frameTime;
    // A GIF in the hand or on the head plays by its own timing.
    for (const part of this.held?.parts ?? []) {
      const anim = part.texture.anim;
      if (!anim) continue;
      const f = anim.frameAt(t);
      if (f === part.shownFrame) continue;
      part.shownFrame = f;
      setUvRect(part.mesh.geometry, anim.frames[f]!, false);
    }
    for (const node of this.allNodes()) {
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
    for (const node of this.allNodes()) disposeNode(node);
    this.setHeldItem(undefined);
    this.fx.dispose();
    this.popper?.dispose();
    this.redraw?.dispose();
    this.offSeason();
    this.dropPreload();
    for (const held of this.particleImages.values()) held.texture.release();
    this.particleImages.clear();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.lampShadow?.dispose();
    this.root.removeFromParent();
  }
}

/** Smoothed pictures keep their pixels as ImageData; the outline draws them from a canvas, made once. */
const imageDataCanvases = new WeakMap<ImageData, HTMLCanvasElement>();

/** A part's picture as something a 2D canvas can draw, with its size; null when it is not one. */
function drawableOf(image: unknown): { source: CanvasImageSource; width: number; height: number } | null {
  if (typeof ImageData !== 'undefined' && image instanceof ImageData) {
    let c = imageDataCanvases.get(image);
    if (!c) {
      c = document.createElement('canvas');
      c.width = image.width;
      c.height = image.height;
      c.getContext('2d')!.putImageData(image, 0, 0);
      imageDataCanvases.set(image, c);
    }
    return { source: c, width: image.width, height: image.height };
  }
  const ok =
    (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement && image.naturalWidth > 0) ||
    (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement) ||
    (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) ||
    (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas);
  if (!ok) return null;
  const s = image as HTMLCanvasElement;
  return s.width > 0 && s.height > 0 ? { source: s, width: s.width, height: s.height } : null;
}

/**
 * One triangle of a picture laid onto the canvas: `src` corners in the picture's pixels go to `dst`.
 * Clipped a hair wider than the triangle, so the triangles of a part leave no seams between them.
 */
function drawTriangle(g: CanvasRenderingContext2D, img: CanvasImageSource, src: Pt[], dst: Pt[]): void {
  const [s0, s1, s2] = src as [Pt, Pt, Pt];
  const [d0, d1, d2] = dst as [Pt, Pt, Pt];
  const den = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]);
  if (Math.abs(den) < 1e-9) return;
  // The affine map taking the source triangle onto the destination one.
  const a = ((d1[0] - d0[0]) * (s2[1] - s0[1]) - (d2[0] - d0[0]) * (s1[1] - s0[1])) / den;
  const c = ((d2[0] - d0[0]) * (s1[0] - s0[0]) - (d1[0] - d0[0]) * (s2[0] - s0[0])) / den;
  const b = ((d1[1] - d0[1]) * (s2[1] - s0[1]) - (d2[1] - d0[1]) * (s1[1] - s0[1])) / den;
  const d = ((d2[1] - d0[1]) * (s1[0] - s0[0]) - (d1[1] - d0[1]) * (s2[0] - s0[0])) / den;
  const e = d0[0] - a * s0[0] - c * s0[1];
  const f = d0[1] - b * s0[0] - d * s0[1];
  const cx = (d0[0] + d1[0] + d2[0]) / 3;
  const cy = (d0[1] + d1[1] + d2[1]) / 3;
  const grow = (q: Pt): Pt => {
    const len = Math.hypot(q[0] - cx, q[1] - cy) || 1;
    return [q[0] + ((q[0] - cx) / len) * 0.8, q[1] + ((q[1] - cy) / len) * 0.8];
  };
  g.save();
  g.beginPath();
  g.moveTo(...grow(d0));
  g.lineTo(...grow(d1));
  g.lineTo(...grow(d2));
  g.closePath();
  g.clip();
  g.setTransform(a, b, c, d, e, f);
  g.drawImage(img, 0, 0);
  g.restore();
}

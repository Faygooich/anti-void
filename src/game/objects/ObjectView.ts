import * as THREE from 'three';
import { normalizeHandle } from '../../model/handle';
import { hitRectsContain } from '../../model/hitbox';
import { blinkieAction } from '../../model/subspace';
import { BLINKIE_EXIT } from '../rendering/blinkie';
import type { SubspaceObject } from '../../types/subspace';
import { Spring } from '../../ui/motion/spring';
import { bodySpring, softSpring } from '../../ui/motion/tokens';
import { setUnlit } from '../ambience/lightingChunk';
import { DEFAULT_EDITOR_COLORS, editorColors, type EditorColors } from '../editor/editorColors';
import { createSpriteGeometry, createSpriteMaterial, hasSoftAlpha, setAnchor, setFrameUV, setUvRect, sheetSize } from '../rendering/sprite';
import type { SpriteTexture, TextureCache } from '../rendering/TextureCache';

const WHITE = new THREE.Color(0xffffff);
/** The selected object's tint while editing: a light wash of the object marker's colour. */
const SELECTED_TINT = new THREE.Color();
function tintFrom(c: EditorColors): void {
  if (c.object === DEFAULT_EDITOR_COLORS.object) SELECTED_TINT.setHex(0xdde6ff);
  else SELECTED_TINT.copy(WHITE).lerp(new THREE.Color(c.object), 0.24);
}
tintFrom(editorColors.get());
editorColors.subscribe(() => tintFrom(editorColors.get()));
/** Opacity of hidden objects while the owner edits (so they can still be found). */
const GHOST_OPACITY = 0.3;
/**
 * Billboards that overlap are set apart by this much per place in the object list (later objects in
 * front), so two sprites never share a depth and never flicker against each other.
 */
export const STACK_GAP = 0.004;
/**
 * Sprites lying on a surface touch it and win the depth tie by a depth-buffer bias instead of a
 * gap: this much for the surface, plus a step per layer of objects under it.
 */
const DEPTH_BIAS = { base: 4, step: 2 } as const;
/**
 * Plus a hair of real distance per layer under it, for GPUs whose depth bias alone lets overlapping
 * posters speckle. Ten posters piled on one spot add up to 0.01; an object lying alone gets none.
 */
export const LAYER_GAP = 0.001;
/** Texels at least this opaque are solid: they hide what's behind (write depth). */
const SOLID_ALPHA = 0.95;
/** Faded along with their surface: drawn after the faded surfaces (10). */
const FADED_ORDER = 11;

/**
 * Shared behaviour of placed objects: sprite texture and frames (sheet or animated GIF), the
 * hitbox, and the soft motion — floating in on creation, a small crouch-and-settle when moved,
 * fading on hide/delete.
 */
export abstract class ObjectView<T extends SubspaceObject> {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /**
   * Second pass of a see-through picture: the main pass draws only its solid texels (and writes
   * depth), this one blends the rest without writing depth — so glass never hides what's behind it,
   * whatever order things end up drawn in.
   */
  private readonly soft: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private softPass = false;
  /** Render orders this object draws in (see GameSession.orderDrawing); surface objects keep 0. */
  private drawSlot = { start: 0, width: 1 };
  protected object: T;
  protected readonly appear = new Spring(0, softSpring);
  /** Vertical squash for the "crouch before settling" when an object is (re)placed. */
  protected readonly squash = new Spring(1, bodySpring);
  protected readonly px = new Spring(0, softSpring);
  protected readonly py = new Spring(0, softSpring);
  protected readonly pz = new Spring(0, softSpring);
  /** Position in the object list — decides who is in front when objects overlap. */
  protected stack = 0;
  /** How many objects on its surface it may overlap lie under it — how far it lifts to lie on top. */
  protected layer = 0;
  private texture: SpriteTexture | null = null;
  private textureKey = '';
  private unsub: (() => void) | null = null;
  /** How the shown texture is cut into frames (it can lag behind the data, see `bindTexture`). */
  private sheet = { frames: 1, vertical: false };
  /** A new picture still loading: the old one stays on screen until it is in. */
  private pending: { texture: SpriteTexture; key: string; sheet: { frames: number; vertical: boolean }; unsub: () => void } | null = null;
  /** Pictures this object's rules can switch to, loaded ahead so the switch is instant. */
  private preloaded = new Map<string, SpriteTexture>();
  private clock = 0;
  private onceStart = 0;
  private onceUntil = -1;
  private shownFrame = -1;
  private removing: (() => void) | null = null;
  selected = false;
  editorMode = false;

  constructor(
    protected readonly textures: TextureCache,
    object: T,
  ) {
    this.object = object;
    this.mesh = new THREE.Mesh(createSpriteGeometry(), createSpriteMaterial(new THREE.Texture()));
    this.mesh.userData.objectId = object.id;
    this.group.add(this.mesh);
    this.soft = new THREE.Mesh(this.mesh.geometry, createSpriteMaterial(new THREE.Texture()));
    this.soft.material.depthWrite = false;
    this.soft.visible = false;
    this.mesh.add(this.soft);
    this.appear.target = 1;
  }

  get id(): string {
    return this.object.id;
  }

  get data(): T {
    return this.object;
  }

  setStack(index: number, layer: number): void {
    if (index === this.stack && layer === this.layer) return;
    this.stack = index;
    this.layer = layer;
    this.layout();
  }

  /** Lets a sprite lying flat on a wall or floor show over it (and over the ones under it) without a gap. */
  protected biasDepth(on: boolean): void {
    for (const m of [this.mesh.material, this.soft.material]) {
      m.polygonOffset = on;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -(DEPTH_BIAS.base + DEPTH_BIAS.step * this.layer);
    }
  }

  /** Standing objects are depth-sorted with the Матии each frame; each gets a slot of orders. */
  setDrawOrder(start: number, width: number): void {
    this.drawSlot = { start, width };
  }

  /** Apply new data from the shared state. */
  apply(object: T): void {
    const moved = this.placementKey(object) !== this.placementKey(this.object);
    this.object = object;
    this.bindTexture();
    this.layout();
    if (moved) this.squash.impulse(-1.4); // a soft crouch, then it settles
  }

  playOnce(): void {
    const anim = this.texture?.anim;
    const seconds = anim ? anim.delays.reduce((a, b) => a + b, 0) / 1000 : this.object.sprite.frameCount / Math.max(0.5, this.object.sprite.fps);
    // From the first frame, exactly one pass (the looping clock is left alone).
    this.onceStart = this.clock;
    this.onceUntil = this.clock + seconds;
  }

  /** Fade and shrink out, then call `done`. */
  remove(done: () => void): void {
    this.removing = done;
    this.appear.target = 0;
  }

  /**
   * Whether a world-space point on the sprite's plane hits the object: anywhere on the frame in
   * `sprite` mode, only inside the hitbox rectangles otherwise.
   */
  hits(point: THREE.Vector3): boolean {
    const hb = this.object.hitbox;
    if (hb.mode === 'sprite' || !hb.rects.length) return true;
    const local = this.mesh.worldToLocal(point.clone());
    const a = this.anchor();
    let u = local.x + a.x;
    const v = local.y + a.y;
    if (this.object.flipX) u = 1 - u;
    return hitRectsContain(hb.rects, u, v);
  }

  protected abstract anchor(): { x: number; y: number };
  protected abstract placementKey(object: T): string;
  /** Position targets, sizes, rotation. */
  protected abstract layout(): void;
  protected abstract frameUpdate(dt: number, camera: THREE.Camera): void;

  protected init(): void {
    this.bindTexture();
    this.layout();
    this.px.snap(this.px.target);
    this.py.snap(this.py.target);
    this.pz.snap(this.pz.target);
  }

  protected setAnchor(x: number, y: number): void {
    setAnchor(this.mesh.geometry, x, y);
  }

  /** `fade` < 1 while the wall behind the object is faded out by the camera. */
  update(dt: number, camera: THREE.Camera, fade = 1): void {
    this.clock += dt;
    const o = this.object;
    const a = Math.max(0, Math.min(1.05, this.appear.update(dt)));
    const visibleTarget = o.visible ? 1 : this.editorMode ? GHOST_OPACITY : 0;
    const m = this.mesh.material;
    // A window without a frame is only its hole; its outline shows while editing.
    const bareHole = this.isBareWindow() && !this.editorMode;
    m.opacity = bareHole ? 0 : Math.min(1, a * visibleTarget) * fade;
    m.transparent = true;
    m.depthWrite = m.opacity > SOLID_ALPHA;
    // A see-through picture: the main pass keeps only its solid texels, the soft pass the rest.
    m.alphaTest = this.softPass ? SOLID_ALPHA : 0.02;
    // Faded with its wall: drawn after the wall so the room behind shows through both.
    const faded = fade < 0.985;
    this.mesh.renderOrder = faded ? FADED_ORDER : this.drawSlot.start;
    // Still there to click while invisible.
    this.mesh.visible = bareHole ? o.visible && a > 0.01 : m.opacity > 0.01;
    m.color.lerpColors(WHITE, SELECTED_TINT, this.selected && this.editorMode ? 1 : 0);
    const sm = this.soft.material;
    this.soft.visible = this.softPass && this.mesh.visible && !bareHole;
    this.soft.renderOrder = (faded ? FADED_ORDER : this.drawSlot.start) + this.drawSlot.width / 2;
    sm.opacity = m.opacity;
    sm.color.copy(m.color);
    setUnlit(sm, (m.userData.avUnlit as { value: number } | undefined)?.value === 1);

    const sq = this.squash.update(dt);
    const grow = 0.94 + 0.06 * a;
    this.mesh.scale.set(o.size.w * o.scale * grow * (2 - sq), o.size.h * o.scale * grow * sq, 1);

    this.frameUpdate(dt, camera);
    this.updateFrame();

    if (this.removing && a < 0.02) {
      const done = this.removing;
      this.removing = null;
      done();
    }
  }

  private updateFrame(): void {
    const s = this.object.sprite;
    const anim = this.texture?.anim ?? null;
    const looping = this.object.animation.playing;
    const playing = looping || this.clock < this.onceUntil;
    const t = looping ? this.clock : this.clock - this.onceStart;
    if (anim) {
      const frame = playing ? anim.frameAt(t) : 0;
      if (frame === this.shownFrame) return;
      this.shownFrame = frame;
      setUvRect(this.mesh.geometry, anim.frames[frame]!, this.object.flipX);
      return;
    }
    const count = this.sheet.frames;
    let frame = 0;
    if (count > 1 && playing) frame = Math.floor(t * s.fps) % count;
    if (frame === this.shownFrame) return;
    this.shownFrame = frame;
    setFrameUV(this.mesh.geometry, frame, count, this.object.flipX, this.sheet.vertical);
  }

  private isBareWindow(): boolean {
    return this.object.kind === 'wall' && !!this.object.cutout && !this.object.sprite.assetId;
  }

  private bindTexture(): void {
    this.preloadRuleSprites();
    const s = this.object.sprite;
    const shape = this.isBareWindow() ? 'window' : this.object.kind === 'wall' ? 'poster' : 'thing';
    const frames = s.assetId ? s.frameCount : 1;
    const size = sheetSize(s, frames);
    // A Blinkie without a picture paints its own button, showing where it leads ("EXIT" for the main menu).
    const goTo = s.assetId ? null : blinkieAction(this.object);
    const blinkie = goTo ? (goTo.toMenu ? BLINKIE_EXIT : (normalizeHandle(goTo.handle) ?? '')) : null;
    const face = blinkie !== null ? `blinkie:${blinkie}` : (s.assetId ?? shape);
    const key = `${face}|${s.pixelArt}|${size.w}x${size.h}|${this.object.flipX}|${frames}|${!!s.vertical}`;
    if (key === this.pending?.key) return;
    this.dropPending();
    if (key === this.textureKey) return;
    const tex = blinkie !== null ? this.textures.acquireBlinkie(blinkie) : this.textures.acquire(s.assetId, s.pixelArt, shape, size.w, size.h);
    const sheet = { frames, vertical: !!s.vertical };
    if (!tex.ready && this.texture?.ready) {
      // Swapping to a picture that is not loaded yet: keep showing the old one rather than
      // blinking to the blank placeholder, and switch the moment the new one is in.
      const unsub = tex.onChange(() => {
        if (this.pending?.texture === tex) this.promote(tex, key, sheet);
      });
      this.pending = { texture: tex, key, sheet, unsub };
      return;
    }
    this.promote(tex, key, sheet);
  }

  private promote(tex: SpriteTexture, key: string, sheet: { frames: number; vertical: boolean }): void {
    if (this.pending?.texture === tex) {
      this.pending.unsub();
      this.pending = null;
    }
    this.textureKey = key;
    this.sheet = sheet;
    this.shownFrame = -1;
    this.unsub?.();
    this.texture?.release();
    this.texture = tex;
    this.setMap(tex.texture);
    this.unsub = tex.onChange((t) => {
      this.setMap(t);
      this.shownFrame = -1; // a GIF atlas replaced the placeholder: frames are laid out differently
    });
  }

  private dropPending(): void {
    if (!this.pending) return;
    this.pending.unsub();
    this.pending.texture.release();
    this.pending = null;
  }

  /** Holds the pictures of this object's "change sprite" actions, so switching to them never waits. */
  private preloadRuleSprites(): void {
    const pixelArt = this.object.sprite.pixelArt;
    const wanted = new Set<string>();
    for (const rule of this.object.rules) {
      for (const a of rule.actions) if (a.type === 'setSprite' && a.assetId) wanted.add(`${a.assetId}|${pixelArt}`);
    }
    for (const [k, tex] of this.preloaded) {
      if (wanted.has(k)) continue;
      tex.release();
      this.preloaded.delete(k);
    }
    for (const k of wanted) {
      if (this.preloaded.has(k)) continue;
      const assetId = k.slice(0, k.lastIndexOf('|'));
      this.preloaded.set(k, this.textures.acquire(assetId, pixelArt, 'thing', 1, 1));
    }
  }

  private setMap(t: THREE.Texture): void {
    for (const m of [this.mesh.material, this.soft.material]) {
      m.map = t;
      m.needsUpdate = true;
    }
    this.softPass = hasSoftAlpha(t);
  }

  dispose(): void {
    this.unsub?.();
    this.texture?.release();
    this.dropPending();
    for (const tex of this.preloaded.values()) tex.release();
    this.preloaded.clear();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.soft.material.dispose();
    this.group.removeFromParent();
  }
}

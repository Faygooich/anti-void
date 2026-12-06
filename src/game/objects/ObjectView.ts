import * as THREE from 'three';
import { normalizeHandle } from '../../model/handle';
import { hitRectsContain } from '../../model/hitbox';
import { blinkieAction } from '../../model/subspace';
import { BLINKIE_EXIT } from '../rendering/blinkie';
import type { ThingObject } from '../../types/subspace';
import { Spring } from '../../ui/motion/spring';
import { bodySpring, softSpring } from '../../ui/motion/tokens';
import { setUnlit } from '../ambience/lightingChunk';
import { DEFAULT_EDITOR_COLORS, editorColors, type EditorColors } from '../editor/editorColors';
import { createSpriteGeometry, createSpriteMaterial, hasSoftAlpha, setAnchor, setFrameUV, setUvRect, sheetSize } from '../rendering/sprite';
import type { SpriteTexture, TextureCache } from '../rendering/TextureCache';
import { drawBoard, drawSign, SIGN_FONT, signTexture, TEXT_FONT, type BoardLine, type LookPaint } from './signTexture';
import type { LookResources } from './lookResources';
import { easeAt } from '../../model/path';
import { graphicsPref } from '../graphics';
import type { Ease } from '../../types/interaction';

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
 * Billboards that overlap are set apart by this much per billboard under them (later objects in the
 * list in front), so two sprites never share a depth and never flicker against each other. A
 * millimetre is still far above the depth buffer's step at 20 m (about 0.25 mm), and a dozen
 * overlapping sprites stay within a centimetre of their spot as the camera turns round them.
 */
export const STACK_GAP = 0.001;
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
 * Solid texels of standing objects: after the room and the pictures lying on it, before every
 * Матия and see-through pass. They write depth, so their own order doesn't matter, and glass,
 * water or haze drawn later lands on top of whatever lies under it (a sand slope under water
 * whose middle is nearer the camera used to be drawn after the water and wipe it out).
 */
const SOLID_ORDER = 0.75;
const sideTmp = new THREE.Vector3();
const sideAt = new THREE.Vector3();
/** How many of an object's "change sprite" pictures are loaded ahead (see preloadRuleSprites). */
const MAX_PRELOADED_SPRITES = 3;

/**
 * Shared behaviour of placed objects: sprite texture and frames (sheet or animated GIF), the
 * hitbox, and the soft motion — floating in on creation, a small crouch-and-settle when moved,
 * fading on hide/delete.
 */
export abstract class ObjectView<T extends ThingObject> {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /**
   * Second pass of a see-through picture: the main pass draws only its solid texels (and writes
   * depth), this one blends the rest without writing depth — so glass never hides what's behind it,
   * whatever order things end up drawn in.
   */
  private readonly soft: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private softPass = false;
  /**
   * Its depth alone, written after the Матия sitting on it «Поверх объекта» (see setUnderSeat): kept out
   * of the depth buffer, the seat was painted over by whatever came after it, such as a big soft
   * picture lying on the floor whose middle is nearer the camera.
   */
  private readonly seatDepth: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** Pixel art shown texel for texel: its edges are cut, never blended, so it may draw early. */
  private hardEdges = false;
  /** Render orders this object draws in (see GameSession.orderDrawing); surface objects keep 0. */
  private drawSlot = { start: 0, width: 1 };
  protected object: T;
  protected readonly appear = new Spring(0, softSpring);
  /** Vertical squash for the "crouch before settling" when an object is (re)placed. */
  protected readonly squash = new Spring(1, bodySpring);
  protected readonly px = new Spring(0, softSpring);
  protected readonly py = new Spring(0, softSpring);
  protected readonly pz = new Spring(0, softSpring);
  /** How many earlier camera-turning sprites it may overlap — how far it steps towards the viewer over them. */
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
  /** A live sign's own canvas and texture, and what is drawn on it now. */
  private sign: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; key: string } | null = null;
  private signClock = 0;

  /** The authority's clock (ms): walks are worked out from it, so every screen shows the same spot. */
  static clock: () => number = () => Date.now();

  /** Turn, size and see-through-ness as shown this frame (a rule's glide runs between old and new). */
  protected readonly shown = { rotation: 0, scale: 1, opacity: 1, tx: 0, tz: 0 };
  /** The glide in progress: where it started (as shown then), when, for how long, how. */
  private glideRun: { from: { x: number; y: number; z: number; rotation: number; scale: number; opacity: number; tx: number; tz: number }; to: { x: number; y: number; z: number }; start: number; ms: number; ease: Ease } | null = null;
  private glideAt = -1;
  /** True while the object stands for something else (an NPC's Матия): the picture stays clickable but unseen. */
  protected pictureHidden = false;

  /** Fills a sign's text in (variables, the time): set by the game, which knows the room's values. */
  static signText: (object: ThingObject) => string = (o) => o.sign?.text ?? '';
  /** A leaderboard's title and rows as this player sees them (null: not a board). */
  static boardLines: (object: ThingObject) => { title: string; lines: BoardLine[]; empty: string } | null = () => null;
  /** Pictures and fonts of signs' looks: set by the game, which has the room's files. */
  static looks: LookResources | null = null;

  constructor(
    protected readonly textures: TextureCache,
    object: T,
  ) {
    this.object = object;
    this.mesh = new THREE.Mesh(createSpriteGeometry(), createSpriteMaterial(new THREE.Texture(), true));
    this.mesh.userData.objectId = object.id;
    this.group.add(this.mesh);
    this.soft = new THREE.Mesh(this.mesh.geometry, createSpriteMaterial(new THREE.Texture(), true));
    this.soft.material.depthWrite = false;
    this.soft.visible = false;
    this.mesh.add(this.soft);
    this.seatDepth = new THREE.Mesh(this.mesh.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: THREE.DoubleSide }));
    this.seatDepth.visible = false;
    this.mesh.add(this.seatDepth);
    this.appear.target = 1;
  }

  get id(): string {
    return this.object.id;
  }

  get data(): T {
    return this.object;
  }

  setStack(front: number, layer: number): void {
    if (front === this.stack && layer === this.layer) return;
    this.stack = front;
    this.layer = layer;
    this.layout();
  }

  /** Lets a sprite lying flat on a wall or floor show over it (and over the ones under it) without a gap. */
  protected biasDepth(on: boolean): void {
    for (const m of [this.mesh.material, this.soft.material, this.seatDepth.material]) {
      m.polygonOffset = on;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -(DEPTH_BIAS.base + DEPTH_BIAS.step * this.layer);
    }
  }

  /** Whether the picture blends what's behind it this frame (its soft pass shows). */
  get seeThrough(): boolean {
    return this.soft.visible;
  }

  /**
   * Which side of the picture's plane `point` is on compared with `eye`, when the point is over the
   * picture (within `margin` metres of its edges): 1 the same side, -1 the other, 0 off the picture.
   */
  sideOf(point: THREE.Vector3, eye: THREE.Vector3, margin: number): -1 | 0 | 1 {
    const geo = this.mesh.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const p = this.mesh.worldToLocal(sideTmp.copy(point));
    const sx = Math.abs(this.mesh.scale.x) || 1, sy = Math.abs(this.mesh.scale.y) || 1;
    const mx = margin / sx, my = margin / sy;
    if (p.x < box.min.x - mx || p.x > box.max.x + mx || p.y < box.min.y - my || p.y > box.max.y + my) return 0;
    const pz = p.z;
    const ez = this.mesh.worldToLocal(sideTmp.copy(eye)).z;
    return pz * ez > 0 || Math.abs(pz) < 1e-3 ? 1 : -1;
  }

  /** The picture's plane in world space into `out`, turned so that `eye` is on its positive side. */
  planeOf(eye: THREE.Vector3, out: THREE.Plane): THREE.Plane {
    const m = this.mesh.matrixWorld;
    const normal = sideTmp.setFromMatrixColumn(m, 2).normalize();
    out.setFromNormalAndCoplanarPoint(normal, sideAt.setFromMatrixPosition(m));
    if (out.distanceToPoint(eye) < 0) out.negate();
    return out;
  }

  /** Standing objects are depth-sorted with the Матии each frame; each gets a slot of orders. */
  setDrawOrder(start: number, width: number): void {
    this.drawSlot = { start, width };
  }

  /**
   * A Матия sits on it «Поверх объекта»: it keeps out of the depth buffer, so the sitter (drawn right
   * after it) shows whole instead of losing the half behind its picture. Its depth is written after
   * her (setSeatDepthOrder), so what is drawn later still goes behind it.
   */
  setUnderSeat(on: boolean): void {
    this.underSeat = on;
  }
  /** When its depth is written while it is a seat: right after the Матии sitting on it. */
  setSeatDepthOrder(order: number): void {
    this.seatDepth.renderOrder = order;
  }
  private underSeat = false;

  /** Apply new data from the shared state. `quiet`: a drag in the editor is under way, no crouch on every step. */
  apply(object: T, quiet = false): void {
    const moved = !quiet && this.placementKey(object) !== this.placementKey(this.object);
    const g = object.glide;
    const gliding = !!g && g.at !== this.glideAt;
    if (gliding) {
      // From what is on screen now to the new values, over the rule's seconds.
      this.glideAt = g.at;
      this.glideRun = {
        from: { x: this.px.value, y: this.py.value, z: this.pz.value, ...this.shown },
        to: { x: 0, y: 0, z: 0 },
        start: performance.now(),
        ms: g.seconds * 1000,
        ease: g.ease,
      };
    }
    this.object = object;
    this.bindTexture();
    this.layout();
    // Where the glide ends: the targets the new data set.
    if (gliding && this.glideRun) this.glideRun.to = { x: this.px.target, y: this.py.target, z: this.pz.target };
    // A crouch says "put here by hand"; a glide or a walk is its own motion.
    if (moved && !gliding && !object.glide && !object.path) this.squash.impulse(-1.4);
  }

  /** Straight to where the data says, without the springs' easing: a drag follows the hand. */
  settle(): void {
    this.px.snap(this.px.target);
    this.py.snap(this.py.target);
    this.pz.snap(this.pz.target);
  }

  /** The crouch of an object put down by hand, at the end of a drag. */
  land(): void {
    this.squash.impulse(-1.4);
  }

  /** The glide this frame: 0..1 eased (1 once over or without one). */
  private glideK(): number {
    const run = this.glideRun;
    if (!run) return 1;
    const u = (performance.now() - run.start) / Math.max(1, run.ms);
    if (u >= 1) {
      const { to } = run;
      this.px.target = to.x;
      this.py.target = to.y;
      this.pz.target = to.z;
      this.glideRun = null;
      return 1;
    }
    return easeAt(run.ease, u);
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

  /** The picture's size at scale 1, metres: the object's own, or what it stands for (an NPC's figure). */
  protected frameSize(): { w: number; h: number } {
    return this.object.size;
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
    const gk = this.glideK();
    const from = this.glideRun?.from;
    this.shown.rotation = from ? from.rotation + (o.rotation - from.rotation) * gk : o.rotation;
    const tl = (o as { tilt?: { x?: number; y?: number; z?: number } }).tilt;
    const tx = tl?.x ?? 0, tz = tl?.z ?? tl?.y ?? 0;
    this.shown.tx = from ? from.tx + (tx - from.tx) * gk : tx;
    this.shown.tz = from ? from.tz + (tz - from.tz) * gk : tz;
    this.shown.scale = from ? from.scale + (o.scale - from.scale) * gk : o.scale;
    this.shown.opacity = from ? from.opacity + ((o.opacity ?? 1) - from.opacity) * gk : (o.opacity ?? 1);
    const run = this.glideRun;
    if (from && run) {
      // The springs follow the glide exactly: their target is the glide's point this frame.
      for (const [s, a, b] of [
        [this.px, from.x, run.to.x],
        [this.py, from.y, run.to.y],
        [this.pz, from.z, run.to.z],
      ] as const) {
        s.target = a + (b - a) * gk;
        s.snap(s.target);
      }
    }
    const a = Math.max(0, Math.min(1.05, this.appear.update(dt)));
    const visibleTarget = o.visible ? 1 : this.editorMode ? GHOST_OPACITY : 0;
    const m = this.mesh.material;
    // A window without a frame is only its hole; its outline shows while editing.
    const bareHole = this.isBareWindow() && !this.editorMode;
    m.opacity = bareHole || this.pictureHidden ? 0 : Math.min(1, a * visibleTarget) * fade * this.shown.opacity;
    m.transparent = true;
    m.depthWrite = m.opacity > SOLID_ALPHA && !this.underSeat;
    // A see-through picture: the main pass keeps only its solid texels, the soft pass the rest.
    m.alphaTest = this.softPass ? SOLID_ALPHA : 0.02;
    this.seatDepth.material.alphaTest = m.alphaTest;
    // Faded with its wall: drawn after the wall so the room behind shows through both.
    const faded = fade < 0.985;
    // Solid texels with no blended edge (the soft pass has them, or pixel art has none) go first.
    const early = m.depthWrite && this.drawSlot.start > 0 && (this.softPass || this.hardEdges);
    this.mesh.renderOrder = faded ? FADED_ORDER : early ? SOLID_ORDER : this.drawSlot.start;
    // Still there to click while invisible.
    this.mesh.visible = bareHole || this.pictureHidden ? o.visible && a > 0.01 : m.opacity > 0.01;
    m.color.lerpColors(WHITE, SELECTED_TINT, this.selected && this.editorMode ? 1 : 0);
    const sm = this.soft.material;
    this.soft.visible = this.softPass && this.mesh.visible && !bareHole;
    this.soft.renderOrder = (faded ? FADED_ORDER : this.drawSlot.start) + this.drawSlot.width / 2;
    sm.opacity = m.opacity;
    sm.color.copy(m.color);
    this.seatDepth.visible = this.underSeat && this.mesh.visible && m.opacity > SOLID_ALPHA && !faded;
    setUnlit(sm, (m.userData.avUnlit as { value: number } | undefined)?.value === 1);

    const sq = this.squash.update(dt);
    const grow = 0.94 + 0.06 * a;
    const size = this.frameSize();
    this.mesh.scale.set(size.w * this.shown.scale * grow * (2 - sq), size.h * this.shown.scale * grow * sq, 1);

    this.frameUpdate(dt, camera);
    this.updateFrame();
    // A sign looks at its text twice a second: a variable in it, or the time, may have changed.
    this.signClock += dt;
    if (this.object.sign && this.signClock > 0.5) {
      this.signClock = 0;
      this.bindSign();
    }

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
    // «Анимировать GIF» / «Анимировать картинки» off in «Настройки графики»: the first frame stays.
    if (anim) {
      const frame = playing && graphicsPref('animGifs') ? anim.frameAt(t) : 0;
      if (frame === this.shownFrame) return;
      this.shownFrame = frame;
      setUvRect(this.mesh.geometry, anim.frames[frame]!, this.object.flipX);
      return;
    }
    const count = this.sheet.frames;
    let frame = 0;
    if (count > 1 && playing && graphicsPref('animSheets')) frame = Math.floor(t * s.fps) % count;
    if (frame === this.shownFrame) return;
    this.shownFrame = frame;
    setFrameUV(this.mesh.geometry, frame, count, this.object.flipX, this.sheet.vertical);
  }

  private isBareWindow(): boolean {
    return this.object.kind === 'wall' && !!this.object.cutout && !this.object.sprite.assetId;
  }

  private bindTexture(): void {
    if (this.object.sign) return this.bindSign();
    this.dropSign();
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

  /** A live sign: its text drawn on a canvas, redrawn when the text (a variable in it, the time) changes. */
  private bindSign(): void {
    const sign = this.object.sign!;
    const board = this.object.board ? ObjectView.boardLines(this.object) : null;
    const text = board ? '' : ObjectView.signText(this.object);
    const { w, h } = this.object.size;
    const looks = ObjectView.looks;
    const paint: LookPaint = { image: (id) => looks?.image(id) ?? null, family: looks ? looks.family(sign.look.font, SIGN_FONT) : SIGN_FONT, rowsFamily: looks && board ? looks.family(sign.look.rowsFont, TEXT_FONT) : TEXT_FONT };
    const key = JSON.stringify([sign, text, w, h, board, looks?.version]);
    const draw = (canvas?: HTMLCanvasElement) => (board ? drawBoard(sign, board.title, board.lines, board.empty, w, h, paint, canvas) : drawSign(sign, text, w, h, paint, canvas));
    if (this.sign?.key === key) return;
    if (!this.sign) {
      // Off the picture it showed: the sign has its own texture.
      this.dropPending();
      this.unsub?.();
      this.unsub = null;
      this.texture?.release();
      this.texture = null;
      this.textureKey = '';
      const canvas = draw();
      this.sign = { canvas, texture: signTexture(canvas), key };
      this.sheet = { frames: 1, vertical: false };
      this.shownFrame = -1;
      this.setMap(this.sign.texture);
      // The heading face may still be loading: draw again once it is in.
      void document.fonts?.ready.then(() => {
        if (this.sign) this.sign.key = '';
      });
      return;
    }
    draw(this.sign.canvas);
    this.sign.texture.needsUpdate = true;
    this.sign.key = key;
  }

  private dropSign(): void {
    if (!this.sign) return;
    this.sign.texture.dispose();
    this.sign = null;
  }

  private dropPending(): void {
    if (!this.pending) return;
    this.pending.unsub();
    this.pending.texture.release();
    this.pending = null;
  }

  /**
   * Holds the first few pictures of this object's "change sprite" actions, so switching to them
   * never waits. Only a few: a rule can list dozens (a random one of 24 GIFs), and loading them
   * all on entering the room took gigabytes. The rest load when their turn comes, and the old
   * picture stays on screen until the new one is in (see bindTexture).
   */
  private preloadRuleSprites(): void {
    const pixelArt = this.object.sprite.pixelArt;
    const wanted = new Set<string>();
    for (const rule of this.object.rules) {
      for (const a of rule.actions) {
        if (wanted.size >= MAX_PRELOADED_SPRITES) break;
        if (a.type === 'setSprite' && a.assetId) wanted.add(`${a.assetId}|${pixelArt}`);
      }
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
    for (const m of [this.mesh.material, this.soft.material, this.seatDepth.material]) {
      m.map = t;
      m.needsUpdate = true;
    }
    this.softPass = hasSoftAlpha(t);
    this.hardEdges = t.magFilter === THREE.NearestFilter && t.minFilter === THREE.NearestFilter;
  }

  dispose(): void {
    this.unsub?.();
    this.texture?.release();
    this.dropPending();
    this.dropSign();
    for (const tex of this.preloaded.values()) tex.release();
    this.preloaded.clear();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.soft.material.dispose();
    this.seatDepth.material.dispose();
    this.group.removeFromParent();
  }
}

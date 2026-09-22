import * as THREE from 'three';
import type { SubspaceObject } from '../../types/subspace';
import { Spring } from '../../ui/motion/spring';
import { bodySpring, softSpring } from '../../ui/motion/tokens';
import { createSpriteGeometry, createSpriteMaterial, setAnchor, setFrameUV } from '../rendering/sprite';
import type { SpriteTexture, TextureCache } from '../rendering/TextureCache';

const SELECTED_TINT = new THREE.Color(0xdde6ff);
const WHITE = new THREE.Color(0xffffff);
/** Opacity of hidden objects while the owner edits (so they can still be found). */
const GHOST_OPACITY = 0.3;

/**
 * Shared behaviour of placed objects: sprite texture and frames, and the soft motion —
 * floating in on creation, a small crouch-and-settle when moved, fading on hide/delete.
 */
export abstract class ObjectView<T extends SubspaceObject> {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  protected object: T;
  protected readonly appear = new Spring(0, softSpring);
  /** Vertical squash for the "crouch before settling" when an object is (re)placed. */
  protected readonly squash = new Spring(1, bodySpring);
  protected readonly px = new Spring(0, softSpring);
  protected readonly py = new Spring(0, softSpring);
  protected readonly pz = new Spring(0, softSpring);
  private texture: SpriteTexture | null = null;
  private textureKey = '';
  private unsub: (() => void) | null = null;
  private clock = 0;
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
    this.appear.target = 1;
  }

  get id(): string {
    return this.object.id;
  }

  get data(): T {
    return this.object;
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
    this.onceUntil = this.clock + this.object.sprite.frameCount / Math.max(0.5, this.object.sprite.fps);
    this.clock = Math.floor(this.clock);
  }

  /** Fade and shrink out, then call `done`. */
  remove(done: () => void): void {
    this.removing = done;
    this.appear.target = 0;
  }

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

  update(dt: number, camera: THREE.Camera): void {
    this.clock += dt;
    const o = this.object;
    const a = Math.max(0, Math.min(1.05, this.appear.update(dt)));
    const visibleTarget = o.visible ? 1 : this.editorMode ? GHOST_OPACITY : 0;
    const m = this.mesh.material;
    m.opacity = a * visibleTarget;
    m.transparent = true;
    m.depthWrite = m.opacity > 0.95;
    this.mesh.visible = m.opacity > 0.01;
    m.color.lerpColors(WHITE, SELECTED_TINT, this.selected && this.editorMode ? 1 : 0);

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
    const count = s.assetId ? s.frameCount : 1;
    let frame = 0;
    if (count > 1 && (this.object.animation.playing || this.clock < this.onceUntil)) frame = Math.floor(this.clock * s.fps) % count;
    if (frame === this.shownFrame) return;
    this.shownFrame = frame;
    setFrameUV(this.mesh.geometry, frame, count, this.object.flipX);
  }

  private bindTexture(): void {
    const s = this.object.sprite;
    const shape = this.object.kind === 'wall' ? 'poster' : 'thing';
    const frames = s.assetId ? s.frameCount : 1;
    const key = `${s.assetId ?? shape}|${s.pixelArt}|${s.frameWidth * frames}x${s.frameHeight}|${this.object.flipX}`;
    if (key === this.textureKey) return;
    this.textureKey = key;
    this.shownFrame = -1;
    this.unsub?.();
    this.texture?.release();
    const tex = this.textures.acquire(s.assetId, s.pixelArt, shape, s.frameWidth * frames, s.frameHeight);
    this.texture = tex;
    this.mesh.material.map = tex.texture;
    this.mesh.material.needsUpdate = true;
    this.unsub = tex.onChange((t) => {
      this.mesh.material.map = t;
      this.mesh.material.needsUpdate = true;
    });
  }

  dispose(): void {
    this.unsub?.();
    this.texture?.release();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.group.removeFromParent();
  }
}

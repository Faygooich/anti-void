import { computeLayout } from '../../game/character/layout';
import { usualLook } from './cereteelSystem';
import * as THREE from 'three';
import { MOVEMENT } from '../../config/player';
import { Engine } from '../../game/Engine';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import { TextureCache } from '../../game/rendering/TextureCache';
import { resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { BodyPartId, CharacterData, EmoteId } from '../../types/character';
import type { Face } from './cereteel';
import { APPEAR, CAP_DROP, VANISH, WINK, type GuideClip } from './guidePoses';

/*
 * Церетэл the tutorial guide: drawn on a see-through layer over the whole page, like the home
 * screen's Матия, standing on the tops of the interface's own plates and buttons. He cannot be
 * picked up (the layer lets every click through). He gets about three ways: along the plate he
 * stands on, a jump to one near by, and «Пуф!» - into a point and out of one where he is wanted.
 */

/** A camera this narrow is nearly orthographic (as on the home screen). */
const FOV = 5;
const PITCH = THREE.MathUtils.degToRad(9);
/**
 * His size: the home screen frames its Матия for a stage 200 px tall; he is framed for a smaller
 * one, so he looks a little smaller than the player's Матия (the author's choice).
 */
const STAGE_PX = 170;
const STAGE_PX_SMALL = 140;

/** How far he still walks or jumps, px; anything further is «Пуф!». */
export const REACH = { walk: 240, jumpX: 420, jumpY: 260 };
/** Between vanishing and coming out, s. */
const GONE_S = 0.22;

/** The plates he can stand on, in every screen of the game. */
const FLOORS = [
  'h1.title',
  '.h2',
  '.btn:not(.btn-ghost)',
  '.card',
  '.card-plain',
  '.chip',
  '.matia-chip',
  '.gb-preview',
  '.world-row',
  '.whats-new-btn',
  '.tut-corner',
  '.label',
  '.segmented',
  '.input',
].join(',');

export interface Floor {
  x0: number;
  x1: number;
  /** World y of the top edge: where the feet go. */
  y: number;
  el: Element | null;
}

type Task =
  | { kind: 'walk'; to: number; done(): void }
  | { kind: 'jump'; from: THREE.Vector3; to: THREE.Vector3; floor: Element | null; t: number; T: number; arc: number; done(): void }
  | { kind: 'poof'; stage: 'out' | 'gone' | 'in'; t: number; to: THREE.Vector3; floor: Element | null; done(): void; resolved: boolean };

export interface GuideFrame {
  /** The top of his head on the page, px (null: not on the page now). */
  head: { x: number; y: number } | null;
  /** His box on the page, px. */
  box: DOMRect | null;
}

export class GuideController {
  readonly engine: Engine;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: TextureCache;
  readonly renderer: SpriteCharacterRenderer;
  private readonly walkSpeed: number;
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly ray = new THREE.Raycaster();
  private readonly v = new THREE.Vector3();
  /** CSS px per world unit. */
  private scale = 40;
  private readonly pos = new THREE.Vector3();
  /** The plate he stands on (null: the page's bottom edge). */
  private floorEl: Element | null = null;
  /** World y where he hangs in the air (no plate under him), else null. */
  private airY: number | null = null;
  private facing: 1 | -1 = 1;
  private task: Task | null = null;
  private clip: { def: GuideClip; t: number; done?: () => void } | null = null;
  /** His cap is not on him yet (the entrance: it comes down later, dropCap). */
  capOff = false;
  private shown = false;
  private disposed = false;
  /** Called every frame with where he is, for the speech bubble. */
  onFrame: ((f: GuideFrame) => void) | null = null;
  /** He goes into a point (false) or comes out of one (true): for the pop sound. */
  onPop: ((out: boolean) => void) | null = null;
  /** Textures held for the faces and the body, so nothing loads while the tutorial runs. */
  private warmed: { release(): void }[] = [];
  /** Slows his clock down (e2e frames of a move). */
  timeScale = 1;
  private faces: Partial<Record<Face, CharacterData>> = {};
  private faceTimer: ReturnType<typeof setTimeout> | null = null;
  /** Two tiny hims buzzing round his head like flies (summonFlies), until they are waved away. */
  private flies: { r: SpriteCharacterRenderer; t: number; phase: number; gone: number | null }[] = [];
  /** How big he is (1 = his usual size) and where that is going (sizeTo). */
  private size = 1;
  private sizeAnim: { from: number; to: number; t: number; T: number } | null = null;
  /** The face he shows now (null: his usual one), for checks. */
  face: Face | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    assets: AssetStore,
    private readonly character: CharacterData,
    private readonly opts: { reducedMotion?: boolean } = {},
  ) {
    this.engine = new Engine(canvas, { transparent: true });
    this.camera = this.engine.camera;
    this.camera.fov = FOV;
    this.camera.near = 1;
    this.camera.far = 5000;
    this.textures = new TextureCache(assets, this.engine.maxAnisotropy);
    this.renderer = new SpriteCharacterRenderer(this.textures, character);
    this.renderer.setDrawOrder(100, 1);
    this.renderer.setOverlay((pose, _dt, ctx) => {
      if (this.capOff) pose.hatScale = 0;
      this.clip?.def.apply(pose, this.clip.t, ctx.F, ctx.rig);
    });
    this.renderer.root.visible = false;
    this.engine.scene.add(this.renderer.root);
    this.walkSpeed = MOVEMENT.walkSpeed * resolveProfile(character).walkSpeed;
    this.frame();
    this.engine.add((dt) => this.tick(dt));
    this.engine.start();
  }

  // ─── The page as his world ──────────────────────────────────────────────────────────────

  private frame(): void {
    const stageH = Math.min(window.innerWidth, window.innerHeight) < 560 ? STAGE_PX_SMALL : STAGE_PX;
    // His own height at size 1: the camera frames that, so a bigger him really looks bigger.
    // In the New Year колпак he is framed by his usual height (the cap's), so he isn't drawn smaller.
    const usual = usualLook(this.character);
    const own = usual === this.character ? this.renderer.height : computeLayout(usual).totalHeight * usual.proportions.height * this.renderer.root.scale.y;
    const h = Math.max(0.6, own / this.size);
    this.scale = stageH / (2 * Math.tan(THREE.MathUtils.degToRad(15)) * (h * 2.9 + 1.2));
    const viewH = window.innerHeight / this.scale;
    const dist = viewH / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.camera.position.set(0, Math.sin(PITCH) * dist, Math.cos(PITCH) * dist);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  private toWorld(x: number, y: number): THREE.Vector3 {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const out = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, out) ?? out;
  }

  private toScreen(world: THREE.Vector3): { x: number; y: number } | null {
    this.v.copy(world).project(this.camera);
    if (!Number.isFinite(this.v.x)) return null;
    return { x: ((this.v.x + 1) / 2) * window.innerWidth, y: ((1 - this.v.y) / 2) * window.innerHeight };
  }

  /** The top edge of an element as a floor (null: not on the page, or too narrow to stand on). */
  floorOf(el: Element): Floor | null {
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return null;
    const a = this.toWorld(r.left + 8, r.top);
    const b = this.toWorld(r.right - 8, r.top);
    return { x0: a.x, x1: b.x, y: a.y, el };
  }

  /** Every plate he could stand on now, the page's bottom edge last. */
  floors(): Floor[] {
    const out: Floor[] = [];
    for (const el of document.querySelectorAll(FLOORS)) {
      if (el.closest('.guide-layer, .guide-demo')) continue;
      const f = this.floorOf(el);
      if (f) out.push(f);
    }
    out.push(this.bottom());
    return out;
  }

  private bottom(): Floor {
    const a = this.toWorld(0, window.innerHeight - 6);
    const b = this.toWorld(window.innerWidth, window.innerHeight - 6);
    return { x0: a.x + 1, x1: b.x - 1, y: a.y, el: null };
  }

  /**
   * The plate under him. When it goes away (the screen changed under his feet) he stays where he
   * was, hanging in the air, until a scene sends him somewhere - he does not drop to the bottom.
   */
  private floorNow(): Floor {
    if (!this.floorEl) return this.airY === null ? this.bottom() : { x0: this.pos.x - 0.1, x1: this.pos.x + 0.1, y: this.airY, el: null };
    const f = this.floorOf(this.floorEl);
    if (f) return f;
    return { x0: this.pos.x - 0.1, x1: this.pos.x + 0.1, y: this.pos.y, el: this.floorEl };
  }

  /** A point on an element's top: `at` 0 = its left end, 1 = its right end. */
  private spotOn(el: Element | null, at: number): { p: THREE.Vector3; floor: Element | null } {
    const f = (el && this.floorOf(el)) || this.bottom();
    const x = f.x0 + (f.x1 - f.x0) * Math.min(1, Math.max(0, at));
    return { p: new THREE.Vector3(x, f.y, 0), floor: f.el };
  }

  // ─── What he is told ────────────────────────────────────────────────────────────────────

  get visible(): boolean {
    return this.shown;
  }

  /** Comes out of a point on this element (the cap falling after him). */
  appearOn(el: Element | null, at = 0.5, clip: GuideClip = APPEAR): Promise<void> {
    const { p, floor } = this.spotOn(el, at);
    return new Promise((done) => {
      this.cancel();
      this.pos.copy(p);
      this.floorEl = floor;
      this.airY = null;
      this.task = { kind: 'poof', stage: 'in', t: 0, to: p, floor, done, resolved: false };
      this.startClip(clip);
      this.onPop?.(true);
      this.shown = true;
      this.renderer.root.visible = true;
    });
  }

  /**
   * Comes out of a point hanging in the air at a random spot, all of him (cap too) inside the
   * screen, `margin` px from its edges.
   */
  appearInAir(margin = 24, clip: GuideClip = APPEAR): Promise<void> {
    // His height on the page (the cap over his head: a bit more) and half his width.
    const h = this.renderer.height * this.scale * 1.2;
    const w = h * 0.6;
    const x = margin + w / 2 + Math.random() * Math.max(0, window.innerWidth - 2 * margin - w);
    const y = margin + h + Math.random() * Math.max(0, window.innerHeight - 2 * margin - h);
    const p = this.toWorld(x, y);
    return new Promise((done) => {
      this.cancel();
      this.pos.copy(p);
      this.floorEl = null;
      this.airY = p.y;
      this.task = { kind: 'poof', stage: 'in', t: 0, to: p, floor: null, done, resolved: false };
      this.startClip(clip);
      this.onPop?.(true);
      this.shown = true;
      this.renderer.root.visible = true;
    });
  }

  /** Into a point, and gone. */
  vanish(): Promise<void> {
    return new Promise((done) => {
      this.cancel();
      this.task = { kind: 'poof', stage: 'out', t: 0, to: this.pos.clone(), floor: null, done, resolved: false };
      this.startClip(VANISH);
      this.onPop?.(false);
    });
  }

  /**
   * «Пуф!» for the last time: he goes into a point and his cap stays hanging where it was for
   * `hangMs`, then it is gone too (shrinking in a blink).
   */
  async vanishLeavingCap(hangMs = 500): Promise<void> {
    // The renderer keeps its parts to itself; the hat's mesh is copied as it is drawn this moment
    // (same picture, same place) and left in the air while he goes.
    const hat = (this.renderer as unknown as { nodes: Record<'hat', { mesh: THREE.Mesh }> }).nodes.hat.mesh;
    let cap: THREE.Mesh | null = null;
    if (hat.visible && !this.capOff) {
      hat.updateWorldMatrix(true, false);
      cap = new THREE.Mesh(hat.geometry, hat.material);
      hat.matrixWorld.decompose(cap.position, cap.quaternion, cap.scale);
      cap.renderOrder = hat.renderOrder;
      this.engine.scene.add(cap);
      this.capOff = true;
    }
    await this.vanish();
    if (!cap) return;
    await new Promise((r) => setTimeout(r, hangMs));
    const from = cap.scale.clone();
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / 150);
        cap!.scale.copy(from).multiplyScalar(Math.max(0.001, 1 - k));
        if (k < 1) requestAnimationFrame(step);
        else done();
      };
      step();
    });
    this.engine.scene.remove(cap);
    this.capOff = false;
  }

  /** Stands there at once (no animation): for the demo and for coming back to a screen. */
  placeOn(el: Element | null, at = 0.5): void {
    this.cancel();
    const { p, floor } = this.spotOn(el, at);
    this.pos.copy(p);
    this.floorEl = floor;
    this.shown = true;
    this.renderer.root.visible = true;
  }

  /** Gets to a point on this element: walking, a jump, or «Пуф!», whichever is near enough. */
  goTo(el: Element | null, at = 0.5, how: 'auto' | 'jump' | 'poof' = 'auto'): Promise<void> {
    const { p, floor } = this.spotOn(el, at);
    return new Promise((done) => {
      this.cancel();
      if (!this.shown) {
        this.task = null;
        void this.appearOn(el, at).then(done);
        return;
      }
      const here = this.toScreen(this.pos);
      const there = this.toScreen(p);
      const dx = here && there ? Math.abs(there.x - here.x) : Infinity;
      const dy = here && there ? Math.abs(there.y - here.y) : Infinity;
      const same = floor === this.floorEl && dy < 4;
      if (how === 'auto' && same && dx <= REACH.walk) this.task = { kind: 'walk', to: p.x, done };
      else if (how === 'jump' || (how === 'auto' && dx <= REACH.jumpX && dy <= REACH.jumpY && !this.opts.reducedMotion)) {
        const T = Math.min(0.95, 0.45 + (Math.hypot(dx, dy) / this.scale) * 0.05);
        const arc = 0.9 + Math.max(0, p.y - this.pos.y) * 0.35;
        this.task = { kind: 'jump', from: this.pos.clone(), to: p, floor, t: 0, T, arc, done };
      } else {
        this.task = { kind: 'poof', stage: 'out', t: 0, to: p, floor, done, resolved: false };
        this.startClip(VANISH);
        this.onPop?.(false);
      }
    });
  }

  /** One of his emotes (Узрите!, Пуф!, Хлопки, Иди сюда, Монетка, Корона). */
  emote(id: EmoteId): void {
    if (this.shown && !this.task) this.renderer.playEmote(id);
  }

  /**
   * Loads every picture of his (the body and the drawn faces) into the GPU now and keeps them there,
   * so a face swap or his first frame never waits for a texture.
   */
  async warm(characters: CharacterData[]): Promise<void> {
    const waits: Promise<void>[] = [];
    for (const c of characters) {
      for (const [id, part] of Object.entries(c.parts) as [BodyPartId, CharacterData['parts'][BodyPartId]][]) {
        const sp = part?.enabled ? part.sprite : null;
        if (!sp?.assetId) continue;
        const tex = this.textures.acquire(sp.assetId, sp.pixelArt, id, sp.frameWidth, sp.frameHeight);
        this.warmed.push(tex);
        waits.push(
          new Promise<void>((done) => {
            if (tex.ready) return done();
            const off = tex.onChange(() => {
              if (!tex.ready) return;
              off();
              done();
            });
          }).then(() => this.engine.renderer.initTexture(tex.texture)),
        );
      }
    }
    await Promise.all(waits);
  }

  /** Makes him `k` times his usual size, at once (seconds 0) or smoothly over `seconds`. */
  sizeTo(k: number, seconds = 0): void {
    if (seconds <= 0) {
      this.sizeAnim = null;
      this.size = k;
      this.renderer.setSize(k);
    } else this.sizeAnim = { from: this.size, to: k, t: 0, T: seconds };
  }

  /**
   * «Я вот один-»: two tiny copies of him pop up and buzz round his head like flies for `seconds`,
   * then each goes «Пуф!» (a ring), waved away.
   */
  summonFlies(seconds: number): void {
    if (!this.shown || this.flies.length) return;
    for (let i = 0; i < 2; i++) {
      const r = new SpriteCharacterRenderer(this.textures, this.character);
      r.setDrawOrder(110 + i, 1);
      r.setSize(0.26 * this.size);
      r.spawnFx({ kind: 'ring' });
      this.engine.scene.add(r.root);
      this.flies.push({ r, t: 0, phase: i * Math.PI, gone: seconds + i * 0.18 });
    }
    this.onPop?.(true);
  }

  private updateFlies(dt: number): void {
    if (!this.flies.length) return;
    const h = this.renderer.height;
    const head = this.pos.clone().setY(this.pos.y + h * 0.85);
    for (const f of this.flies) {
      f.t += dt;
      // A loose figure-eight round his head, quick and a bit jittery, as flies go.
      const a = f.t * 5.2 + f.phase;
      const x = Math.sin(a) * h * 0.55 + Math.sin(f.t * 17 + f.phase) * h * 0.03;
      const y = Math.sin(a * 2) * h * 0.18 + Math.cos(f.t * 13) * h * 0.03;
      f.r.root.position.set(head.x + x, head.y + y, 0.1);
      f.r.update(dt, { speed: 0, walkSpeed: this.walkSpeed, motion: 'idle', grounded: false, facing: Math.cos(a) > 0 ? 1 : -1, cameraYaw: 0, lift: 0 });
      if (f.gone !== null && f.t >= f.gone) {
        f.gone = null;
        f.r.spawnFx({ kind: 'ring' });
        this.onPop?.(false);
        // The ring stays a moment where the fly was; the fly itself is gone at once.
        const r = f.r;
        r.setOpacity(0);
        setTimeout(() => {
          this.engine.scene.remove(r.root);
          r.dispose();
        }, 900);
      }
    }
    this.flies = this.flies.filter((f) => f.gone !== null);
  }

  /** His drawn faces (cereteel.ts loadFaces). */
  setFaces(faces: Partial<Record<Face, CharacterData>>): void {
    this.faces = faces;
  }

  /** Shows a face for a while (a wink, a squint), then his usual one again. Not drawn yet: his usual head. */
  showFace(face: Face, ms: number): void {
    if (this.faceTimer) clearTimeout(this.faceTimer);
    this.face = face;
    if (face === 'wink') void this.playClip(WINK);
    // The picture is drawn facing one way and flipped for the other: then the other-eye wink, so it
    // is always the same eye that winks.
    const flipped = this.facing !== (this.character.artFacing === 'left' ? -1 : 1);
    const drawn = (face === 'wink' && flipped && this.faces.winkMirror) || this.faces[face];
    if (drawn) this.renderer.setCharacter(drawn);
    this.faceTimer = setTimeout(() => {
      this.faceTimer = null;
      this.face = null;
      if (drawn) this.renderer.setCharacter(this.character);
    }, ms);
  }

  /** Looks toward a page point (turns to face it). */
  lookAt(x: number): void {
    const here = this.toScreen(this.pos);
    if (here) this.facing = x >= here.x ? 1 : -1;
  }

  /** Stops whatever move is under way where it is (the promise of that move settles). */
  private cancel(): void {
    const t = this.task;
    if (!t) return;
    this.task = null;
    if (t.kind === 'poof' && t.stage !== 'in') {
      // Cut off mid-vanish: he is where he was going, as if he had come out there.
      this.pos.copy(t.to);
      this.floorEl = t.floor;
      this.renderer.root.visible = this.shown;
    }
    if (t.kind === 'jump') {
      this.pos.copy(t.to);
      this.floorEl = t.floor;
    }
    this.clip = null;
    this.renderer.setOpacity(1);
    t.done();
  }

  private startClip(def: GuideClip): void {
    this.clip?.done?.();
    this.clip = { def, t: 0 };
    this.renderer.stopEmote();
  }

  /** Plays one of his own clips where he stands (not while he is on the move); resolves at its end. */
  playClip(def: GuideClip): Promise<void> {
    if (!this.shown || this.task) return Promise.resolve();
    return new Promise((done) => {
      this.startClip(def);
      if (this.clip) this.clip.done = done;
    });
  }

  /** The entrance's cap: it comes down from above the screen onto his head. */
  dropCap(): Promise<void> {
    this.capOff = false;
    return this.playClip(CAP_DROP);
  }

  // ─── Frame ──────────────────────────────────────────────────────────────────────────────

  private tick(realDt: number): void {
    if (this.disposed) return;
    const dt = realDt * this.timeScale;
    this.frame();
    let speed = 0;
    let grounded = true;
    const t = this.task;
    const floor = this.floorNow();
    if (this.sizeAnim) {
      const a = this.sizeAnim;
      a.t += dt;
      const u = Math.min(1, a.t / a.T);
      const e = u * u * (3 - 2 * u);
      this.size = a.from + (a.to - a.from) * e;
      this.renderer.setSize(this.size);
      if (u >= 1) this.sizeAnim = null;
    }
    this.updateFlies(dt);
    if (this.clip) {
      const before = this.clip.t;
      this.clip.t += dt;
      for (const at of this.clip.def.rings) if (before < at && this.clip.t >= at) this.renderer.spawnFx({ kind: 'ring' });
      // A clip played on the spot (playClip) ends by itself.
      if (this.clip.done && !this.task && this.clip.t >= this.clip.def.seconds) {
        const done = this.clip.done;
        this.clip = null;
        done();
      }
    }
    if (t?.kind === 'walk') {
      const to = Math.min(floor.x1, Math.max(floor.x0, t.to));
      const d = to - this.pos.x;
      if (Math.abs(d) <= Math.max(0.02, this.walkSpeed * dt)) {
        this.pos.x = to;
        this.task = null;
        t.done();
      } else {
        this.facing = d > 0 ? 1 : -1;
        this.pos.x += Math.sign(d) * this.walkSpeed * dt;
        speed = this.walkSpeed;
      }
    } else if (t?.kind === 'jump') {
      t.t += dt;
      const u = Math.min(1, t.t / t.T);
      this.pos.lerpVectors(t.from, t.to, u);
      this.pos.y += t.arc * 4 * u * (1 - u);
      if (Math.abs(t.to.x - t.from.x) > 0.05) this.facing = t.to.x > t.from.x ? 1 : -1;
      grounded = u >= 1;
      if (u >= 1) {
        this.floorEl = t.floor;
        this.task = null;
        t.done();
      }
    } else if (t?.kind === 'poof') {
      t.t += dt;
      if (t.stage === 'out' && t.t >= VANISH.seconds) {
        this.renderer.root.visible = false;
        if (t.floor === null && t.to.equals(this.pos)) {
          // Only vanishing: gone for good.
          this.shown = false;
          this.clip = null;
          this.task = null;
          t.done();
        } else {
          t.stage = 'gone';
          t.t = 0;
        }
      } else if (t.stage === 'gone' && t.t >= GONE_S) {
        this.pos.copy(t.to);
        this.floorEl = t.floor;
        t.stage = 'in';
        t.t = 0;
        this.startClip(APPEAR);
        this.onPop?.(true);
        this.renderer.root.visible = true;
        this.shown = true;
      } else if (t.stage === 'in') {
        // He is there once he is full size; the rest of the clip (the cap landing) plays on.
        if (!t.resolved && t.t >= 0.55) {
          t.resolved = true;
          t.done();
        }
        if (t.t >= (this.clip?.def.seconds ?? APPEAR.seconds)) {
          this.clip = null;
          this.task = null;
        }
      }
    }
    // Stuck to the plate under him, wherever the page has moved it (not in the air, not while gone).
    const task = this.task;
    // While he vanishes too: if the page moves under him then, he must not vanish from where his plate was.
    // (The plate is asked again: a landing this frame has just changed it.)
    if (!task || task.kind === 'walk' || (task.kind === 'poof' && task.stage !== 'gone')) this.pos.y = this.floorNow().y;
    this.renderer.root.position.set(this.pos.x, this.pos.y, 0);
    this.renderer.update(dt, {
      speed,
      walkSpeed: this.walkSpeed,
      motion: speed > 0 ? 'walk' : 'idle',
      grounded,
      facing: this.facing,
      cameraYaw: 0,
      lift: 0,
    });
    this.onFrame?.(this.where());
  }

  /** Where he is on the page now. */
  get frameNow(): GuideFrame {
    return this.where();
  }

  /**
   * Somewhere else he is drawn meanwhile (the finale's visit in the room): his bubbles follow that.
   * Null: himself, here.
   */
  follow: (() => GuideFrame) | null = null;

  private where(): GuideFrame {
    if (this.follow) return this.follow();
    if (!this.shown || !this.renderer.root.visible) return { head: null, box: null };
    const head = this.toScreen(this.renderer.handles().headTop);
    const feet = this.toScreen(this.pos);
    if (!head || !feet) return { head: null, box: null };
    const w = (feet.y - head.y) * 0.9;
    return { head, box: new DOMRect(feet.x - w / 2, head.y, w, feet.y - head.y) };
  }

  dispose(): void {
    this.disposed = true;
    for (const w of this.warmed) w.release();
    if (this.faceTimer) clearTimeout(this.faceTimer);
    this.cancel();
    this.renderer.dispose();
    this.textures.dispose();
    this.engine.dispose();
  }
}

import * as THREE from 'three';
import { GameSession } from '../../game/GameSession';
import { PhotoOverlay } from '../../game/photo/PhotoOverlay';
import { hostPhotoRoom } from '../../game/photo/photoRoom';
import { solve } from '../../game/character/poseKit';
import type { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import { onPhotoFloor, PHOTO_POSE_CHANNELS, PHOTO_POSE_LIMITS, PHOTO_WALL_MARGIN, restPhotoPose, type PhotoBackdrop, type PhotoCamera, type PhotoEntry, type PhotoPose, type PhotoPoseChannel, type PhotoScene } from '../../model/groupPhoto';
import { nearestInside } from '../../model/roomShape';
import type { NetworkSession } from '../../network/RoomManager';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import type { SubspaceData } from '../../types/subspace';

/** Her place and pose on the photo, as the player is editing it. */
export interface PhotoDraft {
  character: CharacterData;
  x: number;
  z: number;
  facing: 1 | -1;
  pose: PhotoPose;
}

type HandleId = 'handL' | 'handR' | 'footL' | 'footR' | 'headTop';
const HANDLES: HandleId[] = ['handL', 'handR', 'footL', 'footR', 'headTop'];

interface Figure {
  renderer: SpriteCharacterRenderer;
  key: string;
  /** Read every frame by the pose overlay. */
  pose: PhotoPose;
  x: number;
  z: number;
  facing: 1 | -1;
}

/** What the stage stands its Матии in: the whole room (GameSession) or the flat backdrop's overlay. */
interface PhotoView {
  readonly yaw: number;
  readonly eye: THREE.Vector3;
  add(c: CharacterData): SpriteCharacterRenderer;
  remove(r: SpriteCharacterRenderer): void;
  toClient(world: THREE.Vector3): { x: number; y: number; depth: number };
  floorUnder(x: number, y: number): { x: number; z: number } | null;
  onBillboardPlane(x: number, y: number, through: THREE.Vector3): THREE.Vector3 | null;
}

const viewOfGame = (g: GameSession): PhotoView => ({
  get yaw() {
    return g.photoYaw;
  },
  get eye() {
    return g.engine.camera.position;
  },
  add: (c) => g.addPhotoFigure(c),
  remove: (r) => g.removePhotoFigure(r),
  toClient: (w) => g.toClient(w),
  floorUnder: (x, y) => g.floorUnder(x, y),
  onBillboardPlane: (x, y, t) => g.onBillboardPlane(x, y, t),
});

const viewOfOverlay = (o: PhotoOverlay): PhotoView => ({
  get yaw() {
    return o.yaw;
  },
  get eye() {
    return o.camera.position;
  },
  add: (c) => o.addPhotoFigure(c),
  remove: (r) => o.removePhotoFigure(r),
  toClient: (w) => o.toClient(w),
  floorUnder: (x, y) => o.floorUnder(x, y),
  onBillboardPlane: (x, y, t) => o.onBillboardPlane(x, y, t),
});

const clampTo = (c: PhotoPoseChannel, v: number) => Math.max(-PHOTO_POSE_LIMITS[c], Math.min(PHOTO_POSE_LIMITS[c], v));

/**
 * The group photo's stage: the copy of the room in this tab (photoRoom.ts) drawn by the game's own
 * GameSession from the author's camera, every Матия of the photo standing in it, and — when the
 * player has one there — the five rings on hers (hands, feet, top of the head) to pose her with, and
 * her body to drag her about the floor. The pose is the animator's own channels (PoseOverlay).
 */
export class PhotoStage {
  /** The whole room (the admin choosing a camera, the pictures drawn once); null on the flat backdrop. */
  game: GameSession | null = null;
  /** The flat backdrop's Матии (the editor everyone gets once the backdrop is drawn). */
  private overlay: PhotoOverlay | null = null;
  private view: PhotoView | null = null;
  private room: SubspaceData['room'] | null = null;
  private session: NetworkSession | null = null;
  readonly figures = new Map<string, Figure>();
  private mine: PhotoDraft | null = null;
  private myName = '';
  private offFrame: (() => void) | null = null;
  private readonly handleEls = new Map<HandleId, HTMLElement>();
  private drag: { kind: 'move'; dx: number; dz: number } | { kind: HandleId } | null = null;
  private last = performance.now();
  private disposed = false;
  /** The view is pinched in: scale and offset of the stage, px. */
  private zoom = { k: 1, x: 0, y: 0 };
  private pinch: { d: number; k: number; cx: number; cy: number; x: number; y: number } | null = null;
  private pan: { id: number; x: number; y: number; ox: number; oy: number } | null = null;
  private readonly pointers = new Map<number, { x: number; y: number }>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** The layer over the canvas that takes the pointer (and holds the rings). */
    private readonly layer: HTMLElement,
    /** What is scaled when the view is pinched. */
    private readonly zoomed: HTMLElement,
    private readonly assets: AssetStore,
    /** Her draft changed by the player's hand (save it); set by whoever holds the stage now. */
    public onEdit: (d: PhotoDraft) => void = () => undefined,
  ) {}

  /**
   * Opens the copy of the room. `camera` null = the admin's free camera (choosing it); `cull`: load only
   * what that camera's frame shows (never with a free camera).
   */
  async open(scene: PhotoScene, host: CharacterData, camera: PhotoCamera | null, cull = false): Promise<void> {
    const session = await hostPhotoRoom(scene.subspace, this.assets, host, cull ? camera : null);
    if (this.disposed) {
      session.close();
      return;
    }
    this.session = session;
    const game = new GameSession(this.canvas, session, host, this.assets, null);
    this.game = game;
    this.view = viewOfGame(game);
    this.room = scene.subspace.room;
    game.setPhotoView(camera ? camera : 'free');
    this.offFrame = game.onFrame(() => this.frame());
    this.listen();
  }

  /**
   * Opens the flat editor: the backdrop (a picture the window shows under this stage's canvas) and
   * only the Матии drawn over it, through the same camera, in the room's light kept with it.
   */
  openFlat(scene: PhotoScene, backdrop: PhotoBackdrop): void {
    const camera = scene.camera;
    if (!camera) throw new Error('no camera');
    const overlay = new PhotoOverlay(this.canvas, this.assets, camera, backdrop.light);
    this.overlay = overlay;
    this.view = viewOfOverlay(overlay);
    this.room = scene.subspace.room;
    this.offFrame = overlay.onFrame(() => this.frame());
    this.listen();
  }

  private listen(): void {
    this.layer.addEventListener('pointerdown', this.down);
    this.layer.addEventListener('pointermove', this.move);
    this.layer.addEventListener('pointerup', this.up);
    this.layer.addEventListener('pointercancel', this.up);
    this.layer.addEventListener('wheel', this.wheel, { passive: false });
  }

  /** The admin's camera was chosen: from now on the fixed one. */
  fixCamera(camera: PhotoCamera | null): void {
    this.game?.setPhotoView(camera ?? 'free');
  }

  /** Everyone on the photo (the player's own Матия comes from `mine` while she is being edited). */
  setEntries(entries: readonly PhotoEntry[], myName: string): void {
    this.myName = myName;
    const want = new Map<string, { character: CharacterData; x: number; z: number; facing: 1 | -1; pose: PhotoPose }>();
    for (const e of entries) if (e.username !== myName) want.set(e.username, e);
    if (this.mine) want.set(myName, this.mine);
    this.sync(want);
  }

  /** The player's own Матия (null = not on the photo). */
  setMine(d: PhotoDraft | null, entries: readonly PhotoEntry[]): void {
    this.mine = d ? { ...d, pose: { ...d.pose } } : null;
    this.setEntries(entries, this.myName);
    this.layer.classList.toggle('photo-has-mine', !!d);
  }

  get draft(): PhotoDraft | null {
    return this.mine;
  }

  private sync(want: Map<string, { character: CharacterData; x: number; z: number; facing: 1 | -1; pose: PhotoPose }>): void {
    const game = this.view;
    if (!game) return;
    for (const [name, f] of this.figures) {
      if (!want.has(name)) {
        game.remove(f.renderer);
        this.figures.delete(name);
      }
    }
    for (const [name, e] of want) {
      const key = JSON.stringify(e.character);
      let f = this.figures.get(name);
      if (f && f.key !== key) {
        game.remove(f.renderer);
        f = undefined;
      }
      if (!f) {
        const renderer = game.add(e.character);
        const fig: Figure = { renderer, key, pose: { ...e.pose }, x: e.x, z: e.z, facing: e.facing };
        renderer.setOverlay((p) => {
          for (const c of PHOTO_POSE_CHANNELS) p[c] = fig.pose[c];
        });
        this.figures.set(name, fig);
        f = fig;
      }
      f.pose = { ...e.pose };
      f.x = e.x;
      f.z = e.z;
      f.facing = e.facing;
    }
  }

  private frame(): void {
    const game = this.view;
    if (!game) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const yaw = game.yaw;
    for (const [name, f] of this.figures) {
      if (name === this.myName && this.mine) {
        f.pose = this.mine.pose;
        f.x = this.mine.x;
        f.z = this.mine.z;
        f.facing = this.mine.facing;
      }
      f.renderer.root.position.set(f.x, 0, f.z);
      f.renderer.update(dt, { speed: 0, walkSpeed: 1, motion: 'idle', grounded: true, facing: f.facing, cameraYaw: yaw, cameraPos: game.eye, lift: 0 });
    }
    this.placeHandles();
  }

  private myFigure(): Figure | null {
    return this.mine ? (this.figures.get(this.myName) ?? null) : null;
  }

  private placeHandles(): void {
    const f = this.myFigure();
    const game = this.view;
    const box = this.layer.getBoundingClientRect();
    // the figure's own matrices after this frame's pose
    f?.renderer.root.updateMatrixWorld(true);
    for (const id of HANDLES) {
      let el = this.handleEls.get(id);
      if (!f || !game) {
        if (el) el.style.display = 'none';
        continue;
      }
      if (!el) {
        el = document.createElement('span');
        el.className = `photo-handle photo-handle-${id}`;
        el.dataset.handle = id;
        el.setAttribute('aria-hidden', 'true');
        this.layer.appendChild(el);
        this.handleEls.set(id, el);
      }
      const at = game.toClient(f.renderer.handles()[id]);
      el.style.display = '';
      el.style.transform = `translate(${at.x - box.left}px, ${at.y - box.top}px)`;
      el.classList.toggle('photo-handle-on', this.drag !== null && 'kind' in this.drag && this.drag.kind === id);
    }
  }

  /** Whether a screen point is on her figure (between her head, hands and feet, a little wider). */
  private onMine(x: number, y: number): boolean {
    const f = this.myFigure();
    const game = this.view;
    if (!f || !game) return false;
    const h = f.renderer.handles();
    const pts = [h.headTop, h.handL, h.handR, h.footL, h.footR, h.hips].map((p) => game.toClient(p));
    const pad = 14;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return x >= Math.min(...xs) - pad && x <= Math.max(...xs) + pad && y >= Math.min(...ys) - pad && y <= Math.max(...ys) + pad;
  }

  private readonly down = (e: PointerEvent): void => {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      // two fingers: the view is pinched (whatever the first one was doing stops)
      this.drag = null;
      this.pan = null;
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), k: this.zoom.k, cx: (a!.x + b!.x) / 2, cy: (a!.y + b!.y) / 2, x: this.zoom.x, y: this.zoom.y };
      return;
    }
    const target = e.target as HTMLElement;
    const handle = target.dataset?.handle as HandleId | undefined;
    if (handle && this.mine) {
      this.drag = { kind: handle };
    } else if (this.mine && this.onMine(e.clientX, e.clientY)) {
      const p = this.view?.floorUnder(e.clientX, e.clientY);
      this.drag = { kind: 'move', dx: p ? this.mine.x - p.x : 0, dz: p ? this.mine.z - p.z : 0 };
    } else if (this.zoom.k > 1.01) {
      this.pan = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: this.zoom.x, oy: this.zoom.y };
    } else return;
    this.layer.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  private readonly move = (e: PointerEvent): void => {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const k = Math.max(1, Math.min(3, (this.pinch.k * d) / Math.max(1, this.pinch.d)));
      this.setZoom(k, this.pinch.x, this.pinch.y);
      return;
    }
    if (this.pan && this.pan.id === e.pointerId) {
      this.setZoom(this.zoom.k, this.pan.ox + (e.clientX - this.pan.x), this.pan.oy + (e.clientY - this.pan.y));
      return;
    }
    const d = this.drag;
    const mine = this.mine;
    const game = this.view;
    if (!d || !mine || !game) return;
    if (d.kind === 'move') {
      const p = game.floorUnder(e.clientX, e.clientY);
      if (!p) return;
      this.placeOnFloor(p.x + d.dx, p.z + d.dz);
      return;
    }
    const f = this.myFigure();
    if (!f) return;
    const at = game.onBillboardPlane(e.clientX, e.clientY, new THREE.Vector3(mine.x, 0, mine.z));
    if (!at) return;
    this.poseBy(d.kind, f, at);
  };

  private readonly up = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pan?.id === e.pointerId) this.pan = null;
    const was = this.drag;
    this.drag = null;
    if (was && this.mine) this.onEdit(this.mine);
  };

  private readonly wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const k = Math.max(1, Math.min(3, this.zoom.k * Math.exp(-e.deltaY * 0.0015)));
    this.setZoom(k, this.zoom.x, this.zoom.y);
  };

  private setZoom(k: number, x: number, y: number): void {
    const w = this.layer.clientWidth;
    const h = this.layer.clientHeight;
    // never past the frame's own edges
    const mx = ((k - 1) * w) / 2;
    const my = ((k - 1) * h) / 2;
    this.zoom = { k, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
    this.zoomed.style.transform = k > 1.001 ? `translate(${this.zoom.x}px, ${this.zoom.y}px) scale(${k})` : '';
  }

  resetZoom(): void {
    this.setZoom(1, 0, 0);
  }

  private placeOnFloor(x: number, z: number): void {
    const mine = this.mine;
    const room = this.roomDims();
    if (!mine || !room) return;
    const p = onPhotoFloor({ room }, x, z) ? { x, z } : nearestInside(room, x, z, PHOTO_WALL_MARGIN + 0.01);
    mine.x = p.x;
    mine.z = p.z;
  }

  private roomDims() {
    return this.session?.client.state.subspace.room ?? this.room;
  }

  /** Where a new Матия comes in: the floor in the middle of the frame. */
  spotInMiddle(): { x: number; z: number } {
    const game = this.view;
    const room = this.roomDims();
    const r = this.canvas.getBoundingClientRect();
    const p = game?.floorUnder(r.left + r.width / 2, r.top + r.height * 0.7) ?? { x: 0, z: 0 };
    return room ? nearestInside(room, p.x, p.z, PHOTO_WALL_MARGIN + 0.01) : p;
  }

  /** Drags a hand, a foot or the top of the head to a point (world, on her plane). */
  private poseBy(id: HandleId, f: Figure, world: THREE.Vector3): void {
    const r = f.renderer;
    const rig = r.rig;
    const pose = this.mine!.pose;
    const F = r.artForward;
    if (id === 'headTop') {
      // Lean the body and tip the head toward the finger, around the hips (her own upright plane).
      const hips = r.toFigure(r.handles().hips);
      const at = r.toFigure(world);
      const tilt = Math.atan2(-(at.x - hips.x), Math.max(0.05, at.y - hips.y));
      pose.bodyRot = clampTo('bodyRot', tilt * 0.6);
      pose.headRot = clampTo('headRot', tilt - pose.bodyRot);
      return;
    }
    const t = r.toTorso(world);
    if (id === 'handL' || id === 'handR') {
      const side = id === 'handL' ? 'L' : 'R';
      const limb = side === 'L' ? rig.armL : rig.armR;
      const sol = solve(limb, t, { x: (side === 'L' ? -1 : 1) * 0.7, y: -1 }, F);
      pose[side === 'L' ? 'armL' : 'armR'] = clampTo(side === 'L' ? 'armL' : 'armR', sol.angle);
      pose[side === 'L' ? 'armLBend' : 'armRBend'] = clampTo(side === 'L' ? 'armLBend' : 'armRBend', sol.bend);
      return;
    }
    const side = id === 'footL' ? 'L' : 'R';
    const limb = side === 'L' ? rig.legL : rig.legR;
    const sol = solve(limb, t, { x: F, y: 0.3 }, F);
    // the animator stands legs upright against the torso's lean afterwards (plantLegs): ahead of it
    pose[side === 'L' ? 'legL' : 'legR'] = clampTo(side === 'L' ? 'legL' : 'legR', sol.angle + pose.bodyRot);
    pose[side === 'L' ? 'legLBend' : 'legRBend'] = clampTo(side === 'L' ? 'legLBend' : 'legRBend', sol.bend);
  }

  /** «Отразить»: she turns the other way, her pose with her. */
  mirror(): void {
    if (!this.mine) return;
    this.mine.facing = this.mine.facing === 1 ? -1 : 1;
    this.onEdit(this.mine);
  }

  resetPose(): void {
    if (!this.mine) return;
    this.mine.pose = restPhotoPose();
    this.onEdit(this.mine);
  }

  /** Hidden stage: drawn only now and then (pictures still arriving show up), time stands. Shown: as usual. */
  setHidden(hidden: boolean): void {
    if (this.game) this.game.engine.frozen = hidden;
    if (this.overlay) this.overlay.running = !hidden;
  }

  /** How many of the room's pictures are still coming (0 on the flat backdrop). */
  roomWaiting(): number {
    return this.game?.picturesWaiting() ?? 0;
  }

  /** Every figure's pictures have come. */
  figuresReady(): boolean {
    return [...this.figures.values()].every((f) => f.renderer.picturesReady);
  }

  /** The picture as it is, at an exact size. */
  shot(width: number, height: number): Promise<Blob> {
    if (!this.game) return Promise.reject(new Error('not open'));
    return this.game.photoShot(width, height);
  }

  dispose(): void {
    this.disposed = true;
    this.offFrame?.();
    this.layer.removeEventListener('pointerdown', this.down);
    this.layer.removeEventListener('pointermove', this.move);
    this.layer.removeEventListener('pointerup', this.up);
    this.layer.removeEventListener('pointercancel', this.up);
    this.layer.removeEventListener('wheel', this.wheel);
    for (const el of this.handleEls.values()) el.remove();
    this.handleEls.clear();
    this.figures.clear();
    this.game?.dispose();
    this.game = null;
    this.overlay?.dispose();
    this.overlay = null;
    this.view = null;
    this.session?.close();
    this.session = null;
  }
}

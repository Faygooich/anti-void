import * as THREE from 'three';
import { MOVEMENT } from '../../config/player';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import type { GameSession } from '../../game/GameSession';
import { TextureCache } from '../../game/rendering/TextureCache';
import { resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import type { GuideFrame } from './GuideController';
import type { Face } from './cereteel';
import { ENTRANCE, VANISH, WINK, type GuideClip } from './guidePoses';

/** Nearer than this to the middle of the room, the player's Матия is in his seat: he sits beside her. */
const SEAT_CLEAR = 1.2;
const BESIDE = 1.4;

/** Where he stands and how big he is, when not beside the player's Матия at his usual size. */
export interface VisitPlace {
  x: number;
  z: number;
  /** 0 on the floor, 1 as high as he fits under the ceiling (he hangs in the air there). */
  lift: number;
  size: number;
}

/**
 * The finale: Церетэл in the player's own room, among its things, like a Матия of theirs - drawn in
 * the game's own scene by the game's own renderer, seen only by this player (nothing goes to the
 * room or the server). Where he is on the page (`frame`) is for his bubbles. The same figure drops in
 * on busy subspaces now and then (`place`: see cereteelDropIn.ts).
 */
export class RoomVisit {
  private readonly textures: TextureCache;
  private readonly shared: boolean;
  private readonly renderer: SpriteCharacterRenderer;
  private readonly walkSpeed: number;
  private readonly off: () => void;
  private readonly yawFrom = new THREE.Euler();
  private facing: 1 | -1 = 1;
  /** His own moves (the same pose layers as on the page): out of a point, into a point. */
  private clip: { def: GuideClip; t: number; done: () => void } | null = null;
  private capOff = false;
  /** Who he looks at instead of the player's Матия (a spot on the floor). */
  private lookAt: { x: number; z: number } | null = null;

  constructor(
    private readonly game: GameSession,
    assets: AssetStore,
    private readonly character: CharacterData,
    place: VisitPlace | null = null,
    /** His textures already held by the room (never disposed here); else his own, loaded now. */
    shared: TextureCache | null = null,
  ) {
    const engine = game.engine;
    this.shared = !!shared;
    this.textures = shared ?? new TextureCache(assets, engine.maxAnisotropy);
    this.renderer = new SpriteCharacterRenderer(this.textures, character);
    this.walkSpeed = MOVEMENT.walkSpeed * resolveProfile(character).walkSpeed;
    this.renderer.root.visible = false;
    this.renderer.setOverlay((pose, dt, ctx) => {
      if (this.capOff) pose.hatScale = 0;
      const c = this.clip;
      if (!c) return;
      c.t += dt;
      c.def.apply(pose, Math.min(c.t, c.def.seconds), ctx.F, ctx.rig);
      if (c.t >= c.def.seconds) {
        this.clip = null;
        c.done();
      }
    });
    if (place) {
      this.renderer.setSize(place.size);
      const ceiling = game.session.client.state.subspace.room.height;
      this.renderer.root.position.set(place.x, place.lift * Math.max(0, ceiling - this.renderer.height), place.z);
    } else this.renderer.root.position.copy(this.seat());
    engine.scene.add(this.renderer.root);
    this.off = engine.add((dt) => this.tick(dt));
  }

  /** Where the player's own Матия stands (the session keeps it to itself; read, never changed). */
  private self(): { x: number; z: number } {
    return (this.game as unknown as { player: { x: number; z: number } }).player;
  }

  /** The middle of the room, or beside the player's Матия if she stands there (on the screen's right). */
  private seat(): THREE.Vector3 {
    const self = this.self();
    if (!self || Math.hypot(self.x, self.z) > SEAT_CLEAR) return new THREE.Vector3(0, 0, 0);
    const m = this.game.engine.camera.matrixWorld.elements;
    const right = new THREE.Vector2(m[0]!, m[2]!).normalize();
    return new THREE.Vector3(self.x + right.x * BESIDE, 0, self.z + right.y * BESIDE);
  }

  private play(def: GuideClip): Promise<void> {
    return new Promise((done) => (this.clip = { def, t: 0, done }));
  }

  /** Out of a point, ta-da (the caller plays the pop). */
  appear(): Promise<void> {
    const shown = this.play(ENTRANCE);
    this.renderer.root.visible = true;
    return shown;
  }

  /** Turns toward a spot on the floor (null: the player's Матия again). */
  look(at: { x: number; z: number } | null): void {
    this.lookAt = at;
  }

  /** A wink: his drawn winking face for half a second, the head tipped with it. */
  async wink(faces: Partial<Record<Face, CharacterData>>): Promise<void> {
    const flipped = this.facing !== (this.character.artFacing === 'left' ? -1 : 1);
    const drawn = (flipped && faces.winkMirror) || faces.wink;
    if (drawn) this.renderer.setCharacter(drawn);
    await Promise.all([this.play(WINK), new Promise((r) => setTimeout(r, 500))]);
    if (drawn) this.renderer.setCharacter(this.character);
  }

  /**
   * «Пуф!» like a Матия: he gathers himself into a point in the room and is gone, and his cap stays
   * hanging in the air for `hangMs`, then it is gone too (shrinking in a blink).
   */
  async vanish(hangMs = 500): Promise<void> {
    // The renderer keeps its parts to itself; the hat's mesh is copied as it is drawn this moment
    // (same picture, same place) and left in the air while he goes.
    const hat = (this.renderer as unknown as { nodes: Record<'hat', { mesh: THREE.Mesh }> }).nodes.hat.mesh;
    let cap: THREE.Mesh | null = null;
    if (hat.visible) {
      hat.updateWorldMatrix(true, false);
      cap = new THREE.Mesh(hat.geometry, hat.material);
      hat.matrixWorld.decompose(cap.position, cap.quaternion, cap.scale);
      cap.renderOrder = hat.renderOrder;
      this.game.engine.scene.add(cap);
      this.capOff = true;
    }
    await this.play(VANISH);
    this.renderer.root.visible = false;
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
    cap.removeFromParent();
  }

  private tick(dt: number): void {
    const camera = this.game.engine.camera;
    // Turned toward the player's Матия, like anyone talking to her.
    const self = this.self();
    const me = this.project(this.renderer.root.position);
    const target = this.lookAt ?? self;
    const her = target ? this.project(new THREE.Vector3(target.x, 0, target.z)) : null;
    if (me && her && Math.abs(her.x - me.x) > 4) this.facing = her.x > me.x ? 1 : -1;
    this.renderer.update(dt, {
      speed: 0,
      walkSpeed: this.walkSpeed,
      motion: 'idle',
      grounded: true,
      facing: this.facing,
      cameraYaw: this.yawFrom.setFromQuaternion(camera.quaternion, 'YXZ').y,
      cameraPos: camera.position,
      lift: 0,
    });
    // After the game has ordered its figures: in front of them when nearer the camera, else behind.
    const nearer = !self || this.renderer.root.position.distanceToSquared(camera.position) < new THREE.Vector3(self.x, 0, self.z).distanceToSquared(camera.position);
    this.renderer.setDrawOrder(nearer ? 9.5 : 0.5, 0.4);
  }

  private project(world: THREE.Vector3): { x: number; y: number } | null {
    const engine = this.game.engine;
    const v = world.clone().project(engine.camera);
    if (v.z > 1) return null;
    const r = engine.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Is he under this ray (shown, any part of him)? */
  pick(raycaster: THREE.Raycaster): boolean {
    return this.renderer.root.visible && this.renderer.pickPart(raycaster) !== null;
  }

  /** Where he is on the page now. */
  frame(): GuideFrame {
    const head = this.project(this.renderer.handles().headTop);
    const feet = this.project(this.renderer.root.position);
    if (!head || !feet || !this.renderer.root.visible) return { head: null, box: null };
    const w = (feet.y - head.y) * 0.9;
    return { head, box: new DOMRect(feet.x - w / 2, head.y, w, feet.y - head.y) };
  }

  private disposed = false;

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.off();
    this.renderer.dispose();
    if (!this.shared) this.textures.dispose();
  }
}

import * as THREE from 'three';
import { MOVEMENT } from '../../../src/config/player';
import { RENDER } from '../../../src/config/render';
import type { AnimPin } from '../../../src/game/character/CharacterAnimator';
import { buildEmoteTable, type EmoteTable, type TuningTable } from '../../../src/game/character/emoteTable';
import type { EmoteClip, StyleClip } from '../../../src/game/character/keyed/clip';
import { SpriteCharacterRenderer } from '../../../src/game/character/SpriteCharacterRenderer';
import { buildStyleTable, type StyleTable } from '../../../src/game/character/styleTable';
import { Engine } from '../../../src/game/Engine';
import { TextureCache } from '../../../src/game/rendering/TextureCache';
import type { AssetStore } from '../../../src/storage/AssetStore';
import type { AnimationProfile, CharacterData, EmoteId } from '../../../src/types/character';
import type { MotionState } from '../../../src/types/player';
import { Spring } from '../../../src/ui/motion/spring';
import { cameraSpring } from '../../../src/ui/motion/tokens';

export type Demo = 'idle' | 'walk' | 'run' | 'drive';

export interface StageSettings {
  demo: Demo;
  /** Playback speed multiplier; 0 = paused. */
  speed: number;
  compare: boolean;
  /** The game's near-white background instead of the studio's dark one. */
  gameBackground: boolean;
  /** Replays a finished emote after a short pause. */
  repeat: boolean;
}

/** What the tables are built from: the edited document, or what is saved on disk. */
export interface TableSource {
  tuning: TuningTable;
  emotes: readonly EmoteClip[];
  styles: readonly StyleClip[];
}

/** One Матия on the stage: the edited version and, when comparing, the saved one next to it. */
interface Slot {
  data: CharacterData;
  edited: SpriteCharacterRenderer;
  before: SpriteCharacterRenderer;
  label: HTMLDivElement;
  beforeLabel: HTMLDivElement;
}

/** Seconds between turns while walking in place, so the turn is visible too. */
const TURN_EVERY = 3.2;
/** Pause before a finished emote plays again (repeat mode). */
const REPLAY_GAP = 0.7;
/** How far the test drive may wander from the centre, metres. */
const DRIVE_BOUNDS = { x: 5, zMin: -3, zMax: 2.5 };
const ONION_OPACITY = 0.22;

/**
 * The studio's live preview: the game's own Engine and SpriteCharacterRenderer, so what you see
 * here is what the game draws. Several Матии stand side by side; in compare mode each gets a twin
 * playing the saved (on-disk) version. While a timeline is scrubbed the clocks are pinned
 * (AnimPin), and onion skins show the neighbouring keys of the first Матия.
 */
export class StudioStage {
  private readonly engine: Engine;
  private readonly textures: TextureCache;
  private readonly grid: THREE.GridHelper;
  private slots: Slot[] = [];
  private ghosts: { r: SpriteCharacterRenderer; pin: AnimPin }[] = [];
  private settings: StageSettings = { demo: 'idle', speed: 1, compare: false, gameBackground: false, repeat: false };
  private profile: AnimationProfile | null = null;
  private baseProfile: AnimationProfile | null = null;
  private tables: { emotes: EmoteTable; styles: StyleTable } = { emotes: buildEmoteTable({}, []), styles: buildStyleTable([]) };
  private baseTables = this.tables;
  private pin: AnimPin | null = null;
  /** Editing: the Матия keeps looking right instead of turning around. */
  private lockFacing = false;
  private emote: EmoteId | null = null;
  private idleSince = 0;
  private facing: 1 | -1 = 1;
  private turnClock = 0;
  private readonly focusH = new Spring(1, cameraSpring);
  private readonly focusX = new Spring(0, cameraSpring);
  private readonly focusW = new Spring(1, cameraSpring);
  /** Test drive state of the first Матия. */
  private readonly drive = { x: 0, z: 0, vx: 0, vz: 0, lift: 0, vy: 0, facing: 1 as 1 | -1 };
  private readonly keys = new Set<string>();
  private readonly offKeys: () => void;
  private readonly raycaster = new THREE.Raycaster();

  constructor(
    canvas: HTMLCanvasElement,
    private readonly overlay: HTMLElement,
    assets: AssetStore,
  ) {
    this.engine = new Engine(canvas);
    this.textures = new TextureCache(assets, this.engine.maxAnisotropy);
    this.grid = new THREE.GridHelper(24, 24);
    this.grid.position.y = 0.001;
    this.engine.scene.add(this.grid);
    this.applyBackground();
    this.engine.add((dt) => this.tick(dt));
    this.engine.start();

    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    const down = (e: KeyboardEvent) => {
      if (this.settings.demo !== 'drive' || typing(e)) return;
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.code === 'Space' && this.drive.lift <= 0) this.drive.vy = MOVEMENT.jumpVelocity;
    };
    const up = (e: KeyboardEvent) => this.keys.delete(e.code);
    const blur = () => this.keys.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.offKeys = () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }

  // ─── Inputs from the UI ────────────────────────────────────────────────────────────────────

  setSettings(s: StageSettings): void {
    const was = this.settings;
    this.settings = s;
    if (s.gameBackground !== was.gameBackground) this.applyBackground();
    if (s.demo === 'drive' && was.demo !== 'drive') Object.assign(this.drive, { x: this.slotX(0), z: 0, vx: 0, vz: 0, lift: 0, vy: 0 });
  }

  setCharacters(list: CharacterData[]): void {
    // Keep renderers of Матии that stay (by id), so textures are not reloaded.
    const next: Slot[] = [];
    for (const data of list) {
      const old = this.slots.find((s) => s.data.id === data.id);
      if (old) {
        old.data = data;
        next.push(old);
        continue;
      }
      const edited = new SpriteCharacterRenderer(this.textures, data);
      const before = new SpriteCharacterRenderer(this.textures, data);
      this.engine.scene.add(edited.root, before.root);
      next.push({ data, edited, before, label: this.makeLabel(data.name), beforeLabel: this.makeLabel('сохранено') });
    }
    for (const s of this.slots) if (!next.includes(s)) this.disposeSlot(s);
    this.slots = next;
    this.setOnion(this.ghosts.map((g) => g.pin));
    this.applyProfiles();
    this.applyTables();
  }

  setProfiles(edited: AnimationProfile, saved: AnimationProfile): void {
    this.profile = edited;
    this.baseProfile = saved;
    this.applyProfiles();
  }

  setTables(edited: TableSource, saved: TableSource): void {
    this.tables = { emotes: buildEmoteTable(edited.tuning, edited.emotes), styles: buildStyleTable(edited.styles) };
    this.baseTables = { emotes: buildEmoteTable(saved.tuning, saved.emotes), styles: buildStyleTable(saved.styles) };
    this.applyTables();
  }

  /** Holds the clocks of every Матия (a scrubbed timeline), or lets them run (null). */
  setPin(pin: AnimPin | null): void {
    this.pin = pin;
    for (const s of this.slots) {
      s.edited.setPin(pin);
      s.before.setPin(pin);
    }
    if (pin) this.emote = null;
  }

  setLockFacing(lock: boolean): void {
    this.lockFacing = lock;
    if (lock) this.facing = 1;
  }

  /** See-through copies of the first Матия, one per pinned moment. */
  setOnion(pins: AnimPin[]): void {
    const main = this.slots[0];
    while (this.ghosts.length > (main ? pins.length : 0)) this.ghosts.pop()!.r.dispose();
    if (!main) return;
    pins.forEach((pin, i) => {
      let g = this.ghosts[i];
      if (!g) {
        const r = new SpriteCharacterRenderer(this.textures, main.data);
        r.setOpacity(ONION_OPACITY);
        r.setDrawOrder(-1, 1);
        this.engine.scene.add(r.root);
        g = { r, pin };
        this.ghosts.push(g);
      }
      g.pin = pin;
      g.r.setPin(pin);
    });
    this.applyProfiles();
    this.applyTables();
  }

  playEmote(id: EmoteId): void {
    this.emote = id;
    this.idleSince = 0;
    for (const s of this.slots) {
      s.edited.playEmote(id);
      s.before.playEmote(id);
    }
  }

  stopEmote(): void {
    this.emote = null;
    for (const s of this.slots) {
      s.edited.stopEmote();
      s.before.stopEmote();
    }
  }

  // ─── Read back by the handles and the timeline ─────────────────────────────────────────────

  /** The first Матия: the one the handles move. */
  get main(): SpriteCharacterRenderer | null {
    return this.slots[0]?.edited ?? null;
  }

  /** Screen position (overlay pixels) of a world point. */
  project(v: THREE.Vector3): { x: number; y: number } {
    const p = v.clone().project(this.engine.camera);
    return { x: ((p.x + 1) / 2) * this.overlay.clientWidth, y: ((1 - p.y) / 2) * this.overlay.clientHeight };
  }

  /** The world point under overlay pixel (x, y) on the plane z = `z` (the billboards face the camera). */
  unproject(x: number, y: number, z: number): THREE.Vector3 | null {
    const ndc = new THREE.Vector2((x / this.overlay.clientWidth) * 2 - 1, 1 - (y / this.overlay.clientHeight) * 2);
    this.raycaster.setFromCamera(ndc, this.engine.camera);
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), hit);
  }

  dispose(): void {
    this.offKeys();
    for (const s of this.slots) this.disposeSlot(s);
    for (const g of this.ghosts) g.r.dispose();
    this.textures.dispose();
    this.engine.dispose();
  }

  // ─── Internals ─────────────────────────────────────────────────────────────────────────────

  private makeLabel(text: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'stage-label';
    el.textContent = text;
    this.overlay.appendChild(el);
    return el;
  }

  private disposeSlot(s: Slot): void {
    s.edited.dispose();
    s.before.dispose();
    s.label.remove();
    s.beforeLabel.remove();
  }

  private applyBackground(): void {
    const dark = !this.settings.gameBackground;
    const bg = dark ? 0x25272c : RENDER.background;
    this.engine.renderer.setClearColor(bg);
    this.engine.scene.background = new THREE.Color(bg);
    const mats = (Array.isArray(this.grid.material) ? this.grid.material : [this.grid.material]) as THREE.LineBasicMaterial[];
    for (const m of mats) {
      m.color.set(dark ? 0x3a3d45 : 0xdedcd7);
      m.vertexColors = false;
      m.needsUpdate = true;
    }
  }

  private applyProfiles(): void {
    if (!this.profile || !this.baseProfile) return;
    // A custom profile with the temperament's own id wins over the built-in one (resolveProfile).
    const wear = (data: CharacterData, p: AnimationProfile): CharacterData => ({ ...data, profileId: p.id, customProfile: p });
    for (const s of this.slots) {
      s.edited.setCharacter(wear(s.data, this.profile));
      s.before.setCharacter(wear(s.data, this.baseProfile));
    }
    const main = this.slots[0];
    if (main) for (const g of this.ghosts) g.r.setCharacter(wear(main.data, this.profile));
  }

  private applyTables(): void {
    for (const s of this.slots) {
      s.edited.setEmoteTable(this.tables.emotes);
      s.edited.setStyleTable(this.tables.styles);
      s.before.setEmoteTable(this.baseTables.emotes);
      s.before.setStyleTable(this.baseTables.styles);
    }
    for (const g of this.ghosts) {
      g.r.setEmoteTable(this.tables.emotes);
      g.r.setStyleTable(this.tables.styles);
    }
  }

  private spacing(): number {
    const h = Math.max(0.6, ...this.slots.map((s) => s.edited.height));
    return h * 0.75 + 0.5;
  }

  /** Where slot `i` stands (the edited Матия; its saved twin stands to the right). */
  private slotX(i: number): number {
    const per = this.settings.compare ? 2 : 1;
    const n = this.slots.length * per;
    return (i * per - (n - 1) / 2) * this.spacing();
  }

  private tick(realDt: number): void {
    // A pinned (scrubbed) pose still lets the springs settle, even while paused.
    const dt = this.pin ? realDt : realDt * this.settings.speed;
    const { demo, compare } = this.settings;
    const profile = this.profile;
    if (!profile || !this.baseProfile) return;
    const walk = MOVEMENT.walkSpeed * profile.walkSpeed;
    const baseWalk = MOVEMENT.walkSpeed * this.baseProfile.walkSpeed;

    // Walking in place turns around now and then, so the turn is part of the demo.
    this.turnClock += dt;
    if (!this.lockFacing && (demo === 'walk' || demo === 'run') && this.turnClock > TURN_EVERY) {
      this.turnClock = 0;
      this.facing = this.facing === 1 ? -1 : 1;
    }
    if (demo === 'drive') this.stepDrive(dt, walk);

    const inPlaceSpeed = demo === 'walk' ? 1 : demo === 'run' ? MOVEMENT.runMultiplier : 0;
    const inPlaceMotion: MotionState = demo === 'walk' || demo === 'run' ? demo : 'idle';
    const spacing = this.spacing();
    this.slots.forEach((s, i) => {
      const x = this.slotX(i);
      const driven = demo === 'drive' && i === 0;
      const d = this.drive;
      const speed = driven ? Math.hypot(d.vx, d.vz) : inPlaceSpeed * walk;
      const baseSpeed = driven ? speed * (baseWalk / walk) : inPlaceSpeed * baseWalk;
      const run = driven ? this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') : false;
      const motion: MotionState = driven ? (speed > 0.05 ? (run ? 'run' : 'walk') : 'idle') : inPlaceMotion;
      const facing = driven ? d.facing : this.facing;
      const grounded = !driven || d.lift <= 0;
      const lift = driven ? d.lift : 0;
      s.edited.root.position.set(driven ? d.x : x, 0, driven ? d.z : 0);
      s.edited.update(dt, { speed, walkSpeed: walk, motion, grounded, facing, cameraYaw: 0, lift });
      if (i === 0) {
        for (const g of this.ghosts) {
          g.r.root.position.copy(s.edited.root.position);
          g.r.root.position.z -= 0.05;
          g.r.update(dt, { speed, walkSpeed: walk, motion, grounded, facing, cameraYaw: 0, lift });
        }
      }
      s.before.root.visible = compare;
      s.beforeLabel.style.display = compare ? '' : 'none';
      if (compare) {
        s.before.root.position.set((driven ? d.x : x) + spacing, 0, driven ? d.z : 0);
        s.before.update(dt, { speed: baseSpeed, walkSpeed: baseWalk, motion, grounded, facing, cameraYaw: 0, lift });
      }
    });

    this.maybeReplay(realDt);
    this.frameCamera(realDt);
    this.placeLabels();
  }

  private stepDrive(dt: number, walk: number): void {
    const d = this.drive;
    const k = this.keys;
    const ax = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const az = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    const len = Math.hypot(ax, az) || 1;
    const run = k.has('ShiftLeft') || k.has('ShiftRight');
    const top = walk * (run ? MOVEMENT.runMultiplier : 1);
    const tx = (ax / len) * top;
    const tz = (az / len) * top;
    // Same exponential smoothing as the game's player (acceleration / deceleration rates).
    const rate = ax || az ? MOVEMENT.acceleration : MOVEMENT.deceleration;
    const a = 1 - Math.exp(-rate * dt);
    d.vx += (tx - d.vx) * a;
    d.vz += (tz - d.vz) * a;
    d.x = Math.max(-DRIVE_BOUNDS.x, Math.min(DRIVE_BOUNDS.x, d.x + d.vx * dt));
    d.z = Math.max(DRIVE_BOUNDS.zMin, Math.min(DRIVE_BOUNDS.zMax, d.z + d.vz * dt));
    if (Math.abs(d.vx) > 0.1) d.facing = d.vx > 0 ? 1 : -1;
    if (d.lift > 0 || d.vy > 0) {
      d.vy -= MOVEMENT.gravity * dt;
      d.lift = Math.max(0, d.lift + d.vy * dt);
      if (d.lift === 0) d.vy = 0;
    }
  }

  private maybeReplay(realDt: number): void {
    if (!this.settings.repeat || !this.emote || !this.settings.speed || this.pin) return;
    const first = this.slots[0];
    if (!first || first.edited.emote) {
      this.idleSince = 0;
      return;
    }
    this.idleSince += realDt;
    if (this.idleSince > REPLAY_GAP) this.playEmote(this.emote);
  }

  private frameCamera(dt: number): void {
    const cam = this.engine.camera;
    const per = this.settings.compare ? 2 : 1;
    const h = Math.max(0.6, ...this.slots.map((s) => s.edited.height));
    const driving = this.settings.demo === 'drive';
    const width = driving ? DRIVE_BOUNDS.x * 2 * 0.55 : this.slots.length * per * this.spacing();
    this.focusH.target = h;
    this.focusW.target = width;
    this.focusX.target = driving ? this.drive.x * 0.8 : 0;
    const fh = this.focusH.update(dt);
    const fw = this.focusW.update(dt);
    const fx = this.focusX.update(dt);
    // Far enough to fit both the tallest Матия and the whole row.
    const vHalf = THREE.MathUtils.degToRad(cam.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * cam.aspect);
    const dist = Math.max(fh * 2.2 + 1, (fw / 2 + 0.4) / Math.tan(hHalf));
    cam.position.set(fx, fh * 0.62 + (driving ? 0.8 : 0), dist + (driving ? 1 : 0));
    cam.lookAt(fx, fh * 0.5, driving ? -0.5 : 0);
    cam.updateMatrixWorld();
  }

  private placeLabels(): void {
    const put = (el: HTMLDivElement, r: SpriteCharacterRenderer) => {
      const v = r.root.position.clone();
      v.y -= 0.12;
      const p = this.project(v);
      el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, 0)`;
    };
    for (const s of this.slots) {
      put(s.label, s.edited);
      if (this.settings.compare) put(s.beforeLabel, s.before);
    }
  }
}

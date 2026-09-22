import * as THREE from 'three';
import { NET } from '../config/net';
import { MOVEMENT } from '../config/player';
import { CAMERA } from '../config/render';
import { resolveProfile } from '../model/profiles';
import { wallFrame, wallLocalX } from '../model/walls';
import type { NetworkSession } from '../network/RoomManager';
import type { AssetStore } from '../storage/AssetStore';
import type { CharacterData, EmoteId } from '../types/character';
import type { SurfaceId, WallId } from '../types/subspace';
import { WALL_IDS } from '../types/subspace';
import { IsoCameraController } from './camera/IsoCameraController';
import { OcclusionFader } from './camera/OcclusionFader';
import { SpriteCharacterRenderer } from './character/SpriteCharacterRenderer';
import { Engine } from './Engine';
import { FxPlayer } from './fx/FxPlayer';
import { GameStores } from './GameStores';
import { Keyboard } from './input/Keyboard';
import { PointerInput } from './input/PointerInput';
import { ObjectLayer } from './objects/ObjectLayer';
import { LocalPlayer } from './player/LocalPlayer';
import { RemotePlayers } from './player/RemotePlayers';
import { TriggerDetector } from './player/TriggerDetector';
import { TextureCache } from './rendering/TextureCache';
import { RoomView } from './room/RoomView';

export type Placement = { kind: 'floor'; x: number; z: number } | { kind: 'wall'; wallId: WallId; x: number; y: number };

const FX_EXPIRE_MS = 250;
const LABEL_LIFT = 0.25;
/** Radius around the spawn point where Матии appear, metres. */
const SPAWN_SPREAD = 1.2;
/** Where a new spatial object appears relative to the Матия: to the side and a bit further away. */
const NEW_OBJECT_SIDE = 1.5;
const NEW_OBJECT_AHEAD = 0.9;

/**
 * One running subspace: 3D world + local Матия + remote Матии + network session.
 * Owns the render loop wiring; the React HUD talks to it through `stores` and a few methods.
 */
export class GameSession {
  readonly stores = new GameStores();
  readonly engine: Engine;
  private readonly textures: TextureCache;
  private readonly roomView: RoomView;
  private readonly objects: ObjectLayer;
  private readonly cameraCtl: IsoCameraController;
  private readonly fader: OcclusionFader;
  private readonly keys = new Keyboard();
  private readonly pointer: PointerInput;
  private readonly player: LocalPlayer;
  private readonly avatar: SpriteCharacterRenderer;
  private readonly remotes: RemotePlayers;
  private readonly detector = new TriggerDetector();
  private readonly fx: FxPlayer;
  private readonly raycaster = new THREE.Raycaster();
  private readonly tmp = new THREE.Vector3();
  private readonly unsubs: (() => void)[] = [];
  private lastSent = '';
  private sendAccumulator = 0;
  private expireAccumulator = 0;
  private placeHandler: ((p: Placement) => void) | null = null;
  private character: CharacterData;

  constructor(
    canvas: HTMLCanvasElement,
    readonly session: NetworkSession,
    character: CharacterData,
    assets: AssetStore,
  ) {
    this.character = character;
    this.engine = new Engine(canvas);
    this.textures = new TextureCache(assets, this.engine.maxAnisotropy);
    const state = session.client.state;
    this.roomView = new RoomView(state.subspace.room);
    this.objects = new ObjectLayer(this.textures, state);
    this.engine.scene.add(this.roomView.group, this.objects.group);

    this.cameraCtl = new IsoCameraController(this.engine.camera);
    this.fader = new OcclusionFader(this.roomView, this.engine.camera);
    // Arrive near the spawn point, not exactly on it — two Матии never land inside each other.
    const angle = Math.random() * Math.PI * 2;
    const spread = SPAWN_SPREAD * (0.4 + 0.6 * Math.random());
    const spawn = { x: state.subspace.spawn.x + Math.cos(angle) * spread, z: state.subspace.spawn.y + Math.sin(angle) * spread };
    this.player = new LocalPlayer(spawn.x, spawn.z);
    this.cameraCtl.jumpTo(spawn.x, 0, spawn.z);
    this.avatar = new SpriteCharacterRenderer(this.textures, character);
    this.engine.scene.add(this.avatar.root);
    this.remotes = new RemotePlayers(this.engine.scene, this.textures);

    this.fx = new FxPlayer(
      this.stores,
      assets,
      () => session.client.selfId,
      (x, z) => this.teleport(x, z),
      (id) => this.objects.playOnce(id),
    );

    this.pointer = new PointerInput(canvas, {
      onDragStart: () => this.cameraCtl.beginDrag(),
      onDrag: (dx, dy, dt) => this.cameraCtl.drag(dx, dy, dt),
      onDragEnd: () => this.cameraCtl.endDrag(),
      onClick: (x, y) => this.click(x, y),
      onWheel: (steps) => this.cameraCtl.zoom(steps),
      onHover: () => this.bump(),
    });

    this.wireNetwork();
    this.engine.add((dt) => this.tick(dt));
    this.engine.start();
  }

  // ── network → world ─────────────────────────────────────────
  private wireNetwork(): void {
    const client = this.session.client;
    const state = client.state;
    this.unsubs.push(
      client.events.on('ready', ({ players }) => {
        for (const p of players) this.remotes.upsert(p.info, p.character, p.state);
        this.refreshPlayers();
      }),
      client.events.on('playerJoin', ({ player, character }) => {
        this.remotes.upsert(player, character, null);
        this.refreshPlayers();
      }),
      client.events.on('playerLeave', ({ playerId }) => {
        this.remotes.remove(playerId);
        this.refreshPlayers();
      }),
      client.events.on('playerMove', ({ playerId, state: s }) => this.remotes.move(playerId, s)),
      client.events.on('character', ({ playerId, character }) => {
        this.remotes.setCharacter(playerId, character);
        this.refreshPlayers();
      }),
      client.events.on('fx', (fx) => this.fx.play(fx)),
      state.events.on('reset', () => this.roomView.resize(state.subspace.room)),
      state.events.on('op', ({ op }) => {
        if (op.op === 'roomUpdate') this.roomView.resize(op.room);
      }),
    );
    // The first snapshot arrived before this session existed.
    for (const p of client.initialPlayers) this.remotes.upsert(p.info, p.character, p.state);
    this.refreshPlayers();
  }

  private refreshPlayers(): void {
    const selfId = this.session.client.selfId;
    const list = [
      { id: selfId, name: this.character.name, isOwner: this.session.role === 'owner', isSelf: true },
      ...[...this.remotes.avatars.values()].map((a) => ({ id: a.info.id, name: a.info.name, isOwner: a.info.isOwner, isSelf: false })),
    ];
    this.stores.players.set(list);
  }

  // ── input ───────────────────────────────────────────────────
  private bump(): void {
    this.stores.activity.set(this.stores.activity.get() + 1);
  }

  private setRay(ndcX: number, ndcY: number): void {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.engine.camera);
  }

  private click(ndcX: number, ndcY: number): void {
    this.bump();
    this.setRay(ndcX, ndcY);
    const editor = this.stores.editor.get();
    if (editor.active && this.placeHandler) {
      const placement = this.placementFromRay();
      if (placement) this.placeHandler(placement);
      return;
    }
    const id = this.objects.pick(this.raycaster);
    if (editor.active) {
      this.select(id);
      return;
    }
    if (id) this.session.client.interact(id, 'click');
  }

  private placementFromRay(): Placement | null {
    const surfaces = [...this.roomView.surfaces.values()].map((s) => s.mesh);
    for (const hit of this.raycaster.intersectObjects(surfaces, false)) {
      const id = hit.object.userData.surfaceId as SurfaceId;
      const room = this.roomView.dimensions;
      // Skip surfaces the camera has faded out — the user is looking through them.
      if (this.roomView.surfaces.get(id)!.opacity.target < 0.5) continue;
      if (id === 'floor') return { kind: 'floor', x: hit.point.x, z: hit.point.z };
      if ((WALL_IDS as readonly string[]).includes(id)) {
        const wallId = id as WallId;
        return { kind: 'wall', wallId, x: wallLocalX(wallFrame(wallId, room), hit.point), y: hit.point.y };
      }
    }
    return null;
  }

  private handleKeys(): void {
    for (const code of this.keys.takePresses()) {
      this.bump();
      if (this.keys.matches(code, 'jump')) this.player.jump();
      else if (this.keys.matches(code, 'interact') && !this.stores.editor.get().active) {
        const target = this.detector.nearestInteractable(this.session.client.state.subspace, this.player.x, this.player.z);
        if (target) this.session.client.interact(target.id, 'interact');
      } else if (this.keys.matches(code, 'emote')) {
        const profile = resolveProfile(this.character);
        const emote = profile.emotes[Number(code.slice(-1)) - 1];
        if (emote) this.emote(emote);
      } else if (this.keys.matches(code, 'zoomIn')) this.cameraCtl.zoom(-1);
      else if (this.keys.matches(code, 'zoomOut')) this.cameraCtl.zoom(1);
    }
  }

  /** Moves the local Матия (interaction "move Матия", or tooling). */
  teleport(x: number, z: number): void {
    const room = this.session.client.state.subspace.room;
    const r = MOVEMENT.radius;
    this.player.teleport(Math.max(-room.width / 2 + r, Math.min(room.width / 2 - r, x)), Math.max(-room.depth / 2 + r, Math.min(room.depth / 2 - r, z)));
  }

  emote(id: EmoteId): void {
    this.avatar.playEmote(id);
  }

  // ── frame ───────────────────────────────────────────────────
  private tick(dt: number): void {
    this.handleKeys();
    const state = this.session.client.state;
    const room = state.subspace.room;
    const profile = resolveProfile(this.character);
    const cam = this.cameraCtl;
    if (this.keys.isDown('rotateLeft')) cam.rotateBy(CAMERA.keyYawSpeed * dt);
    if (this.keys.isDown('rotateRight')) cam.rotateBy(-CAMERA.keyYawSpeed * dt);

    this.player.enabled = !this.stores.editor.get().active;
    this.player.update(dt, this.keys, cam.viewYaw, profile, room, this.objects.colliders());
    this.player.emote = this.avatar.emote;
    if (this.player.speed > 0.05) this.bump();

    cam.setFollowTarget(this.player.x, 0, this.player.z);
    cam.update(dt);

    this.avatar.root.position.set(this.player.x, 0, this.player.z);
    this.avatar.update(dt, {
      speed: this.player.speed,
      walkSpeed: MOVEMENT.walkSpeed * profile.walkSpeed,
      motion: this.player.motion,
      grounded: this.player.grounded,
      facing: this.player.facing,
      cameraYaw: cam.viewYaw,
      lift: this.player.y,
    });
    this.remotes.update(dt, cam.viewYaw);
    this.objects.update(dt, this.engine.camera);

    const targets = [this.tmp.set(this.player.x, 0, this.player.z)];
    if (cam.mode === 'editor') targets.push(cam.focus.clone().setY(0));
    this.fader.update(targets, this.avatar.height / 1.7);
    this.roomView.update(dt);

    if (!this.stores.editor.get().active) {
      for (const t of this.detector.update(state.subspace, this.player.x, this.player.z, this.player.touched)) {
        this.session.client.interact(t.objectId, t.trigger);
      }
      const near = this.detector.nearestInteractable(state.subspace, this.player.x, this.player.z);
      const hint = near ? near.name : null;
      if (hint !== this.stores.interactHint.get()) this.stores.interactHint.set(hint);
    } else if (this.stores.interactHint.get() !== null) this.stores.interactHint.set(null);

    this.sendMovement(dt);
    this.updateAnchors();
    this.expireAccumulator += dt * 1000;
    if (this.expireAccumulator > FX_EXPIRE_MS) {
      this.expireAccumulator = 0;
      this.fx.expire(performance.now());
    }
  }

  /** Throttled: at most NET.moveSendHz, and only when something changed. */
  private sendMovement(dt: number): void {
    this.sendAccumulator += dt;
    if (this.sendAccumulator < 1 / NET.moveSendHz) return;
    this.sendAccumulator = 0;
    const snap = this.player.snapshot();
    const key = JSON.stringify(snap);
    if (key === this.lastSent) return;
    this.lastSent = key;
    this.session.client.sendMove(snap);
  }

  private project(p: THREE.Vector3, key: string): void {
    const v = p.clone().project(this.engine.camera);
    const canvas = this.engine.canvas;
    const visible = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2;
    this.stores.anchors.set(key, ((v.x + 1) / 2) * canvas.clientWidth, ((1 - v.y) / 2) * canvas.clientHeight, visible);
  }

  private updateAnchors(): void {
    const selfId = this.session.client.selfId;
    this.project(new THREE.Vector3(this.player.x, this.player.y + this.avatar.height + LABEL_LIFT, this.player.z), `player:${selfId}`);
    for (const a of this.remotes.avatars.values()) {
      const r = a.renderer.root.position;
      this.project(new THREE.Vector3(r.x, r.y + a.renderer.height + LABEL_LIFT, r.z), `player:${a.info.id}`);
    }
    for (const b of this.stores.bubbles.get()) {
      const id = b.anchor.slice('object:'.length);
      if (this.objects.topOf(id, this.tmp)) this.project(this.tmp.clone().setY(this.tmp.y + 0.1), b.anchor);
    }
  }

  // ── editor API (owner only) ─────────────────────────────────
  enterEditor(): void {
    const focus = { x: this.player.x * 0.5, z: this.player.z * 0.5 };
    this.cameraCtl.enterEditor(focus);
    this.objects.setEditorMode(true);
    this.stores.editor.update((e) => ({ ...e, active: true }));
  }

  exitEditor(): void {
    this.cameraCtl.exitEditor();
    this.objects.setEditorMode(false);
    this.objects.setSelected(null);
    this.placeHandler = null;
    this.stores.editor.set({ active: false, selectedId: null, placing: false });
  }

  select(id: string | null): void {
    this.objects.setSelected(id);
    this.stores.editor.update((e) => ({ ...e, selectedId: id }));
    const obj = id ? this.session.client.state.getObject(id) : undefined;
    if (obj) {
      if (obj.kind === 'spatial') this.cameraCtl.lookAt(obj.position.x, 1, obj.position.z);
      else {
        const f = wallFrame(obj.wallId, this.session.client.state.subspace.room);
        this.cameraCtl.lookAt(f.origin.x * 0.6 + f.right.x * obj.local.x, obj.local.y * 0.6, f.origin.z * 0.6 + f.right.z * obj.local.x);
      }
    }
  }

  /** The next click on a wall or the floor is reported to `handler` (null cancels). */
  setPlacing(handler: ((p: Placement) => void) | null): void {
    this.placeHandler = handler;
    this.stores.editor.update((e) => ({ ...e, placing: handler !== null }));
  }

  /** A sensible spot for a new object: in front of the Матия, or on the wall facing the camera. */
  suggestPlacement(kind: 'wall' | 'spatial'): Placement {
    const room = this.session.client.state.subspace.room;
    if (kind === 'spatial') {
      // Beside the Матия (screen-right), slightly further from the camera, so neither hides the other.
      const yaw = this.cameraCtl.viewYaw;
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const x = Math.max(-room.width / 2 + 1, Math.min(room.width / 2 - 1, this.player.x + rx * NEW_OBJECT_SIDE + fx * NEW_OBJECT_AHEAD));
      const z = Math.max(-room.depth / 2 + 1, Math.min(room.depth / 2 - 1, this.player.z + rz * NEW_OBJECT_SIDE + fz * NEW_OBJECT_AHEAD));
      return { kind: 'floor', x, z };
    }
    // The wall most directly facing the camera is the one the user can see best.
    const yaw = this.cameraCtl.viewYaw;
    const view = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
    let best: WallId = 'north';
    let bestDot = -Infinity;
    for (const w of WALL_IDS) {
      const f = wallFrame(w, room);
      const dot = -(f.normal.x * view.x + f.normal.z * view.z);
      if (dot > bestDot) {
        bestDot = dot;
        best = w;
      }
    }
    return { kind: 'wall', wallId: best, x: 0, y: Math.min(room.height - 1, 1.9) };
  }

  setCharacter(character: CharacterData): void {
    this.character = character;
    this.avatar.setCharacter(character);
    this.session.client.updateCharacter(character);
    this.refreshPlayers();
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.keys.dispose();
    this.pointer.dispose();
    this.fx.dispose();
    this.objects.dispose();
    this.remotes.dispose();
    this.avatar.dispose();
    this.roomView.dispose();
    this.textures.dispose();
    this.engine.dispose();
  }
}

import * as THREE from 'three';
import { SharedSubspaceState } from '../../../src/core/SharedSubspaceState';
import { readSubspace } from '../../../src/fileformat/readSubspace';
import type { AirCue } from './film';
import { AmbienceView } from '../../../src/game/ambience/AmbienceView';
import { PARTICLE_CAP } from '../../../src/game/ambience/ParticleField';
import { OcclusionFader } from '../../../src/game/camera/OcclusionFader';
import { SpriteCharacterRenderer } from '../../../src/game/character/SpriteCharacterRenderer';
import type { Engine } from '../../../src/game/Engine';
import { LookResources } from '../../../src/game/objects/lookResources';
import { ObjectLayer } from '../../../src/game/objects/ObjectLayer';
import { ObjectView } from '../../../src/game/objects/ObjectView';
import { SpatialObjectView } from '../../../src/game/objects/SpatialObjectView';
import { TextureCache } from '../../../src/game/rendering/TextureCache';
import { RoomView } from '../../../src/game/room/RoomView';
import { SkyView } from '../../../src/game/room/SkyView';
import { windowShapes } from '../../../src/game/room/windowHoles';
import * as pathModel from '../../../src/model/path';
import { resolveProfile } from '../../../src/model/profiles';
import { AssetStore } from '../../../src/storage/AssetStore';
import { memoryKv } from '../../../src/storage/db';
import { createEmptySubspace } from '../../../src/model/subspace';
import type { CharacterData, EmoteId } from '../../../src/types/character';
import type { SubspaceData, SubspaceObject } from '../../../src/types/subspace';
import type { MotionState } from '../../../src/types/player';

/**
 * NPCs walk on the room's clock and look at the players near them: hooks that exist only where the
 * game has NPCs (src/game/objects/NpcObjectView.ts, walkClock in model/path). Found at build time,
 * so the renderer runs on a game version with or without them.
 */
const npcModules = import.meta.glob<{ NpcObjectView?: { players: () => readonly { id: string; x: number; z: number }[] } }>('../../../src/game/objects/NpcObjectView.ts', { eager: true });
const NpcObjectView = Object.values(npcModules)[0]?.NpcObjectView ?? null;
const walkClock = (pathModel as { walkClock?: { now: () => number } }).walkClock ?? null;

/** One Матия in a shot: where it stands, how it moves this frame. */
export interface Actor {
  renderer: SpriteCharacterRenderer;
  character: CharacterData;
  x: number;
  z: number;
  y: number;
  speed: number;
  motion: MotionState;
  facing: 1 | -1;
}

/**
 * A room built from a .subspace file with the game's own views (room, sky, objects, ambience,
 * Матии), without network, input or HUD. `step(dt)` does what GameSession.tick does for the
 * picture only; the camera is set from outside.
 */
export class RoomScene {
  readonly group = new THREE.Group();
  readonly actors: Actor[] = [];
  readonly state: SharedSubspaceState;
  readonly character: CharacterData | null;
  private readonly textures: TextureCache;
  private readonly roomView: RoomView;
  private readonly sky: SkyView;
  private readonly objects: ObjectLayer;
  private readonly ambience: AmbienceView;
  private readonly fader: OcclusionFader;
  /** Walls fade out between the camera and these points, as around the player in the game. */
  focus: THREE.Vector3[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly bufferSize = new THREE.Vector2();

  /** No room at all: Матии on the template's paper (#f4f3f0), for the editor-like scenes. */
  static stage(engine: Engine): RoomScene {
    const scene = new RoomScene(engine, new AssetStore(memoryKv()), new SharedSubspaceState(createEmptySubspace('stage')), null);
    scene.paper = new THREE.Color('#f4f3f0');
    scene.roomView.group.visible = false;
    scene.objects.group.visible = false;
    return scene;
  }

  /** Set on a paper stage: the background every frame instead of the sky. */
  paper: THREE.Color | null = null;

  static async load(engine: Engine, url: string): Promise<RoomScene> {
    const assets = new AssetStore(memoryKv());
    const blob = await (await fetch(url)).blob();
    const read = await readSubspace(blob, assets);
    if (!read.subspace) throw new Error(`${url}: no subspace inside`);
    return new RoomScene(engine, assets, new SharedSubspaceState(read.subspace), read.character);
  }

  /** A room fetched from the site as JSON (promo.mjs fetch: .local/rooms/<key>.json), its pictures from .local/assets. */
  static async loadJson(engine: Engine, url: string): Promise<RoomScene> {
    const assets = new AssetStore(memoryKv());
    const data = (await (await fetch(url)).json()) as SubspaceData;
    await preload(assets, [...JSON.stringify(data).matchAll(/[0-9a-f]{64}/g)].map((m) => m[0]));
    return new RoomScene(engine, assets, new SharedSubspaceState(data), null);
  }

  private constructor(
    private readonly engine: Engine,
    readonly assets: AssetStore,
    state: SharedSubspaceState,
    character: CharacterData | null,
  ) {
    this.state = state;
    this.character = character;
    const s = state.subspace;
    this.textures = new TextureCache(assets, engine.maxAnisotropy);
    ObjectView.looks = new LookResources(assets);
    ObjectView.clock = () => Date.now();
    if (walkClock) walkClock.now = ObjectView.clock;
    if (NpcObjectView) NpcObjectView.players = () => this.actors.map((a, i) => ({ id: `actor${i}`, x: a.x, z: a.z }));
    this.roomView = new RoomView(s.room, s.surfaces, assets, engine.maxAnisotropy);
    this.roomView.setWindows(windowShapes(s.objects));
    this.sky = new SkyView(engine.scene, engine.renderer, assets, engine.renderer.capabilities.maxTextureSize);
    this.sky.set(s.surfaces.sky);
    this.objects = new ObjectLayer(this.textures, state);
    this.ambience = new AmbienceView(s.ambience, this.sky.color, PARTICLE_CAP.desktop, () => false, assets);
    this.fader = new OcclusionFader(this.roomView, engine.camera);
    this.group.add(this.roomView.group, this.objects.group, this.ambience.group);
    engine.scene.add(this.group);
  }

  get room() {
    return this.state.subspace.room;
  }

  addActor(character: CharacterData, x: number, z: number): Actor {
    const renderer = new SpriteCharacterRenderer(this.textures, character);
    this.group.add(renderer.root);
    const actor: Actor = { renderer, character, x, z, y: 0, speed: 0, motion: 'idle', facing: 1 };
    this.actors.push(actor);
    return actor;
  }

  /** A player's active Матия from .local/players/<nick>.json, its pictures put into this room's store. */
  async matia(nick: string): Promise<CharacterData> {
    const res = await fetch(`/local/players/${nick}.json`);
    if (!res.ok) throw new Error(`no Матия of @${nick}: run promo.mjs fetch`);
    const data = (await res.json()) as { matia: CharacterData };
    await preload(this.assets, [...JSON.stringify(data.matia).matchAll(/[0-9a-f]{64}/g)].map((m) => m[0]));
    return data.matia;
  }

  private readonly held = new Map<string, SubspaceObject>();

  /** Takes objects out of the room, to be built back in with the game's own appear animation. */
  hold(ids: readonly string[]): void {
    for (const id of ids) {
      const o = this.state.getObject(id);
      if (!o) continue;
      this.held.set(id, structuredClone(o));
      this.state.commit({ op: 'objectDelete', id });
    }
  }

  release(ids: readonly string[]): void {
    for (const id of ids) {
      const o = this.held.get(id);
      if (!o) continue;
      this.held.delete(id);
      this.state.commit({ op: 'objectCreate', object: o });
    }
  }

  /** The room's air played with the game's own effects (film.ts AirCue), as a rule plays them for one player. */
  air(cue: AirCue): void {
    const objects = this.state.subspace.objects;
    switch (cue.kind) {
      case 'clear':
        this.ambience.setPersonal(
          {
            fog: { mode: 'off', color: null, near: 0, density: 0 },
            light: { brightness: 1, tint: '#ffffff', vignette: 0, sky: false },
            particles: { kind: 'none', density: 0, color: null, speed: 1, wind: 0, texture: null, size: 1 },
          },
          0,
        );
        for (const o of objects) if (o.glow?.on) this.ambience.play({ kind: 'glow', playerId: '', objectId: o.id, mode: 'off', color: null }, objects);
        break;
      case 'room':
        this.ambience.clearPersonal(cue.fade);
        break;
      case 'ambience':
        this.ambience.play({ kind: 'ambience', playerId: '', fog: cue.fog ?? null, light: cue.light ?? null, particles: cue.particles ?? null, fade: cue.fade }, objects);
        break;
      case 'lamps':
        for (const o of objects) if (o.glow?.on) this.ambience.play({ kind: 'glow', playerId: '', objectId: o.id, mode: cue.mode, color: null }, objects);
        break;
      case 'flash':
        this.ambience.play({ kind: 'flash', playerId: null, color: cue.color, seconds: cue.seconds, strength: cue.strength }, objects);
        break;
      case 'lightning':
        this.ambience.play({ kind: 'lightning', playerId: null, strikes: cue.strikes }, objects);
        break;
      case 'shake':
        this.ambience.play({ kind: 'shake', playerId: null, strength: cue.strength, seconds: cue.seconds }, objects);
        break;
      case 'sprite': {
        const o = this.state.getObject(cue.objectId);
        if (o) this.state.commit({ op: 'objectUpdate', object: { ...o, sprite: { ...o.sprite, assetId: cue.assetId } } });
        break;
      }
    }
  }

  emote(actor: Actor, id: EmoteId): void {
    actor.renderer.playEmote(id);
  }

  /** Waits until every picture the room asked for has been decoded. */
  async settle(frames = 20, dt = 1 / 30): Promise<void> {
    for (let i = 0; i < frames; i++) {
      await new Promise((r) => setTimeout(r, 30));
      this.step(dt);
    }
  }

  step(dt: number): void {
    const camera = this.engine.camera;
    const yaw = Math.atan2(camera.position.x - (this.focus[0]?.x ?? 0), camera.position.z - (this.focus[0]?.z ?? 0));
    for (const a of this.actors) {
      const profile = resolveProfile(a.character);
      a.renderer.root.position.set(a.x, a.y, a.z);
      a.renderer.update(dt, { speed: a.speed, walkSpeed: 1.6 * profile.walkSpeed, motion: a.motion, grounded: true, facing: a.facing, cameraYaw: yaw, lift: 0 });
    }
    this.objects.update(dt, camera, (wall) => this.roomView.surfaces.get(wall)!.mesh.material.opacity);
    this.orderDrawing();
    this.fader.update(this.focus, 1, false);
    this.roomView.update(dt);
    const focus = this.tmp.copy(this.focus[0] ?? new THREE.Vector3());
    const frame = this.ambience.update(dt, {
      room: this.room,
      objects: this.state.subspace.objects,
      camera,
      focus,
      viewHeight: this.engine.renderer.getDrawingBufferSize(this.bufferSize).y,
      centre: (id, target) => this.objects.centerOf(id, target),
      mesh: (id) => this.objects.meshOf(id),
    });
    // As GameSession: the shake nudges the camera last of all (main.ts aims it afresh every frame).
    camera.position.add(frame.shake);
    this.engine.vignette = frame.vignette;
    this.engine.flash = frame.flash;
    this.engine.flashColor.copy(frame.flashColor);
    this.sky.setDim(frame.skyDim);
    this.sky.update();
    if (this.paper) {
      this.engine.scene.background = this.paper;
      this.engine.scene.backgroundIntensity = 1;
      this.engine.vignette = 0;
    }
  }

  /** As GameSession.orderDrawing: farther Матии and standing objects draw first. */
  private orderDrawing(): void {
    const cam = this.engine.camera.position;
    const items: { dist: number; set(start: number, width: number): void }[] = [];
    for (const a of this.actors) items.push({ dist: a.renderer.root.position.distanceToSquared(cam), set: (s, w) => a.renderer.setDrawOrder(s, w) });
    const p = new THREE.Vector3();
    for (const v of this.objects.drawables()) {
      if (!(v instanceof SpatialObjectView)) continue;
      items.push({ dist: v.mesh.getWorldPosition(p).distanceToSquared(cam), set: (s, w) => v.setDrawOrder(s, w) });
    }
    items.sort((a, b) => b.dist - a.dist);
    const width = 8 / Math.max(1, items.length);
    items.forEach((it, i) => it.set(1 + i * width, width));
  }
}

/** Puts pictures saved in .local/assets into a store. */
export async function preload(assets: AssetStore, ids: readonly string[]): Promise<void> {
  for (const id of new Set(ids)) {
    if (await assets.has(id)) continue;
    const res = await fetch(`/local/assets/${id}`);
    if (!res.ok) continue;
    const mime = (await (await fetch(`/local/assets/${id}.mime`)).text()) || 'image/png';
    await assets.put(id, mime, new Uint8Array(await res.arrayBuffer()));
  }
}

import { addEarnedEmote, slotEmote } from '../app/earnedEmotes';
import { wearKolpakNow } from '../app/kolpak';
import { liveText } from './liveText';
import * as THREE from 'three';
import { NET } from '../config/net';
import { MOVEMENT } from '../config/player';
import { CAMERA, FIRST_PERSON } from '../config/render';
import { allowedCharacter, resolveProfile } from '../model/profiles';
import { REDRAW } from '../config/character';
import { normalizeHandle } from '../model/handle';
import { ancestors, byId, thingsAsShown, thingsIn } from '../model/tree';
import { blinkieAction, createGuestbookObject } from '../model/subspace';
import { objectFrame, surfaceFrame, surfaceLocal, surfacePoint, wallFrame } from '../model/walls';
import { ADAPT_MARGIN, inShape, nearestInside, nearestPart, shapeOf } from '../model/roomShape';
import type { NetworkSession } from '../network/RoomManager';
import type { AssetStore } from '../storage/AssetStore';
import { isEmoteId, type Activity, type CharacterData, type EmoteId } from '../types/character';
import type { CameraSide, RoomAmbience, RoomCamera, RoomCameraMode, RoomDimensions, SubspaceObject, SurfaceId, WallId } from '../types/subspace';
import { CAMERA_LIMITS as ROOM_CAMERA_LIMITS, resolveRoomCamera, viewYawFor } from '../model/roomCamera';
import { billboardLean } from './camera/billboardLean';
import { WALL_IDS, isGroup } from '../types/subspace';
import { CoordMarkers, type CoordMarker, type MarkerTone } from './editor/CoordMarkers';
import { editorGrid, gridSnapStep, snapToStep } from './editor/editorGrid';
import { GridLayer } from './editor/GridLayer';
import { IsoCameraController } from './camera/IsoCameraController';
import { OcclusionFader } from './camera/OcclusionFader';
import { SpriteCharacterRenderer } from './character/SpriteCharacterRenderer';
import { Engine } from './Engine';
import { enterRoomGraphics, leaveRoomGraphics, setRoomShadeBan } from './graphics';
import { RealShadows } from './ambience/realShadows';
import { AmbienceView } from './ambience/AmbienceView';
import { snowsIn } from './ambience/seasonSnow';
import { decorStore } from '../app/season';
import { PARTICLE_CAP } from './ambience/ParticleField';
import { FxPlayer } from './fx/FxPlayer';
import { portalTransition } from './fx/portalTransition';
import { MusicPlayer } from './audio/MusicPlayer';
import { IS_PAGES } from '../config/target';
import { NO_OOB, oobLevel, type OobLevel } from './oob/outOfBounds';
import { OOB_GLITCH } from '../config/oob';
import { CHASERS, DREAD, LOWER_LAG, LOWERSPACE, SNOCUBES, type DreadStop } from '../config/lowerspace';
import { carryDirection, clearOfSnocubes, insideSnocube, LOWER_DIMS, lowerDread, lowerTimeline } from '../model/lowerspace';
import { Snocubes } from './lowerspace/Snocubes';
import { skyAtlas } from './lowerspace/spaceGenerator';
import { SkyDome } from './lowerspace/SkyDome';
import { Shades } from './lowerspace/Shades';
import { Cubelets } from './lowerspace/Cubelets';
import { LowerSound } from './lowerspace/LowerSound';
import type { LowerStay } from '../network/RoomClient';
import { BONE_ORDER } from '../model/skeleton';
import { parseCommand, type AdminMode } from './admin/commands';
import { GameStores, type AdminNote, type ChatLine, type PickWhat } from './GameStores';
import { Keyboard } from './input/Keyboard';
import { EMOTE_KEYS } from './input/keybinds';
import { PointerInput } from './input/PointerInput';
import { touchControls, touchUI } from './input/touch';
import { ObjectLayer } from './objects/ObjectLayer';
import { SpatialObjectView } from './objects/SpatialObjectView';
import { LocalPlayer } from './player/LocalPlayer';
import { RemotePlayers } from './player/RemotePlayers';
import { TriggerDetector } from './player/TriggerDetector';
import type { BoardRow, PlayerTrigger } from '../network/protocol';
import type { BoardLine } from './objects/signTexture';
import type { HeldItem } from '../types/interaction';
import { LoopSounds } from './audio/LoopSounds';
import { ObjectView } from './objects/ObjectView';
import { NpcObjectView } from './objects/NpcObjectView';
import { walkClock } from '../model/path';
import { npcListens } from '../interaction/npcBrain';
import { LookResources } from './objects/lookResources';
import { defKey, fillText } from '../interaction/context';
import { TextureCache } from './rendering/TextureCache';
import { coversPoint, groundAt, type Aabb } from './room/collision';
import { RoomView } from './room/RoomView';
import { SkyView } from './room/SkyView';
import { windowShapes } from './room/windowHoles';
import { setRoomMask } from './room/roomMask';
import { fxTarget, type Fx } from '../core/ops';
import { systemReducedMotion } from '../ui/motion/spring';
import { cereteelDropIn, type DropIn } from '../tutorial/guide/cereteelDropIn';
import { GiftRoomView } from './gift/giftRoomView';
import { GIFT_REACH } from '../network/authority/roomGifts';
import { awardFrom } from '../ui/badges/awards';
import { awardEmote } from '../ui/badges/EmoteAward';
import { CereteelResident } from '../tutorial/guide/cereteelSystem';
import type { GifWorkerIn } from './gif.worker';
import { canvasToBlob, drawLabels, GIF_FRAME_MS, gifSize, shotSize, type GifHeight, type GifOptions, type ShotLabel, type ShotOptions, type ShotScale } from './screenshot';

/** A part of a Матия as it is: no slices sliding, a stroke in the middle going nowhere, no smudge. */
const PART_REST = [0, 0.5, 0.5, 0, 0, 0, 0.4] as const;

/** Render orders shared out among the Матии and standing objects: after surface objects (0), before faded walls (10). */
const DRAW_SLOTS = { start: 1, span: 8 } as const;
/** How far past a see-through picture's edge a Матия still counts as over it (m): her body is that wide. */
const GLASS_MARGIN = 0.5;
/** Two clicks on one object this close together are a double click: it picks the object past its groups. */
const DOUBLE_CLICK_MS = 450;
/** A Матия whose feet are less than this far under a see-through picture (m) counts as standing on it. */
const GLASS_SHALLOW = 0.06;

/**
 * A spot picked in the room. `floor` is a point of the floor plan (a standing object goes there, a
 * poster lies there); `wall` is a spot on a wall or the ceiling, in that surface's local coordinates.
 */
/** A floor spot may carry the height of the object top it was picked on (only for picks that ask for it). */
/** A spot picked in the room. On a wall: `part` is the stretch of wall (0 in a plain room), x/y on it. */
export type Placement = { kind: 'floor'; x: number; z: number; y?: number } | { kind: 'wall'; wallId: SurfaceId; part?: number; x: number; y: number };

const FX_EXPIRE_MS = 250;
/** How often objects' looping sounds follow the Матия around, seconds. */
const LOOP_EVERY_S = 0.2;
/** How long the GIF worker may take to finish after the last frame before the recording counts as failed. */
const GIF_ENCODE_TIMEOUT_MS = 60_000;
/** Emote keys, in the order of the profile's emotes. */
const LABEL_LIFT = 0.25;
/** Chat bubbles float this far above the head, clear of the name label. */
const CHAT_LIFT = 0.65;
/** Lines kept in the chat window. */
const CHAT_KEEP = 100;
/** Your own spawn point heard later than this after coming in moves you no more (you are already off playing), ms. */
const OWN_SPAWN_LATE_MS = 4000;
/** Radius around the spawn point where Матии appear, metres. */
const SPAWN_SPREAD = 1.2;
/** A Blinkie's own arrival point is meant precisely: only a small nudge so two Матии don't overlap. */
const ARRIVAL_SPREAD = 0.3;
/** Where a new spatial object appears relative to the Матия: to the side and a bit further away. */
const NEW_OBJECT_SIDE = 1.5;
const NEW_OBJECT_AHEAD = 0.9;
/** Tap-to-walk: close enough to the tapped spot, metres. */
const WALK_ARRIVE = 0.18;
/** Tap-to-walk gives up when the Матия gets no closer than this over `WALK_STUCK_S` (a wall, a crate). */
const WALK_PROGRESS = 0.05;
const WALK_STUCK_S = 0.45;

/** First person carries over into the next room (a Blinkie builds a new session) for this tab. */
let carryFirstPerson = false;
/** The admin's modes and size stay on through a Blinkie too, until switched off. */
let carryAdmin: { modes: readonly AdminMode[]; scale: number } = { modes: [], scale: 1 };
/** Who pulled you here (/pull), told in the next room's chat. */
let carrySummonedBy: string | null = null;

/**
 * One running subspace: 3D world + local Матия + remote Матии + network session.
 * Owns the render loop wiring; the React HUD talks to it through `stores` and a few methods.
 */
export class GameSession {
  readonly stores = new GameStores();
  readonly engine: Engine;
  private readonly textures: TextureCache;
  private readonly assets: AssetStore;
  /** Церетэл's pictures, on this room's GPU before anyone calls him. */
  readonly cereteel: CereteelResident;
  /** His visits going on now (a click on him catches him). */
  private readonly dropIns = new Set<DropIn>();
  /** This player's New Year 2027 gift here (only they have it), or null. */
  private giftView: GiftRoomView | null = null;
  private readonly roomView: RoomView;
  private readonly sky: SkyView;
  private readonly ambience: AmbienceView;
  /** «Реалистичный свет»: the lamps' depth cubes (idle unless the setting is on). */
  private readonly realShadows: RealShadows;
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
  private readonly tmpUp = new THREE.Vector3();
  private readonly bufferSize = new THREE.Vector2();
  private readonly unsubs: (() => void)[] = [];
  private lastSent = '';
  private sendAccumulator = 0;
  private expireAccumulator = 0;
  private placeHandler: ((p: Placement) => void) | null = null;
  /** A rule's pipette: the next object clicked in the editor goes here. */
  private objectPickHandler: ((id: string) => void) | null = null;
  /** Which spots the armed pick takes (the rest are ignored), and the colour of its ghost. */
  private placeAccept: (p: Placement) => boolean = () => true;
  private placeTone: MarkerTone = 'ghost';
  /** The pick in progress also takes the top of an object (a spot in the air), not only the floor and the walls. */
  private placeHeight = false;
  /** Editor pointers: where the coordinates in the open forms land in the room. */
  private readonly markers: CoordMarkers;
  /** The editor's coordinate grid (H); `gridCursor`: the floor spot under the mouse for its readout. */
  private readonly grid: GridLayer;
  private gridCursor: { x: number; z: number } | null = null;
  private character: CharacterData;
  private readonly loops: LoopSounds;
  /** What the void does to the picture and the music where the Матия stands now (nothing in the room, or on the Pages edition). */
  private oob: OobLevel = NO_OOB;
  /** This is Lowerspace, not a room: the stay as the server set it. */
  readonly lower: LowerStay | null;
  /** Out as far as Lowerspace: when the room was last asked to let her go (performance.now ms), null not yet. */
  private lowerAskedAt: number | null = null;
  /** When she first stood as far out as Lowerspace (null: not there now). */
  private lowerReachedAt: number | null = null;
  /** On the way down: the last torn frame hangs on screen. */
  private pictureHeld = false;
  /** Lowerspace's snocubes round the player (null in a room). */
  private readonly snocubes: Snocubes | null = null;
  /** Lowerspace's sky (null in a room). */
  private readonly skyDome: SkyDome | null = null;
  private readonly shades: Shades | null = null;
  private readonly cubelets: Cubelets | null = null;
  private readonly lowerSound: LowerSound | null = null;
  private readonly skyDrift = new THREE.Vector2();
  /** The snocube she was in last frame (null: none), and whether that has been looked at yet. */
  private inCube: string | null = null;
  private cubeLooked = false;
  /** A rule's «Заморозить управление» holds the Матия until then (performance.now ms). */
  private frozenUntil = 0;
  /** A rule's «Занятие»: what and until when. */
  private ruleActivity: { kind: Activity; until: number } | null = null;
  private loopClock = 0;
  readonly music: MusicPlayer;
  /** Your own @username, for the player list. */
  private selfUsername = '';
  /** The site admin: chat commands and the modes they switch on. */
  private admin = false;
  /** When the last Матия was put on (performance.now), for REDRAW.cooldownMs. */
  private lastPutOn = -Infinity;
  /** Streamer mode on for the admin: command lines are swallowed instead of reaching the chat. */
  private hushCommands = false;
  /** Invisibility as the chat last reported it (a note only when it actually changes). */
  private shownHidden = false;
  private lastTrack: string | null = null;
  private chatSeq = 0;
  /** Phone controls: where a tap sent the Матия, and the ring marking it on the floor. */
  private walkTarget: { x: number; z: number; best: number; since: number } | null = null;
  private readonly walkMarker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** Phone controls: the run toggle (tap mode) and the joystick's current push. */
  private touchRun = false;
  private stick: { x: number; z: number; run: boolean } | null = null;
  /** While a Blinkie's veil is up the Матия stands still and nothing in the room reacts. */
  private inputLocked = false;
  /** The transform tool's drag is under way: the editor's marks step aside. */
  private markersHidden = false;
  /** When this session came into the room (performance.now()). */
  private readonly enteredAt = performance.now();
  /** Came in at a spawn point (not by a Blinkie's chosen spot, not into Lowerspace). */
  private readonly cameAtSpawn: boolean;
  /** The room has told us our own spawn point already (see wireNetwork). */
  private ownSpawnHeard: boolean;

  constructor(
    canvas: HTMLCanvasElement,
    readonly session: NetworkSession,
    character: CharacterData,
    assets: AssetStore,
    /** Where a Blinkie said to come out; null = near the room's spawn point. */
    arrival: { x: number; z: number } | null = null,
  ) {
    this.character = character;
    this.assets = assets;
    this.lower = session.client.lower.get();
    this.cameAtSpawn = !arrival && !this.lower;
    this.ownSpawnHeard = session.client.mySpawnHeard;
    this.engine = new Engine(canvas, { countFps: true });
    this.textures = new TextureCache(assets, this.engine.maxAnisotropy);
    this.cereteel = new CereteelResident(this.engine, assets);
    const state = session.client.state;
    this.roomView = new RoomView(state.subspace.room, state.subspace.surfaces, assets, this.engine.maxAnisotropy);
    this.roomView.setWindows(windowShapes(state.subspace.objects));
    this.sky = new SkyView(this.engine.scene, this.engine.renderer, assets, this.engine.renderer.capabilities.maxTextureSize);
    this.sky.set(state.subspace.surfaces.sky);
    this.objects = new ObjectLayer(this.textures, state);
    this.ambience = new AmbienceView(state.subspace.ambience, this.sky.color, touchUI.get() ? PARTICLE_CAP.touch : PARTICLE_CAP.desktop, systemReducedMotion, assets);
    this.markers = new CoordMarkers(state.subspace.room);
    this.grid = new GridLayer(state.subspace.room);
    this.engine.scene.add(this.roomView.group, this.objects.group, this.ambience.group, this.markers.group, this.grid.group);
    this.realShadows = new RealShadows(this.engine.renderer, this.engine.scene);

    this.cameraCtl = new IsoCameraController(this.engine.camera);
    this.fitEditorCamera(state.subspace.room);
    this.fader = new OcclusionFader(this.roomView, this.engine.camera, () => this.objects.hanging());
    // Lowerspace has no room: nothing of one is drawn, and she comes down where her subspace leads.
    this.roomView.group.visible = !this.lower;
    // …and no floor plan cuts shadows or particles out there.
    if (this.lower) setRoomMask(LOWER_DIMS);
    if (this.lower) {
      this.snocubes = new Snocubes(systemReducedMotion);
      this.engine.scene.add(this.snocubes.group);
      this.skyDome = new SkyDome();
      this.engine.scene.add(this.skyDome.mesh);
      this.shades = new Shades(this.textures, this.lower.shades, character);
      this.cubelets = new Cubelets();
      this.lowerSound = new LowerSound(this.lower.since, this.lower.walkMs);
      this.cubelets.heard([...session.client.cubelets.values()]);
      this.engine.scene.add(this.shades.group);
    }
    // Never inside a snocube on arrival: out to the nearest face of the one the spot falls in.
    const spawn = this.lower ? { ...clearOfSnocubes(this.lower.spawn.x, this.lower.spawn.z), y: 0 } : this.arrivalSpot(arrival);
    this.player = new LocalPlayer(spawn.x, spawn.z);
    // A spawn point set up high: they come in there and fall to whatever holds them.
    this.player.y = spawn.y;
    this.player.voidWall = !IS_PAGES && !this.lower;
    if (this.lower) this.player.reach = LOWERSPACE.world;
    this.cameraCtl.jumpTo(spawn.x, 0, spawn.z);
    if (carryFirstPerson) this.cameraCtl.setFirstPerson(true, true);
    this.avatar = new SpriteCharacterRenderer(this.textures, character);
    this.avatar.popperNick = this.selfUsername || null;
    this.avatar.castLampShadow();
    this.engine.scene.add(this.avatar.root);
    this.remotes = new RemotePlayers(this.engine.scene, this.textures);

    this.fx = new FxPlayer(
      this.stores,
      assets,
      () => session.client.selfId,
      (x, z, y) => this.teleport(x, z, y),
      (id) => this.objects.playOnce(id),
    );

    this.pointer = new PointerInput(canvas, {
      onDragStart: () => this.cameraCtl.beginDrag(),
      onDrag: (dx, dy, dt) => this.cameraCtl.drag(dx, dy, dt),
      onDragEnd: () => this.cameraCtl.endDrag(),
      onClick: (x, y, alt, add) => this.click(x, y, alt, add),
      onWheel: (steps) => this.cameraCtl.zoom(steps),
      onHover: (x, y) => {
        this.bump();
        this.hoverPick(x, y);
      },
      onPinch: (scale) => {
        this.bump();
        this.cameraCtl.zoomScale(scale);
      },
      canPan: () => this.cameraCtl.canPan,
      onPan: (dx, dy) => {
        this.bump();
        this.cameraCtl.pan(dx, dy);
      },
      onLook: (dx, dy) => {
        this.bump();
        this.cameraCtl.mouseLook(dx, dy);
      },
      onLockChange: (locked) => this.stores.pointerLocked.set(locked),
    });

    this.walkMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.22, 40),
      new THREE.MeshBasicMaterial({ color: 0x7482ee, transparent: true, opacity: 0.7, depthWrite: false }),
    );
    this.walkMarker.rotation.x = -Math.PI / 2;
    this.walkMarker.visible = false;
    this.engine.scene.add(this.walkMarker);

    // Esc lets go of a spot being picked in the editor.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !this.stores.editor.get().active) return;
      if (this.objectPickHandler) {
        e.preventDefault();
        return this.setObjectPicking(null);
      }
      if (!this.placeHandler) return;
      e.preventDefault();
      this.setPlacing(null);
    };
    window.addEventListener('keydown', onKey);
    this.unsubs.push(() => window.removeEventListener('keydown', onKey));

    this.music = new MusicPlayer(session.client, assets);
    this.loops = new LoopSounds(assets);
    // Live signs fill their text in from the room as this player sees it.
    liveText.fill = (text, o) => this.fillForMe(text, o);
    liveText.fillAt = (text, id) => this.fillForMe(text, id ? session.client.state.getObject(id) : undefined);
    ObjectView.signText = (o) => liveText.fill(o.sign?.text ?? '', o);
    ObjectView.looks = new LookResources(assets);
    ObjectView.boardLines = (o) => boardLines(o, session.client.boards.get()[o.id] ?? []);
    ObjectView.clock = () => session.client.authorityNow();
    walkClock.now = ObjectView.clock;
    NpcObjectView.players = () => [
      { id: this.session.client.selfId, x: this.player.x, z: this.player.z },
      ...[...this.remotes.avatars.values()].map((a) => ({ id: a.info.id, x: a.renderer.root.position.x, z: a.renderer.root.position.z })),
    ];
    this.wireNetwork();
    this.engine.add((dt) => this.tick(dt));
    this.engine.start();
  }

  // ── network → world ─────────────────────────────────────────
  private wireNetwork(): void {
    const client = this.session.client;
    const state = client.state;
    // Graphics saved on this device for this subspace («Сохранить для @...»).
    const roomGraphicsIn = () => {
      const handle = client.room.get().handle;
      if (handle) enterRoomGraphics(handle);
    };
    roomGraphicsIn();
    setRoomShadeBan(state.subspace.ambience.shadeBan);
    this.applyRoomCamera(state.subspace.ambience, true);
    // The New Year event's snow: falling and lying in every subspace but the photo room (seasonSnow.ts).
    const seasonSnowIn = (fade = 2) => this.ambience.setSeasonSnow(snowsIn(client.room.get().handle, decorStore.get().event), fade);
    // Coming in, the snow is there already (the author, 2026-11-25); it only comes and goes over 2 s later.
    seasonSnowIn(0);
    let roomKnown = !!client.room.get().handle;
    this.unsubs.push(
      client.room.subscribe(roomGraphicsIn),
      // the room's handle coming in late (the photo room has none): still at once
      client.room.subscribe(() => {
        seasonSnowIn(roomKnown ? 2 : 0);
        roomKnown = !!client.room.get().handle;
      }),
      decorStore.subscribe(() => seasonSnowIn()),
      client.events.on('ready', ({ players }) => {
        for (const p of players) this.remotes.upsert(p.info, p.character, p.state);
        this.refreshPlayers();
        this.showItems();
      }),
      client.heldItems.subscribe(() => this.showItems()),
      // Your own spawn point is read from the server a moment after you come in: came in at the
      // room's spawn, you are moved to yours then. Later changes (a rule's checkpoint) move nobody.
      client.mySpawn.subscribe(() => {
        const first = !this.ownSpawnHeard;
        this.ownSpawnHeard = true;
        if (first && this.cameAtSpawn && client.mySpawn.get() && performance.now() - this.enteredAt < OWN_SPAWN_LATE_MS) this.arriveAt(null);
      }),
      // Words with {…} on screen (the indicators) are filled in again when what they say may have changed.
      client.playerVars.subscribe(() => liveText.changes.update((n) => n + 1)),
      state.events.on('op', () => liveText.changes.update((n) => n + 1)),
      state.events.on('reset', () => liveText.changes.update((n) => n + 1)),
      client.events.on('playerJoin', ({ player, character }) => {
        this.remotes.upsert(player, character, null);
        this.refreshPlayers();
        this.showItems();
        this.system('joined', player.username ? `@${player.username}` : player.name);
      }),
      client.events.on('playerLeave', ({ playerId }) => {
        const who = this.remotes.avatars.get(playerId)?.info;
        this.remotes.remove(playerId);
        this.refreshPlayers();
        if (who) this.system('left', who.username ? `@${who.username}` : who.name);
      }),
      client.events.on('playerMove', ({ playerId, state: s }) => this.remotes.move(playerId, s)),
      client.events.on('character', ({ playerId, character }) => {
        this.remotes.setCharacter(playerId, character);
        this.refreshPlayers();
      }),
      client.events.on('playerUpdate', (info) => {
        this.remotes.setInfo(info);
        this.refreshPlayers();
      }),
      client.events.on('adminResult', (r) => {
        if (r.kind === 'error') return this.note(`adminErr_${r.error}`, `@${r.username}`);
        if (r.kind === 'pulled') return this.note('adminPulled', `@${r.username}`);
        this.note('adminGoto', `@${r.username}`);
        this.stores.portal.set({ handle: r.handle, arrival: r.arrival });
      }),
      // The admin's /pull: off to the admin, the way a Blinkie takes you.
      client.events.on('summoned', (s) => {
        // Into another room the note travels along: this chat goes away with this room.
        if (s.handle === client.room.get().handle) this.system('summoned', `@${s.by}`);
        else carrySummonedBy = `@${s.by}`;
        this.stores.portal.set({ handle: s.handle, arrival: s.arrival });
      }),
      client.events.on('announce', (a) => {
        this.stores.announcement.set(a);
        this.system('announce', a.text);
      }),
      client.events.on('lowerPass', () => this.stores.lowerspace.set(true)),
      client.events.on('cubelets', (list) => this.cubelets?.heard(list)),
      // The New Year 2027 gift: the server says where it is; it is drawn here, for this player only.
      client.events.on('gift', (m) => {
        if (this.giftView && this.giftView.id !== m.id) this.dropGift();
        if (!this.giftView) {
          this.giftView = new GiftRoomView(m);
          this.engine.scene.add(this.giftView.mesh);
        }
        this.giftView.heard(m, m.cue);
      }),
      client.events.on('giftOpen', (m) => {
        // The second gift holds «Хлопушка»: on key 5 from now on.
        if (m.emote) addEarnedEmote(m.emote);
        const g = this.giftView;
        if (!g || g.id !== m.id) return;
        const onScreen = () => {
          const v = g.badgePoint().project(this.engine.camera);
          const r = this.engine.canvas.getBoundingClientRect();
          return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
        };
        g.open(m.count, !!m.badge, () => {
          // The badge leaves the box: the award scene starts from that spot on the screen.
          if (m.badge) awardFrom(m.badge, onScreen());
        });
        // The emote (the second gift's «Хлопушка») leaps out as the lid goes up (giftActor 'open': 0.7-1.4 s).
        const emote = m.emote;
        if (emote) setTimeout(() => awardEmote(emote, onScreen()), 1000);
        // The first gift's колпак leaps out the same way; a click sits it on her head and it is worn.
        // It is put on at once but kept hidden (its picture comes in meanwhile); the flown picture lands
        // exactly where and as big as the real one, which shows as it lands.
        if (m.kolpak) {
          this.avatar.setPartHidden('kolpak', true);
          const wearing = wearKolpakNow();
          const shown = async () => {
            await wearing;
            const t0 = performance.now();
            while (!this.avatar.partReady('kolpak') && performance.now() - t0 < 2000) await new Promise((r) => setTimeout(r, 50));
            this.avatar.setPartHidden('kolpak', false);
          };
          setTimeout(() => awardEmote('kolpak', onScreen(), { to: () => this.kolpakOnScreen(), landed: shown }), 1000);
        }
      }),
      client.events.on('giftGone', (id) => {
        if (this.giftView?.id === id) this.dropGift();
      }),
      () => this.dropGift(),
      client.events.on('cereteelVisit', (at) => {
        const visit = cereteelDropIn(this, this.assets, at, (kind, who) => this.system(kind, who), () => client.catchCereteel(at.id));
        this.dropIns.add(visit);
        // He is gone in about 8 s; the server counts a click until 10 s.
        setTimeout(() => this.dropIns.delete(visit), 12_000);
        this.unsubs.push(() => visit.stop());
      }),
      // An achievement: a card for whoever earned it, a line in everyone's chat.
      client.events.on('achievement', (e) => {
        if (e.playerId === client.selfId) this.stores.achievementCards.update((list) => [...list, { key: ++this.chatSeq, achievement: e.achievement }]);
        this.pushChat({ id: `s${++this.chatSeq}`, kind: 'system', system: 'achievement', name: '', username: '', authorId: e.playerId, text: e.username ? `@${e.username}` : e.name, title: e.achievement.name, at: Date.now() });
      }),
      client.hidden.subscribe(() => {
        const hidden = client.hidden.get();
        this.refreshPlayers();
        if (hidden !== this.shownHidden) this.note(hidden ? 'adminOn' : 'adminOff', 'hide');
        this.shownHidden = hidden;
      }),
      client.role.subscribe(() => {
        // Lost the right to edit while editing: step out of the editor.
        if (!client.canEdit && this.stores.editor.get().active) this.exitEditor();
        this.refreshPlayers();
      }),
      client.events.on('fx', (fx) => {
        if (fx.kind === 'ambience' || fx.kind === 'glow' || fx.kind === 'flash' || fx.kind === 'lightning' || fx.kind === 'shake') {
          const target = fxTarget(fx);
          if (target === null || target === client.selfId) this.ambience.play(fx, state.subspace.objects);
        } else if (fx.kind === 'guestbook') {
          if (fx.playerId === client.selfId) this.stores.guestbookOpen.set(this.stores.guestbookOpen.get() + 1);
        } else if (fx.kind === 'npcEmote') {
          this.objects.playNpcEmote(fx.objectId, fx.emote);
        } else if (fx.kind === 'camera') {
          if (fx.playerId === null || fx.playerId === client.selfId) this.ruleCamera(fx.camera, fx.instant);
        } else if (fx.kind === 'pose' || fx.kind === 'emote' || fx.kind === 'freeze' || fx.kind === 'lookAt') {
          if (fx.playerId === client.selfId) this.ruleOnMatia(fx);
        } else if (fx.kind === 'portal') {
          if (fx.playerId === client.selfId && !this.inputLocked) this.stores.portal.set({ handle: fx.handle, arrival: fx.arrival, menu: fx.menu });
        } else this.fx.play(fx);
      }),
      client.events.on('chat', (m) => {
        if (this.stores.chatMutes.get().has(m.from.id)) return;
        this.pushChat({ id: m.id, kind: 'chat', name: m.from.name, username: m.from.username, authorId: m.from.id, text: m.text, at: Date.now() });
        this.chatBubble(m.from.id, m.text);
      }),
      // The staff shut this player's chat: a line says for how long and why (title carries the end, ms).
      client.events.on('staffMuted', (m) => this.pushChat({ id: `s${++this.chatSeq}`, kind: 'system', system: 'staffMuted', name: '', username: '', authorId: '', text: m.reason, title: String(m.until), at: Date.now() })),
      client.events.on('error', (code) => {
        if (code === 'muted' || code === 'chatOff' || code === 'tooFast') this.system(code, '');
      }),
      state.events.on('reset', () => {
        this.roomView.setSurfaces(state.subspace.surfaces);
        this.roomView.resize(state.subspace.room);
        this.markers.setRoom(state.subspace.room);
        this.grid.setRoom(state.subspace.room);
        this.fitEditorCamera(state.subspace.room);
        this.roomView.setWindows(windowShapes(state.subspace.objects));
        this.sky.set(state.subspace.surfaces.sky);
        this.ambience.setSkyColor(this.sky.color);
        this.ambience.setRoom(state.subspace.ambience, 0);
        setRoomShadeBan(state.subspace.ambience.shadeBan);
        this.applyRoomCamera(state.subspace.ambience, false);
        this.refreshNpcNames();
      }),
      state.events.on('op', ({ op }) => {
        if (op.op === 'roomUpdate') {
          // Her cell was taken away under her: she steps onto the nearest floor that stays, not into the void.
          const p = this.player;
          if (!this.lower && inShape(this.roomView.dimensions, p.x, p.z) && !inShape(op.room, p.x, p.z)) {
            const to = nearestInside(op.room, p.x, p.z, ADAPT_MARGIN);
            p.teleport(to.x, to.z);
          }
          this.roomView.resize(op.room);
          this.markers.setRoom(op.room);
          this.grid.setRoom(op.room);
          this.fitEditorCamera(op.room);
        }
        if (op.op === 'surfacesSet') {
          this.roomView.setSurfaces(op.surfaces);
          this.sky.set(op.surfaces.sky);
          this.ambience.setSkyColor(this.sky.color);
        }
        if (op.op === 'ambienceSet') {
          this.ambience.setRoom(op.ambience, op.fade);
          setRoomShadeBan(op.ambience.shadeBan);
          // The room's camera changed (the editor, a rule for everyone): it's everyone's again, own ones too.
          const camera = JSON.stringify(op.ambience.camera ?? null);
          if (camera !== this.roomCameraSeen) this.ownCamera = undefined;
          this.applyRoomCamera(op.ambience, !!op.cameraInstant);
        }
        if (op.op === 'objectCreate' || op.op === 'objectUpdate' || op.op === 'objectDelete') {
          this.roomView.setWindows(windowShapes(state.subspace.objects));
          this.refreshSelection();
          this.refreshNpcNames();
        }
        if (op.op === 'musicSet' && op.music.playing && op.music.playback.trackId !== this.lastTrack) {
          const track = op.music.tracks.find((t) => t.id === op.music.playback.trackId);
          if (track) this.system('music', track.name);
        }
        if (op.op === 'musicSet') this.lastTrack = op.music.playing ? op.music.playback.trackId : null;
      }),
    );
    // The first snapshot arrived before this session existed.
    for (const p of client.initialPlayers) this.remotes.upsert(p.info, p.character, p.state);
    this.refreshPlayers();
    this.refreshNpcNames();
    if (carrySummonedBy) this.system('summoned', carrySummonedBy);
    carrySummonedBy = null;
  }

  /** The names over NPCs' heads: those that show it and have one (the list changes only when it has to). */
  private refreshNpcNames(): void {
    const list = this.session.client.state.subspace.objects.flatMap((o) => (o.kind === 'npc' && o.npc.showName && o.name.trim() ? [{ id: o.id, name: liveText.fill(o.name, o) }] : []));
    const now = this.stores.npcNames.get();
    if (list.length === now.length && list.every((n, i) => n.id === now[i]!.id && n.name === now[i]!.name)) return;
    for (const n of now) if (!list.some((m) => m.id === n.id)) this.stores.anchors.delete(`npc:${n.id}`);
    this.stores.npcNames.set(list);
  }

  private refreshPlayers(): void {
    const selfId = this.session.client.selfId;
    const client = this.session.client;
    const list = [
      { id: selfId, name: this.character.name, username: this.selfUsername, role: client.role.get(), isSelf: true, hidden: client.hidden.get(), character: this.character },
      ...[...this.remotes.avatars.values()].map((a) => ({ id: a.info.id, name: a.info.name, username: a.info.username, role: a.info.role, isSelf: false, rank: a.info.rank, hidden: a.info.hidden, character: a.character })),
    ];
    this.stores.players.set(list);
  }

  // ── input ───────────────────────────────────────────────────
  private bump(): void {
    this.stores.activity.set(this.stores.activity.get() + 1);
  }

  private dropGift(): void {
    this.giftView?.dispose();
    this.giftView = null;
  }

  private setRay(ndcX: number, ndcY: number): void {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.engine.camera);
  }

  private click(ndcX: number, ndcY: number, alt = false, add = false): void {
    this.bump();
    if (this.inputLocked) return;
    this.setRay(ndcX, ndcY);
    const editor = this.stores.editor.get();
    // Церетэл dropping in comes before whatever stands behind him.
    if (!editor.active && [...this.dropIns].some((v) => v.pick(this.raycaster))) return;
    // The New Year gift: caught when the Матия is near enough (the room checks it again), else it teases.
    const gift = this.giftView;
    if (!editor.active && gift && !gift.opened && gift.pick(this.raycaster)) {
      const p = gift.position;
      if (Math.hypot(p.x - this.player.x, p.z - this.player.z) > GIFT_REACH) gift.tease();
      else this.session.client.catchGift(gift.id);
      return;
    }
    if (!editor.active && this.admin && (alt || this.hasMode('tp'))) {
      const spot = this.placementFromRay();
      if (spot?.kind === 'floor') {
        this.stopWalking();
        this.player.teleportFree(spot.x, spot.z);
        this.detector.unsettle();
        return;
      }
    }
    if (editor.active && this.placeHandler) {
      const placement = this.snapPlacement(this.placementFromRay(this.placeHeight));
      if (placement && this.placeAccept(placement)) this.placeHandler(placement);
      return;
    }
    // A locked object is picked from the list only: in the room the click goes through it.
    const id = this.objects.pick(this.raycaster, editor.active && !this.objectPickHandler);
    if (editor.active && this.objectPickHandler) {
      if (id) this.objectPickHandler(id);
      return;
    }
    if (editor.active) {
      // A second click on the same spot soon after: straight to the object the first one hit, past its
      // groups (the camera turning to the group the first click picked may have put another under the spot).
      const now = performance.now();
      const last = this.lastEditorClick;
      const twice = !!last && now - last.at < DOUBLE_CLICK_MS && Math.hypot(ndcX - last.x, ndcY - last.y) < 0.02;
      this.lastEditorClick = twice ? null : id ? { id, at: now, x: ndcX, y: ndcY } : null;
      this.pickInEditor(twice && last ? last.id : id, add, twice);
      return;
    }
    if (touchUI.get() && touchControls.get() === 'tap') {
      // On a phone a tap on the floor walks there — unless it lands on something clickable.
      const obj = id ? this.session.client.state.getObject(id) : undefined;
      // A click rule of a group around it counts too.
      const around = obj ? [obj, ...ancestors(obj, byId(this.session.client.state.subspace.objects))] : [];
      const clickable = (obj && npcListens(obj, 'click')) || around.some((o) => o.rules.some((r) => r.enabled && r.trigger.type === 'click'));
      const spot = clickable ? null : this.placementFromRay();
      if (spot?.kind === 'floor') {
        this.walkTo(spot.x, spot.z);
        return;
      }
    }
    const clicked = id ? this.session.client.state.getObject(id) : undefined;
    if (id && clicked && clicked.kind !== 'group' && clicked.board) this.openBoard(id);
    if (id) this.report(id, 'click');
  }

  // ── phone controls ──────────────────────────────────────────
  /** Tap-to-walk: head for a point on the floor until there or blocked. */
  walkTo(x: number, z: number): void {
    const d = Math.hypot(x - this.player.x, z - this.player.z);
    this.walkTarget = { x, z, best: d, since: 0 };
    this.walkMarker.position.set(x, 0.015, z);
    this.walkMarker.visible = true;
  }

  private stopWalking(): void {
    this.walkTarget = null;
    this.walkMarker.visible = false;
  }

  /** The joystick's push, screen-relative (x right, z towards the camera, length ≤ 1); null = let go. */
  setStick(stick: { x: number; z: number; run: boolean } | null): void {
    this.stick = stick;
    if (stick) {
      this.stopWalking();
      this.bump();
    }
  }

  setTouchRun(run: boolean): void {
    this.touchRun = run;
  }

  jump(): void {
    this.bump();
    this.player.jump();
  }

  /** What E does: use the nearest thing that can be used. */
  interactNearest(): void {
    if (this.stores.editor.get().active || this.inputLocked || this.session.client.prompt.get()) return;
    // With a thing in hand, E at something that takes it applies the thing; elsewhere it is plain E.
    const held = this.heldItem();
    const usable = held ? this.detector.nearestUsable(this.session.client.state.subspace, this.player.x, this.player.z, held.name, this.player.y) : null;
    if (usable) return this.report(usable.id, 'useItem');
    const target = this.detector.nearestInteractable(this.session.client.state.subspace, this.player.x, this.player.z, this.player.y);
    if (target && target.kind !== 'group' && target.board) this.openBoard(target.id);
    if (target) this.report(target.id, 'interact');
  }

  /** What the local Матия holds. */
  heldItem(): HeldItem | null {
    const client = this.session.client;
    return client.heldItems.get()[client.selfId] ?? null;
  }

  /** G: throws away what the Матия holds, when the thing may be thrown away. */
  dropItem(): void {
    if (this.stores.editor.get().active || this.inputLocked) return;
    if (this.heldItem()?.droppable) this.session.client.dropItem();
  }

  /** Every Матия's hand shows what its player holds. */
  private showItems(): void {
    const client = this.session.client;
    const items = client.heldItems.get();
    this.avatar.setHeldItem(items[client.selfId]);
    for (const [id, a] of this.remotes.avatars) a.renderer.setHeldItem(items[id]);
  }

  /** Turns the tap target or the joystick into the same screen-relative push the keys give. */
  private updateTouchMove(dt: number, yaw: number): void {
    const keysHeld = this.keys.isDown('up') || this.keys.isDown('down') || this.keys.isDown('left') || this.keys.isDown('right');
    if (keysHeld || this.stores.editor.get().active) this.stopWalking();
    const t = this.walkTarget;
    if (t) {
      const dx = t.x - this.player.x;
      const dz = t.z - this.player.z;
      const d = Math.hypot(dx, dz);
      if (d < t.best - WALK_PROGRESS) {
        t.best = d;
        t.since = 0;
      } else t.since += dt;
      if (d < WALK_ARRIVE || t.since > WALK_STUCK_S) this.stopWalking();
      else {
        // World direction → the camera-relative axes LocalPlayer expects (the inverse of its turn).
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        this.player.touch = { x: (dx * cos - dz * sin) / d, z: (dx * sin + dz * cos) / d, run: this.touchRun };
        const pulse = 1 + 0.08 * Math.sin(performance.now() / 160);
        this.walkMarker.scale.set(pulse, pulse, 1);
        return;
      }
    }
    this.player.touch = this.stick;
  }

  /** While a spot is being picked, a ghost marker follows the cursor over the spots it would take. */
  private hoverPick(ndcX: number, ndcY: number): void {
    if ((this.dropIns.size || this.giftView) && !this.stores.editor.get().active) {
      this.setRay(ndcX, ndcY);
      const gift = this.giftView && !this.giftView.opened && this.giftView.pick(this.raycaster);
      this.engine.canvas.style.cursor = gift || [...this.dropIns].some((v) => v.over(this.raycaster)) ? 'pointer' : '';
    }
    this.hoverGrid(ndcX, ndcY);
    if (!this.placeHandler || !this.stores.editor.get().active) return;
    this.setRay(ndcX, ndcY);
    const p = this.snapPlacement(this.placementFromRay(this.placeHeight));
    this.markers.setGhost(p && this.placeAccept(p) ? placementMarker(p, this.placeTone) : null);
  }

  /** With «Притягивать к сетке» a picked spot lands on the grid's lines (on the floor and on walls). */
  private snapPlacement(p: Placement | null): Placement | null {
    const step = gridSnapStep();
    if (!p || step === null) return p;
    if (p.kind === 'floor') {
      const x = snapToStep(p.x, step);
      const z = snapToStep(p.z, step);
      // A line just past the room's edge: the spot stays where it was.
      return inShape(this.roomView.dimensions, x, z) ? { ...p, x, z } : p;
    }
    return { ...p, x: snapToStep(p.x, step), y: snapToStep(p.y, step) };
  }

  /** The floor spot under the mouse, for the grid's readout (only while the grid is shown in the editor). */
  private hoverGrid(ndcX: number, ndcY: number): void {
    if (!this.stores.editor.get().active || !editorGrid.get().shown) {
      this.gridCursor = null;
      return;
    }
    this.setRay(ndcX, ndcY);
    const { origin, direction } = this.raycaster.ray;
    const t = direction.y < -1e-4 ? -origin.y / direction.y : -1;
    const x = origin.x + direction.x * t;
    const z = origin.z + direction.z * t;
    this.gridCursor = t > 0 && inShape(this.roomView.dimensions, x, z) ? { x, z } : null;
  }

  /** The grid this frame: in the editor while shown. */
  private updateGrid(): void {
    const shown = this.stores.editor.get().active && editorGrid.get().shown;
    const view = this.roomView;
    this.grid.update(shown, shown ? this.gridCursor : null, (side, index) => !view.isRemoved(side) && view.opacityOf(side, index) > 0.5);
  }

  /**
   * The spot under the ray. With `onObjects` the top of a solid object that the ray meets before the
   * floor counts too (a table's top, a shelf): a floor spot that also carries its `y`.
   */
  private placementFromRay(onObjects = false): Placement | null {
    const surfaces = [...this.roomView.surfaces.values()].map((s) => s.mesh);
    let found: { placement: Placement; distance: number } | null = null;
    for (const hit of this.raycaster.intersectObjects(surfaces, false)) {
      const id = hit.object.userData.surfaceId as SurfaceId;
      const part = (hit.object.userData.part as number | undefined) ?? 0;
      const room = this.roomView.dimensions;
      // Skip surfaces the camera has faded out — the user is looking through them — and those taken away.
      if ((this.roomView.surfaceOf(id, part)?.opacity.target ?? 1) < 0.5 || this.roomView.isRemoved(id)) continue;
      const frame = surfaceFrame(id, room, part);
      // Only the room's side of a surface takes things: a wall clicked from behind (from outside, a
      // ceiling from above) lets the click through to what faces the camera.
      const dir = this.raycaster.ray.direction;
      if (dir.x * frame.normal.x + dir.y * frame.normal.y + dir.z * frame.normal.z > 0) continue;
      const local = surfaceLocal(frame, hit.point);
      found = {
        placement: id === 'floor' ? { kind: 'floor', x: hit.point.x, z: hit.point.z } : part ? { kind: 'wall', wallId: id, part, ...local } : { kind: 'wall', wallId: id, ...local },
        distance: hit.distance,
      };
      break;
    }
    if (onObjects) {
      const { origin, direction } = this.raycaster.ray;
      let best: { x: number; y: number; z: number; t: number } | null = null;
      if (direction.y < -1e-4) {
        for (const b of this.objects.colliders()) {
          if (b.maxY === undefined || b.maxY < 0.05) continue;
          const t = (b.maxY - origin.y) / direction.y;
          if (t <= 0 || t >= (found?.distance ?? Infinity) || (best && t >= best.t)) continue;
          const x = origin.x + direction.x * t;
          const z = origin.z + direction.z * t;
          if (coversPoint(b, x, z)) best = { x, y: b.maxY, z, t };
        }
      }
      if (best) return { kind: 'floor', x: best.x, z: best.z, y: best.y };
    }
    return found?.placement ?? null;
  }

  private handleKeys(): void {
    const presses = this.keys.takePresses();
    if (this.inputLocked) return;
    // A frame that came late (a stalled tab, a long GC) may hold several presses of one key: they count once.
    for (const code of new Set(presses)) {
      this.bump();
      if (this.keys.matches(code, 'jump')) this.player.jump();
      else if (this.keys.matches(code, 'interact')) this.interactNearest();
      else if (this.keys.matches(code, 'dropItem')) this.dropItem();
      else if (EMOTE_KEYS.some((a) => this.keys.matches(code, a))) {
        // Keys 1..0: the character's emotes in order (key 5 with no fifth: the one the player earned).
        const slot = EMOTE_KEYS.findIndex((a) => this.keys.matches(code, a));
        const emote = slotEmote(resolveProfile(this.character).emotes, slot);
        if (emote) {
          this.emote(emote);
          this.heldEmote = { slot, id: emote };
        }
      } else if (this.keys.matches(code, 'rotateLeft')) this.cameraCtl.turnQuarter(1);
      else if (this.keys.matches(code, 'rotateRight')) this.cameraCtl.turnQuarter(-1);
      else if (this.keys.matches(code, 'toMatia')) this.cameraToMatia();
      else if (this.keys.matches(code, 'zoomIn')) this.cameraCtl.zoom(-1);
      else if (this.keys.matches(code, 'zoomOut')) this.cameraCtl.zoom(1);
    }
  }

  /**
   * Where to appear: near the spawn point, or at a Blinkie's chosen spot — never exactly on it
   * (two Матии never land inside each other) and never outside the room.
   */
  private arrivalSpot(arrival: { x: number; z: number } | null): { x: number; z: number; y: number } {
    const subspace = this.session.client.state.subspace;
    // Your own spawn point («Изменить точку спавна» for you) before the room's.
    const spawn = this.session.client.mySpawn.get() ?? subspace.spawn;
    const base = arrival ?? { x: spawn.x, z: spawn.y };
    const angle = Math.random() * Math.PI * 2;
    const spread = (arrival ? ARRIVAL_SPREAD : SPAWN_SPREAD) * (0.4 + 0.6 * Math.random());
    const p = nearestInside(subspace.room, base.x + Math.cos(angle) * spread, base.z + Math.sin(angle) * spread, MOVEMENT.radius);
    // The spawn point's height (a Blinkie's chosen spot has none).
    return { x: p.x, z: p.z, y: arrival ? 0 : Math.min(spawn.h ?? 0, subspace.room.height) };
  }

  /** A Blinkie that leads into the room you're already in: reappear there, camera and all. */
  arriveAt(arrival: { x: number; z: number } | null): void {
    const p = this.arrivalSpot(arrival);
    this.stopWalking();
    this.player.teleport(p.x, p.z);
    this.player.y = p.y;
    this.player.vy = 0;
    this.cameraCtl.jumpTo(p.x, 0, p.z);
    this.detector.unsettle();
  }

  /**
   * Walking (or falling) into a snocube from outside: it takes her and carries her through the way she
   * was going, or the way she faces if she stood still. Coming down inside one takes nothing.
   */
  private snocubeCarry(viewYaw: number): void {
    if (!this.snocubes) return;
    const p = this.player;
    const mid = p.y + this.avatar.height * 0.5;
    const cube = this.snocubes.find((c) => insideSnocube(c, p.x, mid, p.z));
    const looked = this.cubeLooked;
    this.cubeLooked = true;
    if (!cube) {
      if (this.inCube !== null) this.cubeRipple();
      // Out of the far side: the cube flings her on (a fall out of the air, she keeps falling).
      if (p.carry) {
        const s = SNOCUBES.exitSpeed;
        p.vx = p.carry.x * s;
        p.vz = p.carry.z * s;
        p.vy = p.carry.y > 0 ? p.carry.y * s : p.vy;
        p.fling = SNOCUBES.exitHold;
      }
      this.inCube = null;
      p.carry = null;
      return;
    }
    if (cube.id === this.inCube) return;
    const fromOutside = looked && this.inCube === null;
    if (this.inCube === null) this.cubeRipple();
    this.inCube = cube.id;
    if (!fromOutside || p.carry) return;
    // Facing is left or right on screen: the camera's right, either way.
    const level = { x: Math.cos(viewYaw) * p.facing, z: -Math.sin(viewYaw) * p.facing };
    this.stopWalking();
    const way = carryDirection(p.vx, p.vy, p.vz, level);
    p.carry = { ...way, level, entry: way };
  }

  /** Every Матия inside a snocube is filled with its sky (her own on this screen, and the others too). */
  private fillInCubes(): void {
    if (!this.snocubes) return;
    const t = performance.now() / 1000;
    this.skyDrift.set(t * 0.012, t * 0.005);
    const figures: [SpriteCharacterRenderer, number, number, number][] = [[this.avatar, this.player.x, this.player.y, this.player.z]];
    for (const a of this.remotes.avatars.values()) {
      const p = a.renderer.root.position;
      figures.push([a.renderer, p.x, p.y, p.z]);
    }
    for (const [figure, x, y, z] of figures) {
      const mid = y + figure.height * 0.5;
      const cube = this.snocubes.find((c) => insideSnocube(c, x, mid, z));
      figure.skyFill(cube ? skyAtlas(cube.theme) : null, cube?.seed ?? 0, this.skyDrift);
    }
  }

  /** A ring runs over the screen from the Матия: into a snocube or out of it. */
  private cubeRipple(): void {
    const at = this.tmp.set(this.player.x, this.player.y + this.avatar.height * 0.5, this.player.z).project(this.engine.camera);
    this.engine.startRipple((at.x + 1) / 2, (at.y + 1) / 2, SNOCUBES.rippleS);
  }

  /** As far out as the void goes: the room is asked (again every few seconds) to let her down to Lowerspace. */
  private askLowerspace(): void {
    if (this.oob.distance < LOWERSPACE.transfer || this.pictureHeld) {
      this.lowerReachedAt = null;
      return;
    }
    const now = performance.now();
    // Not at once: first a while of the wildest lag out there.
    this.lowerReachedAt ??= now;
    if (now - this.lowerReachedAt < LOWERSPACE.transferHoldMs) return;
    if (this.lowerAskedAt !== null && now - this.lowerAskedAt < 3000) return;
    this.lowerAskedAt = now;
    this.session.client.requestLowerspace();
  }

  /** On the way down: the last frame hangs, and the Матия stands still. */
  holdPicture(): void {
    this.pictureHeld = true;
    this.setInputLocked(true);
  }

  /** Freezes the Матия and the room's triggers while a Blinkie's veil covers the screen. */
  setInputLocked(locked: boolean): void {
    this.inputLocked = locked;
    if (locked) this.stopWalking();
  }

  /** Moves the local Матия (interaction "move Матия", or tooling). */
  teleport(x: number, z: number, y?: number): void {
    const room = this.session.client.state.subspace.room;
    const p = nearestInside(room, x, z, MOVEMENT.radius);
    this.player.teleport(p.x, p.z);
    // Set up high: she comes out there and falls. With no height (or 0) she stands at once on what she
    // would have landed on from her own height: the floor, or what stands under the point (a raised floor).
    this.player.y = y !== undefined ? Math.min(Math.max(0, y), room.height) : groundAt(p.x, p.z, this.player.y, MOVEMENT.radius, this.objects.colliders()).y;
    this.player.vy = 0;
  }

  /** A rule did something to this player's Матия: sat it down, played an emote, froze it, turned the camera. */
  private ruleOnMatia(fx: Extract<Fx, { kind: 'pose' | 'emote' | 'freeze' | 'lookAt' }>): void {
    switch (fx.kind) {
      case 'pose':
        // Onto the seat, turned the asked way; the sit (a loop) ends when the player walks.
        this.stopWalking();
        this.teleport(fx.x, fx.z);
        this.player.sit(fx.y ?? 0, fx.over ?? null);
        this.detector.unsettle();
        if (fx.facing === 1 || fx.facing === -1) this.player.facing = fx.facing;
        this.afterFall = null;
        if (isEmoteId(fx.emote)) this.avatar.playEmote(fx.emote, true);
        break;
      case 'emote':
        if (fx.activity) this.ruleActivity = { kind: fx.activity, until: performance.now() + fx.seconds * 1000 };
        else if (isEmoteId(fx.emote)) this.ruleEmote(fx.emote);
        break;
      case 'freeze':
        this.stopWalking();
        this.frozenUntil = performance.now() + fx.seconds * 1000;
        break;
      case 'lookAt':
        this.cameraCtl.faceToward(fx.x - this.player.x, fx.z - this.player.z);
        break;
    }
  }

  emote(id: EmoteId): void {
    this.afterFall = null;
    this.avatar.playEmote(id);
  }

  /** A rule's emote waiting for the Матия to get down off a raised seat. */
  private afterFall: EmoteId | null = null;

  /** The emote key held down: its emote plays again as soon as it ends, until the key is let go. */
  private heldEmote: { slot: number; id: EmoteId } | null = null;

  /** Plays the held key's emote again when it has ended; let go (or something else took over), it stops. */
  private repeatHeldEmote(): void {
    const held = this.heldEmote;
    if (!held) return;
    const shown = this.avatar.emote;
    if (this.inputLocked || !this.keys.isDown(EMOTE_KEYS[held.slot]!) || (shown !== null && shown !== held.id)) this.heldEmote = null;
    else if (shown === null) this.avatar.playEmote(held.id);
  }

  /** A rule's emote ends any loop. Off a raised seat she first comes down: a fall would cut it short. */
  private ruleEmote(id: EmoteId): void {
    this.heldEmote = null;
    const seat = this.player.seat;
    if (seat && seat.y > 0 && id !== 'sitDown' && id !== 'lieDown') {
      this.player.seat = null;
      this.avatar.stopEmote();
      this.afterFall = id;
      return;
    }
    this.afterFall = null;
    this.avatar.playEmote(id, true);
  }

  private readonly busyCount = new Map<Activity, number>();

  /**
   * The interface tells that the player is busy with `kind` (writing in the guestbook, typing in
   * the chat…) until the returned function is called. Meanwhile their Матия plays its
   * temperament's loop for it, and everyone in the room sees it. The room editor counts by itself.
   */
  busy(kind: Activity): () => void {
    this.busyCount.set(kind, (this.busyCount.get(kind) ?? 0) + 1);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const n = (this.busyCount.get(kind) ?? 1) - 1;
      if (n > 0) this.busyCount.set(kind, n);
      else this.busyCount.delete(kind);
    };
  }

  /** What the Матия shows: typing wins over writing, writing over building, building over reading. */
  private currentActivity(): Activity | null {
    // A rule busied the Матия for a while.
    if (this.ruleActivity && performance.now() < this.ruleActivity.until) return this.ruleActivity.kind;
    const on = (kind: Activity) => this.busyCount.has(kind);
    if (on('type')) return 'type';
    if (on('write')) return 'write';
    if (this.stores.editor.get().active) return 'build';
    return on('read') ? 'read' : null;
  }

  // ── frame ───────────────────────────────────────────────────
  private tick(dt: number): void {
    // A Blinkie's pixelation spans two rooms, so each frame takes it from the shared transition.
    this.engine.mosaic = portalTransition.block;
    this.engine.wash = portalTransition.wash;
    this.handleKeys();
    const state = this.session.client.state;
    const room = this.lower ? LOWER_DIMS : state.subspace.room;
    const profile = resolveProfile(this.character);
    const cam = this.cameraCtl;
    if (this.keys.isDown('rotateLeft')) cam.rotateBy(CAMERA.keyYawSpeed * dt);
    if (this.keys.isDown('rotateRight')) cam.rotateBy(-CAMERA.keyYawSpeed * dt);

    const editing = this.stores.editor.get().active;
    // A menu or a question at the bottom of the screen holds the Матия where it stands.
    this.player.enabled = !editing && !this.inputLocked && this.session.client.prompt.get() === null && performance.now() >= this.frozenUntil && this.caughtAt === null;
    // In the editor the Матия stands still: the movement keys slide the camera instead.
    if (editing) {
      const kx = (this.keys.isDown('right') ? 1 : 0) - (this.keys.isDown('left') ? 1 : 0);
      const kz = (this.keys.isDown('up') ? 1 : 0) - (this.keys.isDown('down') ? 1 : 0);
      if (kx || kz) {
        cam.panKeys(kx, kz, dt);
        this.bump();
      }
    }
    this.updateTouchMove(dt, cam.viewYaw);
    const colliders = this.objects.colliders();
    this.snocubeCarry(cam.viewYaw);
    this.player.ceilingOpen = !this.lower && this.roomView.isRemoved('ceiling');
    this.player.update(dt, this.keys, cam.viewYaw, profile, room, colliders, this.avatar.height);
    // Out in the void it grows dark, grey and quiet, whatever the room's own light and music say.
    this.oob = this.lower ? this.lowerEnd() : IS_PAGES ? NO_OOB : oobLevel(this.player.x, this.player.z, room);
    this.askLowerspace();
    this.music.setDuck(this.oob.music);
    this.stores.voidLight.value = 1 - this.oob.dark;
    const ground = this.player.groundY;
    if (this.afterFall && this.player.grounded) {
      this.avatar.playEmote(this.afterFall, true);
      this.afterFall = null;
    }
    this.repeatHeldEmote();
    this.player.emote = this.avatar.emote;
    this.player.solo = this.avatar.soloEmote;
    // Sent along, so the others play it again too each time it ends (their copy runs a little behind).
    this.player.rep = this.heldEmote !== null && this.avatar.emote === this.heldEmote.id;
    const activity = this.currentActivity();
    this.player.activity = activity;
    this.avatar.setActivity(activity);
    if (this.player.speed > 0.05) this.bump();

    // The camera follows what the Матия stands on, not every hop of a jump — but it goes up with a flight.
    // Down in Lowerspace it goes up too with a snocube's carry and the fall after it.
    const aloft = this.player.mods.fly || (this.lower !== null && (this.player.carry !== null || this.player.y - ground > 2));
    cam.setFollowTarget(this.player.x, aloft ? this.player.y : ground, this.player.z);
    cam.setEye(this.player.x, this.player.y + this.avatar.height * FIRST_PERSON.eyeHeight, this.player.z);
    cam.update(dt);
    this.syncFirstPerson();
    this.applyPhotoCamera();
    // Inside the head the own figure (shadow included) would only fill the lens.
    const inHead = cam.firstPersonBlend > FIRST_PERSON.hideSelfAt;
    // On the group photo her place is taken by the photo's own figures.
    this.avatar.root.visible = !inHead && !this.photo;
    this.updateVoidFog(room);
    this.skyDome?.update(performance.now() / 1000, this.engine.camera, this.player);
    this.shades?.update(dt, this.engine.camera, cam.viewYaw, this.player.x, this.player.z, this.dread);
    if (this.lower) this.lowerChase(dt);
    this.fillInCubes();
    if (this.cubelets) {
      const p = this.player;
      this.snocubes?.setLoose(this.cubelets.update(dt, { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz }));
    }
    this.snocubes?.update(dt, performance.now() / 1000, this.engine.camera, this.tmp.set(this.player.x, this.player.y + this.avatar.height * 0.5, this.player.z), this.engine.renderer.getDrawingBufferSize(this.bufferSize), this.engine.renderer.getPixelRatio());

    // Root (and contact shadow) on the surface underfoot; the jump itself is the lift. On a rule's
    // seat, on the floor under it, as everyone else draws her: what hangs below the seat shows.
    const seat = this.player.seat;
    const under = seat ? Math.min(this.player.y, groundAt(this.player.x, this.player.z, this.player.y, MOVEMENT.radius, colliders).y) : ground;
    this.avatar.root.position.set(this.player.x, under, this.player.z);
    this.avatar.update(dt, {
      speed: this.player.speed,
      walkSpeed: MOVEMENT.walkSpeed * profile.walkSpeed,
      motion: this.player.motion,
      grounded: this.player.grounded,
      facing: this.player.facing,
      cameraYaw: cam.viewYaw,
      cameraPos: this.engine.camera.position,
      lift: this.player.y - under,
      ...(seat ? { seat: Math.max(0, this.player.y - under) } : {}),
    });
    this.remotes.update(dt, cam.viewYaw, (x, z, y) => groundAt(x, z, y, MOVEMENT.radius, colliders).y, this.engine.camera.position);
    if (this.giftView) {
      // In the editor it is out of the way (and can't be caught).
      this.giftView.mesh.visible = !this.stores.editor.get().active;
      this.giftView.update(dt, cam.viewYaw);
    }
    this.applyGlitch(dt);
    if (this.lower) this.lowerLag(dt);
    if (this.pictureHeld) this.engine.hold = true;
    this.markers.update(this.stores.editor.get().active && !this.markersHidden);
    this.updateGrid();
    this.objects.update(dt, this.engine.camera, (wall, part) => this.roomView.opacityOf(wall, part));
    this.orderDrawing();

    // Looking out of the eyes, nothing stands between the camera and the Матия: every wall stays.
    const targets = this.photo ? [this.tmp.set(this.photo.target.x, 0, this.photo.target.z)] : inHead ? [] : [this.tmp.set(this.player.x, ground, this.player.z)];
    // The editor's focus counts too, but only through surfaces seen from behind (see OcclusionFader).
    const focus = !inHead && cam.mode === 'editor' ? cam.focus.clone().setY(0) : null;
    this.fader.update(targets, this.avatar.height / 1.7, inHead, focus, cam.isometric && !this.photo);
    this.roomView.update(dt);
    this.updateAmbience(dt);
    this.loopClock += dt;
    if (this.loopClock > LOOP_EVERY_S) {
      this.loopClock = 0;
      this.loops.update(thingsAsShown(state.subspace.objects), room, this.player.x, this.player.z);
    }

    if (this.inputLocked) {
      // Veiled: nothing fires, and zones are looked at afresh once the veil lifts.
      this.detector.unsettle();
    } else if (!this.stores.editor.get().active) {
      for (const t of this.detector.update(state.subspace, this.player.x, this.player.z, this.player.touched, this.player.y)) {
        this.report(t.objectId, t.trigger, t.ruleId);
      }
      const held = this.heldItem();
      const usable = held ? this.detector.nearestUsable(state.subspace, this.player.x, this.player.z, held.name, this.player.y) : null;
      const near = usable ? null : this.detector.nearestInteractable(state.subspace, this.player.x, this.player.z, this.player.y);
      const goTo = near ? blinkieAction(near) : null;
      const target = goTo && !goTo.toMenu ? normalizeHandle(goTo.handle) : null;
      const hint = usable && held ? `${held.name || '…'} → ${usable.name}` : near ? (target ? `${near.name} → @${target}` : near.name) : null;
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

  /** Fog, light, lamps, particles and screen effects; the shake nudges the camera last of all. */
  private updateAmbience(dt: number): void {
    const cam = this.cameraCtl;
    const camera = this.engine.camera;
    const focus = this.tmp.copy(cam.focus).lerp(camera.position, cam.firstPersonBlend);
    // On the group photo time stands in the air: the snow hangs where it is.
    const frame = this.ambience.update(this.photo ? 0 : dt, {
      room: this.session.client.state.subspace.room,
      objects: this.session.client.state.subspace.objects,
      camera,
      focus,
      viewHeight: this.engine.renderer.getDrawingBufferSize(this.bufferSize).y,
      centre: (id, target) => this.objects.centerOf(id, target),
      mesh: (id) => this.objects.meshOf(id),
      // The void's darkening is as the eye sees it; the HUD's threshold counts in light.
      extraDark: 1 - Math.pow(1 - this.oob.dark, 2.2),
    });
    this.realShadows.update(this.ambience.shadowLamps);
    this.engine.vignette = frame.vignette;
    this.engine.flash = frame.flash;
    this.engine.flashColor.copy(frame.flashColor);
    this.sky.setDim(frame.skyDim);
    this.sky.update();
    camera.position.add(frame.shake);
  }

  /**
   * «Далёкие земли» on the leaving Матия's own screen: the picture tears and the room stretches in jerks
   * that come faster the further she goes; the Матии she sees twist out of shape and the interface melts,
   * now oozing, now jerking. Nothing of it is sent: the others see her as she is.
   */
  private applyGlitch(dt: number): void {
    const g = this.glitch;
    const w = this.oob.warp;
    if (w <= 0) {
      if (g.on) this.endGlitch();
      return;
    }
    g.on = true;
    const reduced = systemReducedMotion();
    const strength = Math.pow(w, OOB_GLITCH.curve);
    const k = reduced ? strength / 2 : strength;
    const jump = (span: number) => 1 + (Math.random() * 2 - 1) * span * k;
    // The last stretch: the wildest lag on top of everything.
    const wild = reduced ? this.oob.frenzy / 2 : this.oob.frenzy;
    this.lagSpikes(dt, wild);
    g.clock -= dt;
    if (g.clock <= 0) {
      const [slow, fast] = OOB_GLITCH.rate;
      g.clock = 1 / (reduced ? OOB_GLITCH.reducedRate : slow + (fast - slow) * strength + OOB_GLITCH.wildRate * wild);
      g.seed = Math.random() * 1000;
      const room = OOB_GLITCH.room * (1 + OOB_GLITCH.wildRoom * wild);
      g.room.set(jump(room), jump(room), jump(room));
    }
    this.engine.voidFx.warp = k + OOB_GLITCH.wildWarp * wild;
    this.engine.voidFx.seed = g.seed;
    this.roomView.group.scale.copy(g.room);
    this.objects.group.scale.copy(g.room);

    // The Матии break part by part, each on its own time: smudged as by a finger and sliced like broken data.
    // Her own body is kept out of the torn picture (Engine) so that what happens to her reads clearly.
    this.engine.voidFx.body.set(this.avatar.height * 0.35 + 0.25, this.avatar.height / 2 + 0.2);
    const figures: [string, SpriteCharacterRenderer][] = [['self', this.avatar], ...[...this.remotes.avatars].map(([id, a]): [string, SpriteCharacterRenderer] => [id, a.renderer])];
    const [s0, s1] = OOB_GLITCH.stroke;
    for (const [who, figure] of figures) {
      for (const part of BONE_ORDER) {
        const v = this.warpShape(`${who}:${part}`, dt, strength, PART_REST, () => {
          if (Math.random() > OOB_GLITCH.parts * k) return [...PART_REST];
          const angle = Math.random() * Math.PI * 2;
          const len = s0 + Math.random() * (s1 - s0);
          return [Math.random() < 0.5 ? 0 : 1, 0.2 + Math.random() * 0.6, 0.2 + Math.random() * 0.6, Math.cos(angle) * len, Math.sin(angle) * len - 0.2, (0.5 + Math.random() * 0.5) * k, 0.25 + Math.random() * 0.35];
        });
        figure.smudgePart(part, { cx: v[1]!, cy: v[2]!, dx: v[3]!, dy: v[4]!, amount: v[5]!, radius: v[6]!, slices: v[0]! * OOB_GLITCH.slices * k, seed: g.seed });
      }
    }
    g.figures = figures.map(([, f]) => f);

    // The interface melts: its pixels drip down in streaks, now oozing, now jerking.
    const melt = this.warpShape('melt', dt, strength, [0], () => [(0.4 + Math.random() * 0.6) * k]);
    // The streaks themselves shift only now and then, in a jerk: re-seeded every frame they would flicker.
    this.melt(melt[0]! * OOB_GLITCH.melt.drip * (1 + OOB_GLITCH.wildDrip * wild), Math.floor(performance.now() / OOB_GLITCH.melt.shiftMs));
  }

  /**
   * The interface's melting: an SVG displacement filter on each HUD panel (small boxes, never the whole
   * screen: a filter is drawn again every frame), its pixels pulled down in streaks by `drip` px.
   */
  private melt(drip: number, seed: number): void {
    const panels = document.querySelectorAll<HTMLElement>('.hud > *');
    if (drip < 0.5) {
      for (const el of panels) el.style.filter = '';
      return;
    }
    let svg = document.getElementById('void-melt-svg');
    if (!svg) {
      // Streaky noise (fine across, long up and down), its green squeezed into the lower half so every pixel
      // takes its colour from above: the picture runs down.
      const streak = (1 / OOB_GLITCH.melt.streak).toFixed(3);
      const ns = 'http://www.w3.org/2000/svg';
      const make = (tag: string, attrs: Record<string, string>, parent: Element) => {
        const el = document.createElementNS(ns, tag);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
        parent.appendChild(el);
        return el;
      };
      svg = document.createElementNS(ns, 'svg') as unknown as HTMLElement;
      svg.id = 'void-melt-svg';
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
      const filter = make('filter', { id: 'void-melt', x: '-5%', y: '-5%', width: '110%', height: '160%', 'color-interpolation-filters': 'sRGB' }, svg);
      make('feTurbulence', { type: 'fractalNoise', baseFrequency: `${streak} 0.004`, numOctaves: '2', seed: '1', result: 'noise' }, filter);
      const down = make('feComponentTransfer', { in: 'noise', result: 'down' }, filter);
      make('feFuncR', { type: 'linear', slope: '0.2', intercept: '0.4' }, down);
      make('feFuncG', { type: 'linear', slope: '0.5', intercept: '0' }, down);
      make('feDisplacementMap', { in: 'SourceGraphic', in2: 'down', scale: '0', xChannelSelector: 'R', yChannelSelector: 'G' }, filter);
      document.body.appendChild(svg);
    }
    const map = svg.querySelector('feDisplacementMap');
    const noise = svg.querySelector('feTurbulence');
    const scale = String(Math.round(drip * 2));
    if (map && map.getAttribute('scale') !== scale) map.setAttribute('scale', scale);
    const s = String(Math.floor(seed) % 97);
    if (noise && noise.getAttribute('seed') !== s) noise.setAttribute('seed', s);
    for (const el of panels) if (el.style.filter !== 'url("#void-melt")') el.style.filter = 'url("#void-melt")';
  }

  /**
   * The last stretch's lag: the picture hangs for a moment while the world goes on, and now and then she is
   * snapped back to where she was a moment ago, like a bad connection. Both come more often the closer she
   * is to being taken. The invisible wall stays: being snapped back never lets her past it.
   */
  private lagSpikes(dt: number, wild: number): void {
    const g = this.glitch;
    const now = performance.now();
    g.trail.push({ t: now, x: this.player.x, z: this.player.z });
    while (g.trail.length > 0 && now - g.trail[0]!.t > OOB_GLITCH.rubberBandMs[1] + 200) g.trail.shift();
    if (wild <= 0) {
      this.engine.hold = false;
      return;
    }
    if (now >= g.holdUntil) {
      this.engine.hold = false;
      if (Math.random() < OOB_GLITCH.hangs * wild * dt) {
        const [a, b] = OOB_GLITCH.hangMs;
        g.holdUntil = now + a + Math.random() * (b - a) * wild;
        this.engine.hold = true;
      }
    }
    if (Math.random() < OOB_GLITCH.rubberBand * wild * dt) {
      const [a, b] = OOB_GLITCH.rubberBandMs;
      const back = a + Math.random() * (b - a);
      const then = g.trail.find((p) => now - p.t <= back);
      if (then) this.player.teleport(then.x, then.z);
    }
  }

  /** One thing's twist: it moves towards a new shape every so often, now in a jerk, now oozing into it. */
  private warpShape(key: unknown, dt: number, w: number, rest: readonly number[], next: () => number[]): number[] {
    let s = this.glitch.shapes.get(key);
    if (!s) {
      s = { now: [...rest], to: [...rest], wait: 0, snap: false };
      this.glitch.shapes.set(key, s);
    }
    s.wait -= dt;
    if (s.wait <= 0) {
      const [a, b] = OOB_GLITCH.shapeEvery;
      s.wait = (a + Math.random() * (b - a)) / (0.5 + w);
      s.to = next();
      s.snap = Math.random() < OOB_GLITCH.snap;
    }
    const t = s.snap ? 1 : 1 - Math.exp(-OOB_GLITCH.ease * dt);
    s.now = s.now.map((v, i) => v + (s.to[i]! - v) * t);
    return s.now;
  }

  /**
   * Lowerspace's sound on the server's clock, and its very end: in the last half second of the silence
   * the picture cracks (the wildest of the void's breaking) before the server shows her out.
   */
  private lowerEnd(): OobLevel {
    const now = this.session.client.authorityNow();
    this.lowerSound?.update(now);
    const { crack } = lowerTimeline(this.lower!.since, this.lower!.walkMs);
    this.dread = lowerDread(this.lower!.since, this.lower!.walkMs, now);
    // Caught by a runner: the picture tears at once, and when the crack has had its time the server shows her out.
    if (this.caughtAt !== null) {
      if (!this.caughtSent && now >= this.caughtAt + LOWERSPACE.crackMs) {
        this.caughtSent = true;
        this.session.client.lowerCaught();
      }
      return { ...NO_OOB, warp: 1 };
    }
    // The picture tears at its fullest; no hangs or steps back: she is already standing still in the silence.
    return now >= crack ? { ...NO_OOB, warp: 1 } : NO_OOB;
  }

  /** How bad the stay is now (DREAD), worked out each frame in `lowerEnd`. */
  private dread: DreadStop = DREAD.start;
  /** Where she stands and for how long (s): a minute still brings the runners. */
  private readonly stand = { x: 0, z: 0, clock: 0 };
  /** When a runner caught her (authority clock, ms), and whether the server has been told. */
  private caughtAt: number | null = null;
  private caughtSent = false;

  /**
   * D73: standing still for CHASERS.standS brings black runners from out of sight, straight at her; the
   * one that catches her ends the stay (no «Тьма»). None come, and none stay, once the box has played out:
   * its silence and ending are not to be broken.
   */
  private lowerChase(dt: number): void {
    const shades = this.shades;
    if (!shades || this.caughtAt !== null) return;
    const now = this.session.client.authorityNow();
    const s = this.stand;
    if (now >= lowerTimeline(this.lower!.since, this.lower!.walkMs).silence) {
      shades.clearChasers();
      s.clock = 0;
      return;
    }
    if (shades.caught) {
      this.caughtAt = now;
      return;
    }
    const p = this.player;
    if (shades.chasing || Math.hypot(p.x - s.x, p.z - s.z) > CHASERS.moved) {
      s.x = p.x;
      s.z = p.z;
      s.clock = 0;
      return;
    }
    s.clock += dt;
    if (s.clock >= CHASERS.standS) {
      s.clock = 0;
      shades.releaseChasers(p.x, p.z, this.engine.camera);
    }
  }

  /**
   * «Далёкие земли» in Lowerspace itself: every 30-60 s one thing in sight breaks for a moment, on this
   * screen only: a piece of the sky tears, a Матия (her own too) or a far figure is smudged and sliced,
   * a snocube stretches and slips. Never while the end's crack is on (that one is the whole picture).
   */
  private lowerLag(dt: number): void {
    const l = this.lag;
    const pick = (r: readonly [number, number]) => r[0] + Math.random() * (r[1] - r[0]);
    if (this.oob.warp > 0) return this.mendLag();
    if (!l.on) {
      l.idle += dt;
      const every = this.dread.lagEvery;
      if (l.idle < every[0] + l.frac * (every[1] - every[0])) return;
      l.idle = 0;
      l.frac = Math.random();
      const target = this.lagTarget();
      if (!target) return;
      Object.assign(l, { on: true, left: pick(this.dread.lagLength), jerk: 0, target });
    }
    l.left -= dt;
    if (l.left <= 0) return this.mendLag();
    const reduced = systemReducedMotion();
    const k = reduced ? 0.5 : 1;
    l.jerk -= dt;
    if (l.jerk > 0) return;
    l.jerk = pick(LOWER_LAG.jerk) * (reduced ? 2 : 1);
    const t = l.target!;
    const seed = Math.random() * 1000;
    if (t.kind === 'figure') {
      for (const part of BONE_ORDER) {
        if (Math.random() > 0.8) {
          t.figure.smudgePart(part, null);
          continue;
        }
        const angle = Math.random() * Math.PI * 2;
        const len = 0.25 + Math.random() * 0.65;
        t.figure.smudgePart(part, { cx: 0.2 + Math.random() * 0.6, cy: 0.2 + Math.random() * 0.6, dx: Math.cos(angle) * len, dy: Math.sin(angle) * len - 0.2, amount: (0.5 + Math.random() * 0.5) * LOWER_LAG.smear * k, radius: 0.25 + Math.random() * 0.35, slices: (Math.random() < 0.5 ? 0 : 1) * OOB_GLITCH.slices * k, seed });
      }
    } else if (t.kind === 'cube') {
      const j = () => 1 + (Math.random() * 2 - 1) * LOWER_LAG.stretch * k;
      const m = () => (Math.random() * 2 - 1) * LOWER_LAG.slip * k;
      this.snocubes?.distort(t.id, new THREE.Vector3(j(), j(), j()), new THREE.Vector3(m(), m() * 0.5, m()));
    } else {
      this.engine.voidFx.warp = LOWER_LAG.sky * k;
      this.engine.voidFx.seed = seed;
    }
  }

  /** What breaks this time: one of the things in sight, or a piece of the sky. */
  private lagTarget(): { kind: 'figure'; figure: SpriteCharacterRenderer } | { kind: 'cube'; id: string } | { kind: 'sky' } | null {
    const cam = this.engine.camera;
    cam.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const near = (p: THREE.Vector3) => Math.hypot(p.x - this.player.x, p.z - this.player.z) < LOWER_LAG.near;
    const seen = (f: SpriteCharacterRenderer) => frustum.intersectsSphere(new THREE.Sphere(f.root.position.clone().setY(f.root.position.y + f.height / 2), f.height / 2));
    const all: (() => ReturnType<GameSession['lagTarget']>)[] = [() => ({ kind: 'sky' }), () => ({ kind: 'figure', figure: this.avatar })];
    for (const a of this.remotes.avatars.values()) if (near(a.renderer.root.position) && seen(a.renderer)) all.push(() => ({ kind: 'figure', figure: a.renderer }));
    for (const f of this.shades?.figures ?? []) if (seen(f)) all.push(() => ({ kind: 'figure', figure: f }));
    for (const c of this.snocubes?.cubes ?? []) {
      const at = new THREE.Vector3(c.x, c.y, c.z);
      if (near(at) && frustum.intersectsSphere(new THREE.Sphere(at, Math.max(c.w, c.h, c.d) / 2))) all.push(() => ({ kind: 'cube', id: c.id }));
    }
    const target = all[Math.floor(Math.random() * all.length)]!();
    if (target?.kind === 'sky') {
      // A piece of the screen; only the sky in it tears (the camera looks down: the sky may be anywhere).
      const w = LOWER_LAG.skyPiece.w[0] + Math.random() * (LOWER_LAG.skyPiece.w[1] - LOWER_LAG.skyPiece.w[0]);
      const h = LOWER_LAG.skyPiece.h[0] + Math.random() * (LOWER_LAG.skyPiece.h[1] - LOWER_LAG.skyPiece.h[0]);
      const x = Math.random() * (1 - w);
      const y = Math.random() * (1 - h);
      this.engine.voidFx.rect.set(x, y, x + w, y + h);
      this.engine.voidFx.sky = true;
    }
    return target;
  }

  /** The lag is over: the thing is whole again. */
  private mendLag(): void {
    const l = this.lag;
    if (!l.on) return;
    const t = l.target;
    if (t?.kind === 'figure') for (const part of BONE_ORDER) t.figure.smudgePart(part, null);
    if (t?.kind === 'cube') this.snocubes?.distort(null);
    if (t?.kind === 'sky') {
      if (this.oob.warp <= 0) this.engine.voidFx.warp = 0;
      this.engine.voidFx.rect.set(0, 0, 1, 1);
      this.engine.voidFx.sky = false;
    }
    Object.assign(l, { on: false, target: null });
  }
  private readonly lag = {
    on: false,
    idle: 0,
    frac: Math.random(),
    left: 0,
    jerk: 0,
    target: null as ReturnType<GameSession['lagTarget']>,
  };

  /** Back from the broken space: everything drawn as it is again. */
  private endGlitch(): void {
    const g = this.glitch;
    g.on = false;
    g.clock = 0;
    g.shapes.clear();
    g.room.set(1, 1, 1);
    this.engine.voidFx.warp = 0;
    for (const f of g.figures) for (const part of BONE_ORDER) f.smudgePart(part, null);
    g.figures = [];
    this.roomView.group.scale.set(1, 1, 1);
    this.objects.group.scale.set(1, 1, 1);
    this.melt(0, 0);
    this.engine.hold = false;
    g.trail = [];
  }
  private readonly glitch = { on: false, clock: 0, seed: 0, holdUntil: 0, trail: [] as { t: number; x: number; z: number }[], room: new THREE.Vector3(1, 1, 1), figures: [] as SpriteCharacterRenderer[], shapes: new Map<unknown, { now: number[]; to: number[]; wait: number; snap: boolean }>() };

  /** The void's dark fog round the Матия (see Engine.voidFx): thick close by her, the far room still lit. */
  private updateVoidFog(room: RoomDimensions): void {
    const v = this.engine.voidFx;
    const o = this.oob;
    v.dark = o.dark;
    v.saturation = o.saturation;
    v.clear = o.fogClear;
    v.soft = o.fogSoft;
    v.roomLight = o.roomLight;
    v.centre.set(this.player.x, this.player.y + this.avatar.height / 2, this.player.z);
    // Only the height counts there now: the floor plan comes from roomMask.
    v.room.set(room.width / 2, room.height, room.depth / 2);
    // A figure far off has just gone: the camera blinks, the whole picture black for a moment.
    if (this.shades?.blinking) {
      v.dark = 1;
      v.clear = 0;
      v.soft = 0.001;
      v.roomLight = 0;
    }
  }

  /** Tells the HUD and the mouse when the camera steps into the eyes or back out. */
  private syncFirstPerson(): void {
    const on = this.cameraCtl.firstPerson;
    if (on === this.stores.firstPerson.get()) return;
    carryFirstPerson = on;
    this.pointer.setLookMode(on && !touchUI.get());
    this.stores.firstPerson.set(on);
  }

  /**
   * Farther things draw first, Матии and standing objects in one list, each in its own slot of
   * render orders between the solid room (-1, then objects lying on surfaces at 0) and the faded
   * walls (10): a see-through object in front of a Матия then blends over it, and each Матия draws
   * as one whole figure.
   */
  private orderDrawing(): void {
    const cam = this.engine.camera.position;
    const items = this.drawItems;
    items.length = 0;
    const objectDist = this.drawObjectDist;
    objectDist.clear();
    for (const v of this.objects.drawables()) {
      if (!(v instanceof SpatialObjectView)) continue;
      // Where it was drawn the frame before: a frame late is nothing for an order, and asking for the
      // world position now worked every parent's matrix out again, for each object, every frame.
      const e = v.mesh.matrixWorld.elements;
      const dist = (e[12]! - cam.x) ** 2 + (e[13]! - cam.y) ** 2 + (e[14]! - cam.z) ** 2;
      objectDist.set(v.id, dist);
      items.push({ dist, set: (start, width) => v.setDrawOrder(start, width), glass: v.seeThrough ? v : undefined, view: v });
    }
    // A Матия sitting on an object (a rule's seat) draws right after it, whatever is nearer the camera.
    const seated = (dist: number, over: string | null | undefined) => {
      const under = over ? objectDist.get(over) : undefined;
      return under === undefined ? dist : Math.min(dist, under - 1e-6);
    };
    const seats = this.drawSeats;
    seats.clear();
    if (this.player.seat?.over) seats.add(this.player.seat.over);
    items.push({ dist: seated(this.avatar.root.position.distanceToSquared(cam), this.player.seat?.over), set: (start, width) => this.avatar.setDrawOrder(start, width), feet: this.avatar.root.position, figure: this.avatar, behind: false, seatOf: this.player.seat?.over ?? undefined });
    for (const a of this.remotes.avatars.values()) {
      const r = a.renderer;
      const over = a.buffer.latest?.over;
      if (over) seats.add(over);
      items.push({ dist: seated(r.root.position.distanceToSquared(cam), over), set: (start, width) => r.setDrawOrder(start, width), feet: r.root.position, figure: r, behind: false, seatOf: over ?? undefined });
    }
    // The group photo's Матии are ordered like the players.
    for (const r of this.photoFigures) items.push({ dist: r.root.position.distanceToSquared(cam), set: (start, width) => r.setDrawOrder(start, width), feet: r.root.position, figure: r, behind: false });
    // The New Year gift too: left at order 0 it shared it with the pictures lying on the floor, and
    // where one of them drew after it its soft edge kept the picture off and showed a white rim.
    const gift = this.giftView;
    if (gift) items.push({ dist: gift.mesh.getWorldPosition(this.drawPoint).distanceToSquared(cam), set: (start, width) => (gift.mesh.renderOrder = start + width / 2) });
    for (const v of this.objects.drawables()) if (v instanceof SpatialObjectView) v.setUnderSeat(seats.has(v.id));
    // Nothing moved since the last frame (the camera, the Матии, the objects, which of them are
    // see-through): the order is the same, and what was set then still holds.
    if (this.sameOrderAsBefore(items)) return;
    // A big see-through picture (water, a glass floor or pane) against a Матия over or behind it: its
    // middle may be anywhere, so the side of its plane decides. The camera's side draws after it.
    for (const g of items) {
      if (!g.glass) continue;
      // The picture's own axes in the world (its matrix columns): a Матия well off its edges is
      // neither over nor behind it, found without turning the matrix round for every pair.
      const ge = g.glass.mesh.matrixWorld.elements;
      const sx = Math.hypot(ge[0]!, ge[1]!, ge[2]!) || 1;
      const sy = Math.hypot(ge[4]!, ge[5]!, ge[6]!) || 1;
      for (const f of items) {
        if (!f.feet) continue;
        const dx = f.feet.x - ge[12]!, dy = f.feet.y - ge[13]!, dz = f.feet.z - ge[14]!;
        const u = Math.abs(dx * ge[0]! + dy * ge[1]! + dz * ge[2]!) / sx;
        const w = Math.abs(dx * ge[4]! + dy * ge[5]! + dz * ge[6]!) / sy;
        if (u > 2 * sx + GLASS_MARGIN || w > 2 * sy + GLASS_MARGIN) continue;
        let side = g.glass.sideOf(f.feet, cam, GLASS_MARGIN);
        // Hardly under it (a soft picture laid a little over the floor she stands on): over it.
        const plane = side < 0 ? g.glass.planeOf(cam, this.glassPlane) : null;
        if (plane && -plane.distanceToPoint(f.feet) < GLASS_SHALLOW) side = 1;
        if (side > 0 && f.dist >= g.dist) f.dist = g.dist - 1e-6;
        else if (side < 0 && plane) {
          f.behind = true;
          // Only what of her lies beyond its plane goes under it (her feet in water, not her hair).
          f.glassPlane = (f.glassPlane ?? new THREE.Plane()).copy(plane);
          if (g.dist >= f.dist) g.dist = f.dist - 1e-6;
        }
      }
    }
    for (const f of items) if (f.figure) f.figure.setBehindGlass(f.behind && f.glassPlane ? f.glassPlane : null);
    // A seat and its sitters go together, at the nearest of them (a sitter brought over a soft floor
    // picture brings her seat along, or the picture is painted over the seat, which writes no depth),
    // and the seat's depth right after them.
    for (const id of seats) {
      const seat = items.find((i) => i.view?.id === id);
      if (!seat?.view) continue;
      let d = seat.dist;
      for (const f of items) if (f.seatOf === id) d = Math.min(d, f.dist);
      seat.dist = d;
      for (const f of items) if (f.seatOf === id) f.dist = d - 1e-6;
      const view = seat.view;
      items.push({ dist: d - 2e-6, set: (start, width) => view.setSeatDepthOrder(start + width / 2) });
    }
    items.sort((a, b) => b.dist - a.dist);
    const width = DRAW_SLOTS.span / Math.max(1, items.length);
    items.forEach((item, i) => item.set(DRAW_SLOTS.start + i * width, width));
  }
  private readonly drawItems: { dist: number; set(start: number, width: number): void; glass?: SpatialObjectView; view?: SpatialObjectView; feet?: THREE.Vector3; figure?: SpriteCharacterRenderer; behind?: boolean; glassPlane?: THREE.Plane; seatOf?: string }[] = [];
  private readonly glassPlane = new THREE.Plane();
  private readonly drawObjectDist = new Map<string, number>();
  /** What the last order was worked out from: each item's distance, glass and feet, in list order. */
  private drawSeen: number[] = [];
  private drawNow: number[] = [];

  /** Whether the items stand exactly as they stood when the order was last worked out (then it is kept). */
  private sameOrderAsBefore(items: readonly { dist: number; glass?: unknown; feet?: THREE.Vector3 }[]): boolean {
    const now = this.drawNow;
    now.length = 0;
    for (const it of items) {
      now.push(it.dist, it.glass ? 1 : 0);
      if (it.feet) now.push(it.feet.x, it.feet.y, it.feet.z);
    }
    const seen = this.drawSeen;
    const same = seen.length === now.length && now.every((v, i) => v === seen[i]);
    this.drawNow = seen;
    this.drawSeen = now;
    return same;
  }
  private readonly drawSeats = new Set<string>();
  private readonly drawPoint = new THREE.Vector3();

  /** Throttled: at most NET.moveSendHz, and only when something changed. */
  private sendMovement(dt: number): void {
    this.sendAccumulator += dt;
    if (this.sendAccumulator < 1 / NET.moveSendHz) return;
    this.sendAccumulator = 0;
    this.flushMovement();
  }

  /**
   * Sends where the Матия is right now, if that is news. Before a click, E or a zone is reported:
   * the authority checks it against the last position it heard, and after a jump (a teleport, a
   * Blinkie's arrival) the throttled one may still be the old spot.
   */
  private flushMovement(): void {
    const snap = this.player.snapshot();
    const key = JSON.stringify(snap);
    if (key === this.lastSent) return;
    this.lastSent = key;
    this.session.client.sendMove(snap);
  }

  /** Reports a trigger to the authority, right after the position it will be checked against. */
  private report(objectId: string, trigger: PlayerTrigger, ruleId?: string): void {
    this.flushMovement();
    this.session.client.interact(objectId, trigger, ruleId);
  }

  private project(p: THREE.Vector3, key: string): void {
    const v = p.clone().project(this.engine.camera);
    const canvas = this.engine.canvas;
    const visible = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2;
    this.stores.anchors.set(key, ((v.x + 1) / 2) * canvas.clientWidth, ((1 - v.y) / 2) * canvas.clientHeight, visible);
  }

  /**
   * The point `h` above a figure's feet, for its name and speech: straight up, or seen «сверху» leaning
   * back with the picture (billboardLean), so the name stays over the head.
   */
  private overHead(x: number, y: number, z: number, h: number): THREE.Vector3 {
    const lean = billboardLean.value;
    const yaw = this.cameraCtl.viewYaw;
    const back = Math.sin(lean) * h;
    return new THREE.Vector3(x - Math.sin(yaw) * back, y + Math.cos(lean) * h, z - Math.cos(yaw) * back);
  }
  private updateAnchors(): void {
    for (const id of this.stores.tracked) {
      if (this.objects.centerOf(id, this.tmp)) this.project(this.tmp, `obj:${id}`);
      else this.stores.anchors.set(`obj:${id}`, 0, 0, false);
    }
    const selfId = this.session.client.selfId;
    this.project(this.overHead(this.player.x, this.player.y, this.player.z, this.avatar.labelHeight + LABEL_LIFT), `player:${selfId}`);
    // Your own name and speech bubble would hang right in front of your eyes.
    const selfHidden = !this.avatar.root.visible;
    if (selfHidden) this.stores.anchors.set(`player:${selfId}`, 0, 0, false);
    for (const a of this.remotes.avatars.values()) {
      const r = a.renderer.root.position;
      this.project(this.overHead(r.x, r.y, r.z, a.renderer.labelHeight + LABEL_LIFT), `player:${a.info.id}`);
    }
    for (const n of this.stores.npcNames.get()) {
      if (this.objects.npcHead(n.id, this.tmp)) this.project(this.tmp.setY(this.tmp.y + LABEL_LIFT), `npc:${n.id}`);
      else this.stores.anchors.set(`npc:${n.id}`, 0, 0, false);
    }
    for (const b of this.stores.bubbles.get()) {
      if (b.anchor.startsWith('chat:')) {
        // Above the name label of whoever said it.
        const id = b.anchor.slice('chat:'.length);
        if (id === selfId) {
          if (selfHidden) this.stores.anchors.set(b.anchor, 0, 0, false);
          else this.project(this.overHead(this.player.x, this.player.y, this.player.z, this.avatar.labelHeight + CHAT_LIFT), b.anchor);
        }
        const a = this.remotes.avatars.get(id);
        if (a) {
          const r = a.renderer.root.position;
          this.project(this.overHead(r.x, r.y, r.z, a.renderer.labelHeight + CHAT_LIFT), b.anchor);
        }
        continue;
      }
      if (b.point) {
        this.project(new THREE.Vector3(b.point.x, b.point.y, b.point.z), b.anchor);
        continue;
      }
      const id = b.anchor.slice('object:'.length);
      if (this.objects.topOf(id, this.tmp)) this.project(this.tmp.clone().setY(this.tmp.y + 0.1), b.anchor);
    }
  }

  // ── screenshots ─────────────────────────────────────────────
  /** The size a screenshot at `scale` comes out at on this screen. */
  screenshotSize(scale: ShotScale): { width: number; height: number; limited: boolean } {
    const c = this.engine.canvas;
    return shotSize(Math.max(1, c.clientWidth), Math.max(1, c.clientHeight), window.devicePixelRatio || 1, scale, this.engine.renderer.capabilities.maxTextureSize);
  }

  /**
   * The current frame as a picture file, drawn again on this device at the chosen size (nothing
   * leaves the browser). The walk ring and editor markers stay out of it.
   */
  async screenshot(opts: ShotOptions): Promise<Blob> {
    const { width, height } = this.screenshotSize(opts.scale);
    return canvasToBlob(this.captureFrame(width, height, opts.labels, opts.hideMatias, undefined, opts.blur ?? 0), opts.format);
  }

  /** The size a GIF of `height` comes out at on this screen. */
  gifSize(height: GifHeight): { width: number; height: number } {
    const c = this.engine.canvas;
    return gifSize(Math.max(1, c.clientWidth), Math.max(1, c.clientHeight), window.devicePixelRatio || 1, height);
  }

  /**
   * Records a GIF of the next `seconds` while the game goes on (walk, chat, emote meanwhile).
   * Frames are drawn on this device and encoded in a worker; `stop` ends it early and still
   * delivers what was recorded. `onProgress` gets the seconds recorded so far.
   */
  recordGif(opts: GifOptions, onProgress: (seconds: number) => void): { done: Promise<Blob>; stop(): void } {
    const { width, height } = this.gifSize(opts.height);
    const worker = new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' });
    const post = (m: GifWorkerIn, transfer: Transferable[] = []) => worker.postMessage(m, transfer);
    post({ type: 'start', width, height });
    const canvas = document.createElement('canvas');
    const step = GIF_FRAME_MS / 1000;
    let elapsed = 0;
    let frames = 0;
    let nextAt = 0;
    let lastAt = 0;
    let off: (() => void) | null = null;
    let finish!: () => void;
    const done = new Promise<Blob>((resolve, reject) => {
      let watchdog = 0;
      worker.onmessage = (e: MessageEvent<Uint8Array>) => {
        clearTimeout(watchdog);
        worker.terminate();
        resolve(new Blob([e.data as Uint8Array<ArrayBuffer>], { type: 'image/gif' }));
      };
      worker.onerror = () => {
        worker.terminate();
        off?.();
        reject(new Error('gif worker failed'));
      };
      finish = () => {
        if (!off) return;
        off();
        off = null;
        if (!frames) grab();
        post({ type: 'finish', at: Math.max(elapsed, lastAt + step) * 1000 });
        // A worker that never loaded says nothing at all in some browsers.
        watchdog = window.setTimeout(() => {
          worker.terminate();
          reject(new Error('gif worker silent'));
        }, GIF_ENCODE_TIMEOUT_MS);
      };
    });
    const grab = () => {
      const ctx = this.captureFrame(width, height, opts.labels, opts.hideMatias, canvas, opts.blur ?? 0).getContext('2d');
      if (!ctx) return;
      const data = ctx.getImageData(0, 0, width, height).data.buffer;
      post({ type: 'frame', data, at: elapsed * 1000 }, [data]);
      lastAt = elapsed;
      frames++;
    };
    // Runs after the game's own update each frame, so every GIF frame is a finished game frame.
    off = this.engine.add((dt) => {
      elapsed += dt;
      if (elapsed >= nextAt) {
        grab();
        // On time when the game keeps up; after a slow frame, the next one a whole step later.
        nextAt = Math.max(nextAt + step, elapsed + step / 2);
      }
      onProgress(Math.min(opts.seconds, elapsed));
      if (elapsed >= opts.seconds) finish();
    });
    return { done, stop: () => finish() };
  }

  /**
   * Draws the current frame at `width`×`height` (+ names and bubbles) into a canvas. With
   * `hideMatias` every Матия — yours and everyone else's — stays out, with their names and chat.
   */
  private captureFrame(width: number, height: number, labels: boolean, hideMatias: boolean, into?: HTMLCanvasElement, blur = 0): HTMLCanvasElement {
    // «Размытие»: in focus where your Матия stands (her middle), measured from the eye.
    const focus = this.avatar.root.getWorldPosition(this.tmp).add(this.tmpUp.set(0, 0.6, 0)).distanceTo(this.engine.camera.position);
    const selfShown = this.avatar.root.visible;
    const walkShown = this.walkMarker.visible;
    const markersShown = this.markers.group.visible;
    const gridShown = this.grid.group.visible;
    const others = [...this.remotes.avatars.values()].map((a) => [a.renderer.root, a.renderer.root.visible] as const);
    if (hideMatias) {
      this.avatar.root.visible = false;
      for (const [root] of others) root.visible = false;
    }
    this.walkMarker.visible = false;
    this.markers.group.visible = false;
    this.grid.group.visible = false;
    this.ambience.sizeParticlesFor(height, this.engine.camera);
    let canvas: HTMLCanvasElement;
    try {
      canvas = this.engine.capture(width, height, into, { amount: blur, focus });
    } finally {
      this.avatar.root.visible = selfShown;
      for (const [root, shown] of others) root.visible = shown;
      this.walkMarker.visible = walkShown;
      this.markers.group.visible = markersShown;
      this.grid.group.visible = gridShown;
    }
    if (labels) drawLabels(canvas, this.shotLabels(hideMatias, !selfShown), width / Math.max(1, this.engine.canvas.clientWidth));
    return canvas;
  }

  /**
   * Names and speech bubbles where they stand on the screen right now: without every Матия's
   * (`skipMatias`), or without your own (`skipSelf`: you aren't seen, e.g. in first person).
   */
  private shotLabels(skipMatias: boolean, skipSelf: boolean): ShotLabel[] {
    const selfId = this.session.client.selfId;
    const anchors = this.stores.anchors.points;
    const out: ShotLabel[] = [];
    for (const p of this.stores.players.get()) {
      const a = anchors.get(`player:${p.id}`);
      if (a?.visible && !skipMatias && !(skipSelf && p.id === selfId)) out.push({ kind: 'name', x: a.x, y: a.y, text: p.name });
    }
    for (const n of this.stores.npcNames.get()) {
      const a = anchors.get(`npc:${n.id}`);
      if (a?.visible) out.push({ kind: 'name', x: a.x, y: a.y, text: n.name, muted: true });
    }
    for (const b of this.stores.bubbles.get()) {
      const a = anchors.get(b.anchor);
      const chat = b.anchor.startsWith('chat:');
      if (a?.visible && !(chat && skipMatias) && !(skipSelf && b.anchor === `chat:${selfId}`)) out.push({ kind: 'bubble', x: a.x, y: a.y, text: b.text });
    }
    return out;
  }

  // ── the New Year group photo (src/ui/photo) ─────────────────
  /**
   * The photo's view: the author's fixed camera (`fixed`), or the free editor camera while the
   * admin chooses it (`free`); null = the game as usual. Either way her own figure is hidden and she
   * stays where she is.
   */
  private photo: { fixed: boolean; pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  private readonly photoFigures = new Set<SpriteCharacterRenderer>();

  setPhotoView(view: { pos: { x: number; y: number; z: number }; target: { x: number; y: number; z: number }; fov: number } | 'free' | null): void {
    if (view === null) {
      this.photo = null;
      this.inputLocked = false;
      return;
    }
    this.inputLocked = true;
    if (view === 'free') {
      const c = this.engine.camera;
      const dir = c.getWorldDirection(new THREE.Vector3());
      this.photo = { fixed: false, pos: c.position.clone(), target: c.position.clone().addScaledVector(dir, 6), fov: c.fov };
      if (this.cameraCtl.mode !== 'editor') this.cameraCtl.enterEditor({ x: 0, z: 0 });
      return;
    }
    this.photo = { fixed: true, pos: new THREE.Vector3(view.pos.x, view.pos.y, view.pos.z), target: new THREE.Vector3(view.target.x, view.target.y, view.target.z), fov: view.fov };
    this.applyPhotoCamera();
  }

  /** Where the camera looks now (for «Запомнить» while choosing it): eye, a point ahead, the field of view. */
  photoCameraNow(): { pos: { x: number; y: number; z: number }; target: { x: number; y: number; z: number }; fov: number } {
    const c = this.engine.camera;
    const t = c.position.clone().addScaledVector(c.getWorldDirection(new THREE.Vector3()), 6);
    return { pos: { x: c.position.x, y: c.position.y, z: c.position.z }, target: { x: t.x, y: t.y, z: t.z }, fov: c.fov };
  }

  private applyPhotoCamera(): void {
    const p = this.photo;
    if (!p) return;
    const c = this.engine.camera;
    if (!p.fixed) {
      // choosing: the editor camera moves, the figures turn to it
      p.pos.copy(c.position);
      p.target.copy(c.position).addScaledVector(c.getWorldDirection(this.tmpUp), 6);
      return;
    }
    c.position.copy(p.pos);
    c.up.set(0, 1, 0);
    c.lookAt(p.target);
    // The photo's own lens, whatever the room's camera: a flat view's far-off near plane would cut the
    // whole room away, and its figures lying back («сверху») stand up again.
    billboardLean.value = 0;
    if (Math.abs(c.fov - p.fov) > 1e-3 || c.near !== CAMERA.near || c.far !== this.cameraCtl.baseFar) {
      c.fov = p.fov;
      c.near = CAMERA.near;
      c.far = this.cameraCtl.baseFar;
      c.updateProjectionMatrix();
    }
  }

  /** The angle billboards turn to on the photo (like the orbit's yaw). */
  get photoYaw(): number {
    const p = this.photo;
    if (!p) return this.cameraCtl.viewYaw;
    return Math.atan2(p.pos.x - p.target.x, p.pos.z - p.target.z);
  }

  /** A Матия standing on the photo, drawn like the players (her lamp shadow too). */
  addPhotoFigure(character: CharacterData): SpriteCharacterRenderer {
    const r = new SpriteCharacterRenderer(this.textures, character);
    r.castLampShadow();
    r.setIdleGags(false);
    this.engine.scene.add(r.root);
    this.photoFigures.add(r);
    return r;
  }

  removePhotoFigure(r: SpriteCharacterRenderer): void {
    if (!this.photoFigures.delete(r)) return;
    this.engine.scene.remove(r.root);
    r.dispose();
  }

  /** The point of the floor (y = 0) under a point of the screen, or null when it looks above the horizon. */
  floorUnder(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.engine.canvas.getBoundingClientRect();
    this.engine.camera.updateMatrixWorld();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.engine.camera);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return hit ? { x: hit.x, z: hit.z } : null;
  }

  /** A world point on the screen (client px), and how far it is from the eye. */
  toClient(world: THREE.Vector3): { x: number; y: number; depth: number } {
    const rect = this.engine.canvas.getBoundingClientRect();
    // the camera may have moved this frame after its matrices were last worked out
    this.engine.camera.updateMatrixWorld();
    const v = world.clone().project(this.engine.camera);
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height, depth: world.distanceTo(this.engine.camera.position) };
  }

  /** The world point under a point of the screen on the vertical plane through `through` facing the camera (where a Матия's billboard is). */
  onBillboardPlane(clientX: number, clientY: number, through: THREE.Vector3): THREE.Vector3 | null {
    const rect = this.engine.canvas.getBoundingClientRect();
    this.engine.camera.updateMatrixWorld();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.engine.camera);
    const yaw = this.photoYaw;
    const normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    return ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, through), new THREE.Vector3());
  }

  /** How many of the room's pictures are still coming (their placeholders show meanwhile). */
  picturesWaiting(): number {
    return this.textures.waiting();
  }

  /** The picture of the photo at exactly this size (no names, no bubbles), as PNG. */
  async photoShot(width: number, height: number): Promise<Blob> {
    return canvasToBlob(this.captureFrame(width, height, false, false), 'png');
  }

  // ── editor API (owner only) ─────────────────────────────────
  /** Freezes the editor camera where it is (or lets it go again). */
  setCameraLocked(locked: boolean): void {
    this.cameraCtl.locked = locked;
    this.stores.cameraLocked.set(locked);
  }

  enterEditor(): void {
    const focus = { x: this.player.x * 0.5, z: this.player.z * 0.5 };
    this.cameraCtl.enterEditor(focus);
    this.objects.setEditorMode(true);
    this.stores.editor.update((e) => ({ ...e, active: true }));
  }

  exitEditor(): void {
    this.setCameraLocked(false);
    this.cameraCtl.exitEditor();
    this.objects.setEditorMode(false);
    this.objects.setSelected(null);
    this.placeHandler = null;
    this.objectPickHandler = null;
    this.markers.setGhost(null);
    this.stores.editor.set({ active: false, selectedId: null, placing: false, pickId: null, pickWhat: 'any' });
  }

  private lastEditorClick: { id: string; at: number; x: number; y: number } | null = null;

  /**
   * What a click on `obj` in the room picks, from the outside in: the outermost group around it
   * first, then each click one group deeper, then the object itself. `open` is what is picked now.
   */
  private clickUnit(obj: SubspaceObject, open: string | null): string {
    const chain = [...ancestors(obj, byId(this.session.client.state.subspace.objects))].reverse().map((g) => g.id);
    const at = open ? chain.indexOf(open) : -1;
    if (open === obj.id) return obj.id;
    return at < 0 ? (chain[0] ?? obj.id) : (chain[at + 1] ?? obj.id);
  }

  /**
   * A click on an object in the editor. In a group it picks the outermost group first; each next
   * click goes one group deeper, down to the object itself (`deep`: straight to the object, a double
   * click). With Ctrl (or «Выбрать несколько») it adds to what is picked or takes away from it. A
   * click past everything lets go.
   */
  pickInEditor(id: string | null, add = false, deep = false): void {
    const editor = this.stores.editor.get();
    if (add || editor.multiMode) {
      if (id) this.togglePicked(id);
      return;
    }
    const obj = id ? this.session.client.state.getObject(id) : undefined;
    if (!obj) return this.select(null);
    const unit = deep ? obj.id : this.clickUnit(obj, editor.groupId ?? editor.selectedId);
    if (unit === obj.id && !isGroup(obj)) this.select(unit);
    else this.selectGroup(unit);
  }

  /** Adds an object (or the group the click is at, from the outside in) to what is picked, or takes it away. */
  togglePicked(id: string): void {
    const state = this.session.client.state;
    const obj = state.getObject(id);
    if (!obj) return;
    const editor = this.stores.editor.get();
    const now = new Set(editor.multi?.length ? editor.multi : editor.groupId ? [editor.groupId] : editor.selectedId ? [editor.selectedId] : []);
    // From the list a row is itself; in the room a click is at the group level open now.
    const unit = isGroup(obj) || now.has(id) ? id : this.clickUnit(obj, editor.groupId ?? null);
    if (now.has(unit)) now.delete(unit);
    else now.add(unit);
    this.pickMany([...now], true);
  }

  /**
   * Picks these objects (and groups) together: none lets go. One opens its form, unless `keepOne`
   * (picking with Ctrl or «Выбрать несколько»): then it only stays picked.
   */
  pickMany(ids: readonly string[], keepOne = false): void {
    const objects = this.session.client.state.subspace.objects;
    const list = objects.filter((o) => ids.includes(o.id)).map((o) => o.id);
    if (list.length < (keepOne ? 1 : 2)) {
      const one = list[0] ? objects.find((o) => o.id === list[0]) : undefined;
      return one && isGroup(one) && !keepOne ? this.selectGroup(one.id) : this.select(list[0] ?? null);
    }
    this.objects.setSelected(this.tinted(list));
    this.stores.editor.update((e) => ({ ...e, selectedId: null, groupId: null, multi: list }));
  }

  /** The objects with a picture that stand for these ids (a group: everything in it). */
  private tinted(ids: readonly string[]): string[] {
    const objects = this.session.client.state.subspace.objects;
    return ids.flatMap((id) => {
      const o = objects.find((x) => x.id === id);
      return !o ? [] : isGroup(o) ? thingsIn(o.id, objects).map((t) => t.id) : [o.id];
    });
  }

  /** Opens a group's form: everything in it is tinted and the camera turns to the group's point. */
  selectGroup(groupId: string): void {
    const state = this.session.client.state;
    const group = state.getObject(groupId);
    if (!group || !isGroup(group)) return this.select(null);
    this.objects.setSelected(this.tinted([groupId]));
    this.stores.editor.update((e) => ({ ...e, selectedId: null, groupId, multi: [] }));
    const at = group.position;
    this.cameraCtl.lookAt(at.x, Math.max(1, at.y), at.z);
  }

  /** «Выбрать несколько» on or off (a phone has no Ctrl). */
  setMultiMode(on: boolean): void {
    this.stores.editor.update((e) => ({ ...e, multiMode: on }));
  }

  /** After a change of the room: the tint follows a group's new members, and gone objects drop out. */
  private refreshSelection(): void {
    const e = this.stores.editor.get();
    if (!e.active) return;
    const objects = this.session.client.state.subspace.objects;
    if (e.groupId) {
      if (objects.some((o) => o.id === e.groupId)) this.objects.setSelected(this.tinted([e.groupId]));
      else this.select(null);
    } else if (e.multi?.length) {
      const left = e.multi.filter((id) => objects.some((o) => o.id === id));
      if (left.length !== e.multi.length) this.pickMany(left, true);
      else this.objects.setSelected(this.tinted(left));
    }
  }

  select(id: string | null): void {
    const picked = id ? this.session.client.state.getObject(id) : undefined;
    if (picked && isGroup(picked)) return this.selectGroup(picked.id);
    this.objects.setSelected(id);
    this.stores.editor.update((e) => ({ ...e, selectedId: id, groupId: null, multi: [] }));
    const obj = picked;
    if (obj) {
      if (obj.kind !== 'wall') this.cameraCtl.lookAt(obj.position.x, 1, obj.position.z);
      else {
        const f = objectFrame(obj, this.session.client.state.subspace.room);
        const p = surfacePoint(f, obj.local.x, obj.local.y);
        // Towards the room's middle from a wall; right at the spot on the floor or ceiling.
        this.cameraCtl.lookAt(p.x - f.origin.x * 0.4, p.y * 0.6, p.z - f.origin.z * 0.4);
      }
    }
  }

  /** The wall or floor spot under a point of the page (e.g. where a file was dropped), if any. */
  placementAt(clientX: number, clientY: number): Placement | null {
    const rect = this.engine.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    this.setRay(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    return this.placementFromRay();
  }

  /**
   * The next click on a wall or the floor is reported to `handler` (null cancels). `accept` limits
   * which spots count (a spawn only on the floor); `tone` colours the ghost that follows the cursor;
   * `id` tells the pick buttons which of them is armed, `what` picks the hint.
   */
  setPlacing(handler: ((p: Placement) => void) | null, opts: PickOptions = {}): void {
    this.placeHandler = handler;
    this.placeAccept = opts.accept ?? (() => true);
    this.placeTone = opts.tone ?? 'ghost';
    this.placeHeight = !!opts.height || opts.what === 'space';
    if (!handler) this.markers.setGhost(null);
    // One pick at a time: a spot being picked lets go of a pipette.
    if (handler) this.objectPickHandler = null;
    this.stores.editor.update((e) => ({ ...e, placing: handler !== null, pickId: handler ? (opts.id ?? null) : null, pickWhat: opts.what ?? 'any', ...(handler ? { objectPickId: null } : {}) }));
  }

  /** Opens a leaderboard's card (a click on it, or E beside it). */
  openBoard(objectId: string): void {
    this.stores.board.set(objectId);
  }

  /** Words with their {…} filled in as this player sees the room now, at the object (none: no {object.*}). */
  private fillForMe(text: string, o?: SubspaceObject): string {
    if (!text.includes('{')) return text;
    const client = this.session.client;
    const s = client.state.subspace;
    const me = this.stores.players.get().find((p) => p.isSelf);
    return fillText(text, {
      object: o ?? ({ localVars: {} } as unknown as SubspaceObject),
      vars: s.variables,
      playerVars: client.playerVars.get()[client.selfId] ?? {},
      defs: new Map((s.varDefs ?? []).map((d) => [defKey(d.scope, d.name), d])),
      player: { id: client.selfId, position: { x: this.player.x, y: 0, z: this.player.z }, moving: false, isOwner: false, username: me?.username, name: this.character.name },
      distance: 0,
      clock: client.authorityNow(),
      // {group.x}: the nearest group's.
      group: o ? (o.kind === 'group' ? o : s.objects.find((g) => g.id === o.parent)) : undefined,
    });
  }

  /** The next object clicked in the editor is reported to `handler` (null cancels); `id` names the armed pipette. */
  setObjectPicking(handler: ((id: string) => void) | null, id: string | null = null): void {
    this.objectPickHandler = handler;
    if (handler) this.setPlacing(null);
    this.stores.editor.update((e) => ({ ...e, objectPickId: handler ? id : null }));
  }

  /** The solids the Матия meets in this room, for the editor to draw. */
  roomColliders(): readonly Aabb[] {
    return this.objects.colliders();
  }

  /** The transform tool: where an object's picture is this frame (see ObjectLayer.frameOf). */
  objectFrame(id: string, origin: THREE.Vector3, turn: THREE.Quaternion, size: { w: number; h: number }): boolean {
    return this.objects.frameOf(id, origin, turn, size);
  }

  /** The transform tool shows a drag before the room hears of it; `unpreview` gives the room's own back. */
  previewObjects(objects: readonly SubspaceObject[], land = false): void {
    this.objects.preview(objects, land);
  }

  unpreviewObjects(ids: readonly string[]): void {
    this.objects.unpreview(ids);
  }

  /** While a drag runs, the editor's marks (a form's dot and label) would point at where the object was: they step aside. */
  setMarkersHidden(hidden: boolean): void {
    this.markersHidden = hidden;
  }

  /** Runs `fn` every frame after the world has moved, right before it is drawn; returns the way to stop. */
  onFrame(fn: () => void): () => void {
    return this.engine.add(() => fn());
  }

  /** Editor pointers published by `owner` (a form); null or [] takes them away. */
  setMarkers(owner: string, list: CoordMarker[] | null): void {
    this.markers.set(owner, list);
  }

  /** In the editor the camera may pull back far enough to see the whole room, however big — or tall. */
  private fitEditorCamera(room: RoomDimensions): void {
    const b = shapeOf(room).box;
    const side = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
    // The longer side and the height together: a high hall wants the camera further off too.
    const size = Math.hypot(side, room.height);
    this.cameraCtl.editorReach = Math.min(CAMERA.editorMaxDistance, size * CAMERA.editorReachPerMetre);
    // From that far the room's far corners must still be drawn: the far plane grows with the room
    // (never below the usual, so the usual room's depth stays as precise as it was).
    // The camera controller applies it (an isometric view pushes it further still).
    this.cameraCtl.baseFar = Math.max(CAMERA.far, this.cameraCtl.editorReach + size + 20);
    this.cameraCtl.roomCenter = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
  }

  /** The room's «Камера» (none down in Lowerspace: the game's own there). */
  private applyRoomCamera(ambience: RoomAmbience, instant: boolean): void {
    // A rule's «Сменить камеру» for this player alone goes over the room's until they leave.
    this.roomCameraSeen = JSON.stringify(ambience.camera ?? null);
    const own = this.ownCamera !== undefined ? this.ownCamera : ambience.camera;
    const camera = resolveRoomCamera(this.lower ? undefined : own);
    this.cameraCtl.setRoomCamera(camera, instant);
    this.stores.freeCamera.set(camera.mode === 'free');
    this.stores.firstPersonOnly.set(camera.mode === 'first');
  }

  /** This player's own camera from a rule (undefined: none, the room's). */
  private ownCamera: RoomCamera | undefined = undefined;
  /** The room's own camera last applied, to tell when an op changes it (and not only the fog). */
  private roomCameraSeen = 'null';

  /** A rule's «Сменить камеру» for this player (or everyone here): over the room's, or back to it (null). */
  private ruleCamera(camera: RoomCamera | null, instant: boolean): void {
    this.ownCamera = camera ?? undefined;
    this.applyRoomCamera(this.session.client.state.subspace.ambience, instant);
  }

  /** Free camera: «К Матии» (the button or its key) brings the view back over her. */
  cameraToMatia(): void {
    this.cameraCtl.toMatia(this.player.x, this.player.y, this.player.z);
    this.bump();
  }

  /**
   * Editor «Взять с вида»: the editor's view as a fixed camera — its angles, and the point it looks at
   * where its middle ray meets the height the camera aims at (so playing shows just this view).
   */
  cameraViewNow(): { yaw: number; pitch: number; distance: number; look: { x: number; z: number } } {
    const c = this.engine.camera;
    const dir = c.getWorldDirection(new THREE.Vector3());
    const aim = CAMERA.focusHeight;
    let t = dir.y < -0.02 ? (aim - c.position.y) / dir.y : this.cameraCtl.focus.distanceTo(c.position);
    t = Math.min(Math.max(t, ROOM_CAMERA_LIMITS.distance.min), ROOM_CAMERA_LIMITS.distance.max);
    const at = c.position.clone().addScaledVector(dir, t);
    const r1 = (v: number) => Math.round(v * 10) / 10;
    const deg = (v: number) => Math.round((v * 180) / Math.PI);
    return {
      yaw: deg(Math.atan2(c.position.x - at.x, c.position.z - at.z)),
      pitch: Math.min(ROOM_CAMERA_LIMITS.pitch.max, Math.max(ROOM_CAMERA_LIMITS.pitch.min, deg(Math.asin(Math.max(-1, Math.min(1, -dir.y)))))),
      distance: r1(t),
      look: { x: r1(at.x), z: r1(at.z) },
    };
  }

  /**
   * Editor «Посмотреть»: the editor's camera shows `camera` (the room's being edited, or a rule step's)
   * and follows it as the fields change; null goes back.
   */
  previewCamera(camera: RoomCamera | null): void {
    this.cameraCtl.setPreview(camera ? resolveRoomCamera(camera) : null);
    this.bump();
  }

  get roomCameraPreview(): boolean {
    return this.cameraCtl.preview;
  }

  /** Editor: «Камера → Сторона» turns the editor's camera to look the way the flat view will. */
  showCameraSide(side: CameraSide, mode: RoomCameraMode = 'iso'): void {
    this.cameraCtl.faceYaw(viewYawFor(mode, side));
    this.bump();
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
      const p = nearestInside(room, this.player.x + rx * NEW_OBJECT_SIDE + fx * NEW_OBJECT_AHEAD, this.player.z + rz * NEW_OBJECT_SIDE + fz * NEW_OBJECT_AHEAD, 1);
      return { kind: 'floor', x: p.x, z: p.z };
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
    // Of that side, the stretch of wall nearest to her (a room drawn from cells may have several), in its middle.
    const part = nearestPart(room, best, this.player.x, this.player.z).index;
    const y = Math.min(room.height - 1, 1.9);
    return part ? { kind: 'wall', wallId: best, part, x: 0, y } : { kind: 'wall', wallId: best, x: 0, y };
  }

  // ── chat ────────────────────────────────────────────────────
  private pushChat(line: ChatLine): void {
    this.stores.chat.update((list) => [...list, line].slice(-CHAT_KEEP));
  }

  private system(kind: NonNullable<ChatLine['system']>, text: string): void {
    this.pushChat({ id: `s${++this.chatSeq}`, kind: 'system', system: kind, name: '', username: '', authorId: '', text, at: Date.now() });
  }

  /** A speech bubble over a Матия's head, as long as it takes to read it. */
  private chatBubble(playerId: string, text: string): void {
    const anchor = `chat:${playerId}`;
    const until = performance.now() + Math.min(10_000, 3500 + text.length * 60);
    this.stores.bubbles.update((list) => [...list.filter((b) => b.anchor !== anchor), { id: ++this.chatSeq, anchor, text, until }]);
  }

  sendChat(text: string): void {
    const t = text.trim();
    if (this.hushCommands && t.startsWith('/')) return;
    // The admin's commands live in the Ctrl+K console now; a "/" line here only points there.
    if (this.admin && parseCommand(t)) this.note('adminMoved');
    else if (t) this.session.client.sendChat(t);
  }

  /** Whether the admin's in-room powers work here (the site admin, not in the streamer mode). */
  get adminPowers(): boolean {
    return this.admin;
  }

  /** The Ctrl+K console's in-room commands. Each returns false when the powers are off here. */
  adminToggleMode(mode: AdminMode): boolean | null {
    if (!this.admin) return null;
    const on = !this.hasMode(mode);
    const modes = this.stores.adminModes.get().filter((m) => m !== mode);
    this.setModes(on ? [...modes, mode] : modes);
    return on;
  }

  adminModesNow(): readonly AdminMode[] {
    return this.stores.adminModes.get();
  }

  adminSize(scale: number): boolean {
    if (!this.admin) return false;
    this.setSize(scale);
    return true;
  }

  /** Invisible / visible again; the new state, null without the powers. */
  adminToggleHidden(): boolean | null {
    if (!this.admin) return null;
    const on = !this.session.client.hidden.get();
    this.session.client.setHidden(on);
    return on;
  }

  adminSay(text: string, all: boolean): boolean {
    if (!this.admin) return false;
    this.session.client.announce(text, all);
    return true;
  }

  adminSummon(): boolean {
    if (!this.admin) return false;
    this.session.client.summonCereteel();
    return true;
  }

  /** Where the local Матия stands (the console's `pos`, tooling). */
  selfPosition(): { x: number; y: number; z: number } {
    return { x: this.player.x, y: this.player.y, z: this.player.z };
  }

  /** /goto and /pull: the server answers in the chat (who goes where, or why not). */
  adminTravel(kind: 'goto' | 'pull', username: string): boolean {
    if (!this.admin) return false;
    this.session.client.adminTravel(kind, username);
    return true;
  }

  /** Whether this Матия belongs to the site admin (the account says so; the server checks again). */
  setAdmin(admin: boolean, hushed = false): void {
    // Streamer mode: the powers are off and a line starting with "/" is dropped, not said aloud.
    this.hushCommands = admin && hushed;
    admin = admin && !hushed;
    this.admin = admin;
    if (!admin) {
      this.setModes([]);
      this.setSize(1);
      return;
    }
    this.setModes(carryAdmin.modes);
    this.setSize(carryAdmin.scale);
  }

  private setSize(scale: number): void {
    this.player.scale = scale;
    this.avatar.setSize(scale);
    carryAdmin = { ...carryAdmin, scale };
  }

  private hasMode(mode: AdminMode): boolean {
    return this.stores.adminModes.get().includes(mode);
  }

  private setModes(modes: readonly AdminMode[]): void {
    this.stores.adminModes.set(modes);
    carryAdmin = { ...carryAdmin, modes };
    this.player.mods = { noclip: modes.includes('noclip'), fly: modes.includes('fly'), moon: modes.includes('moon') };
  }

  private note(kind: AdminNote, text = ''): void {
    this.system(kind, text);
  }

  setSelfUsername(username: string): void {
    this.selfUsername = username;
    this.avatar.popperNick = username || null;
    this.refreshPlayers();
  }

  /** Puts a guestbook object next to the Матия (and selects it if the editor is open). */
  placeGuestbook(name: string): void {
    const p = this.suggestPlacement('spatial');
    if (p.kind !== 'floor') return;
    this.session.client.createObject(createGuestbookObject(name, p.x, p.z));
  }

  /**
   * Puts another Матия on in the middle of the game: the room sees «Перерисовка» (the same Матия
   * edited is just updated). False when it is too soon after the last one.
   */
  /** Where the колпак sits on her on the screen (put on but still hidden), else a guess from her head. */
  private kolpakOnScreen(): { x: number; y: number; w: number; flip?: boolean } | null {
    return this.avatar.partOnScreen('kolpak', this.engine.camera, this.engine.canvas.getBoundingClientRect()) ?? this.headOnScreen();
  }

  /** Where her head is on the screen: the brim's line (a little under the crown) and how wide the колпак is worn. */
  private headOnScreen(): { x: number; y: number; w: number } | null {
    const h = this.avatar.handles();
    const r = this.engine.canvas.getBoundingClientRect();
    const cam = this.engine.camera;
    const at = (v: THREE.Vector3) => {
      const p = v.clone().project(cam);
      return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
    };
    const top = at(h.headTop);
    const neck = at(h.neck);
    const tall = Math.hypot(top.x - neck.x, top.y - neck.y);
    if (!Number.isFinite(tall) || tall < 2) return null;
    // the fitted колпак's picture (brim 0.95 of the head, model/kolpak) is about 1.25 heads wide
    return { x: top.x + (neck.x - top.x) * 0.18, y: top.y + (neck.y - top.y) * 0.18 - tall * 0.12, w: tall * 1.25 };
  }

  /**
   * The same Матия with a new look given from outside (the New Year колпак put on by its gift): no
   * «Перерисовка», no cooldown. Another Матия is left to putOn.
   */
  wearLook(character: CharacterData): void {
    if (character.id !== this.character.id) return;
    const shown = allowedCharacter(character, this.admin);
    this.character = shown;
    this.avatar.setCharacter(shown);
    this.session.client.updateCharacter(shown);
  }

  putOn(character: CharacterData): boolean {
    const now = performance.now();
    if (now - this.lastPutOn < REDRAW.cooldownMs) return false;
    this.lastPutOn = now;
    // The room swaps an admin-only temperament for everyone else; so does her own screen.
    const shown = allowedCharacter(character, this.admin);
    const other = shown.id !== this.character.id;
    this.character = shown;
    this.avatar.stopEmote();
    if (other) this.avatar.redrawInto(shown, { instant: systemReducedMotion() });
    else this.avatar.setCharacter(shown);
    this.session.client.updateCharacter(shown);
    this.refreshPlayers();
    return true;
  }

  dispose(): void {
    billboardLean.value = 0;
    for (const r of [...this.photoFigures]) this.removePhotoFigure(r);
    if (this.glitch.on) this.endGlitch();
    for (const u of this.unsubs) u();
    this.keys.dispose();
    this.pointer.dispose();
    this.fx.dispose();
    this.music.dispose();
    this.loops.dispose();
    this.objects.dispose();
    this.remotes.dispose();
    this.avatar.dispose();
    this.roomView.dispose();
    this.ambience.dispose();
    this.realShadows.dispose();
    leaveRoomGraphics();
    this.sky.dispose();
    this.markers.dispose();
    this.grid.dispose();
    this.walkMarker.geometry.dispose();
    this.walkMarker.material.dispose();
    this.textures.dispose();
    this.cereteel.dispose();
    this.snocubes?.dispose();
    this.skyDome?.dispose();
    this.shades?.dispose();
    this.lowerSound?.dispose();
    this.engine.dispose();
  }
}

export interface PickOptions {
  accept?: (p: Placement) => boolean;
  tone?: MarkerTone;
  id?: string;
  what?: PickWhat;
  /** A click on the top of a solid object picks that spot, height and all (the floor spot carries its `y`). */
  height?: boolean;
}

/** The ghost marker for a spot under the cursor. */
function placementMarker(p: Placement, tone: MarkerTone): CoordMarker {
  if (p.kind === 'floor' && p.y !== undefined) return { kind: 'space', x: p.x, y: p.y, z: p.z, label: '', tone };
  return p.kind === 'floor' ? { kind: 'floor', x: p.x, z: p.z, label: '', tone } : { kind: 'surface', surface: p.wallId, part: p.part ?? 0, x: p.x, y: p.y, label: '', tone };
}

/** A leaderboard's rows as they are drawn on it: "1. Фейга (@faygooich)" and the value. */
export function boardLines(o: SubspaceObject, rows: readonly BoardRow[]): { title: string; lines: BoardLine[]; empty: string } | null {
  if (o.kind === 'group' || !o.board) return null;
  const ru = document.documentElement.lang !== 'en';
  const number = (v: BoardRow['value']) => (typeof v === 'number' ? v.toLocaleString(ru ? 'ru-RU' : 'en-GB', { maximumFractionDigits: 2 }) : String(v));
  return {
    title: liveText.fill(o.board.title || o.board.name, o),
    lines: rows.map((r, i) => ({ left: `${i + 1}. ${r.name || r.username || (ru ? 'Удалённый игрок' : 'Deleted player')}${r.username ? ` (@${r.username})` : ''}`, right: number(r.value) })),
    empty: ru ? 'Пока никого' : 'Nobody yet',
  };
}

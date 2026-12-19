import { ownNick, slotEmote } from '../../app/earnedEmotes';
import * as THREE from 'three';
import { homeMatiaLive } from '../../game/graphics';
import { MOVEMENT } from '../../config/player';
import { mix, smooth } from '../../game/character/animMath';
import type { Pose } from '../../game/character/CharacterAnimator';
import { GAME_EMOTES } from '../../game/character/emoteTable';
import type { Rig } from '../../game/character/rig';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import { TextureCache } from '../../game/rendering/TextureCache';
import { resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { AnimationProfile, BodyPartId, CharacterData, EmoteId } from '../../types/character';
import { Spring } from '../motion/spring';
import { cameraSpring } from '../motion/tokens';
import { homeSource } from '../../model/profileParts';
import { bodyTemper, type BodyTemper, type Place, type SnapBack } from './homeBodyTemper';
import { Guest, pairScene } from './homeGuests';
import { idleStage, IDLE_LADDER, PokeLadder, type IdleStage } from './homeLadder';
import { dangle, hang, lie, sit } from './homePoses';
import { homeTemper, type Act, type ComeHow, type HomeTemper, type LeaveHow, type Zone } from './homeTemper';
import { HomeView, type Surface, type SurfaceKind } from './homeView';

/*
 * The Матия on the home screen, alive. It lives on a see-through layer over the whole page (see
 * homeView.ts): at home on its stage, it looks at the cursor, flinches from pokes and reacts to
 * where it was touched, stretches like rubber when a limb is pulled, can be picked up and thrown
 * (it bounces off the screen's edges and lands on the title, the buttons, the cards), walks off
 * to its favourite spot on the page now and then, gets bored, falls asleep, wanders off and comes
 * back, gets caught doing its own things, and your other Матии drop by. The behaviour of each
 * temperament is data: homeTemper.ts (social) and homeBodyTemper.ts (physical).
 */

export interface HomeMatiaOptions {
  /** Speeds up the idle ladder, sulks, "unwatched", visits and outings — for checking it all quickly. */
  clock?: number;
  reducedMotion?: boolean;
  /** Days since the player last opened the home screen (null: never). */
  daysAway?: number | null;
  /** Whether this is the first home screen of the session (the greeting). */
  greet?: boolean;
  /** Drop in from the top of the screen on arrival (otherwise now and then by chance). */
  dropIn?: boolean;
  /** Where the "What's new" card or button is, while an update is unread. */
  newsTarget?: () => DOMRect | null;
  /** A guest was clicked: make it the active Матия. */
  onChoose?: (id: string) => void;
  /**
   * «В рамке»: the showcase of «Мои Матии». The same Матия to poke, stroke, stretch, pick up and throw,
   * but inside the box (its floor, its walls): no outings, no guests, no sitting, sleeping or leaving,
   * no drop from the top; another Матия is redrawn in place instead of walking in. Left alone she goes
   * round DEMO, now and then one of her gestures while she stands.
   */
  boxed?: boolean;
}

type Gait = LeaveHow | ComeHow;
type Landing = { kind: 'surface'; surf: SurfaceKind; el: Element | null } | { kind: 'hang' } | { kind: 'hover' };
type Step =
  | { kind: 'move'; to: number; how: Gait }
  | { kind: 'wait'; s: number }
  | { kind: 'call'; fn: () => void }
  | { kind: 'fade'; what: 'sink' | 'thin'; to: 0 | 1; s: number }
  | { kind: 'jump'; to: THREE.Vector3; land: Landing }
  | { kind: 'glide'; to: THREE.Vector3; land: Landing; speed?: number }
  /** «В рамке»: walking (or running) on the spot for `s` seconds, turning round every TURN_EVERY. */
  | { kind: 'onSpot'; s: number; how: 'walk' | 'run' };
type Mode = 'ground' | 'jump' | 'carried' | 'fly' | 'float' | 'hang';

const ZONES: Record<BodyPartId, Zone> = {
  head: 'head',
  torso: 'torso',
  leftArm: 'arms',
  rightArm: 'arms',
  leftLeg: 'legs',
  rightLeg: 'legs',
  tail: 'tail',
  hat: 'head',
  kolpak: 'head',
};
type LimbKey = 'armL' | 'armR' | 'legL' | 'legR';
const LIMB_OF: Partial<Record<BodyPartId, LimbKey>> = { leftArm: 'armL', rightArm: 'armR', leftLeg: 'legL', rightLeg: 'legR' };
const SCALE_OF = { armL: 'armLScale', armR: 'armRScale', legL: 'legLScale', legR: 'legRScale' } as const;
const BEND_OF = { armL: 'armLBend', armR: 'armRBend', legL: 'legLBend', legR: 'legRBend' } as const;

const KICK = { stiffness: 230, damping: 11 };
const SQUEEZE = { stiffness: 140, damping: 16 };
const BLEND = { stiffness: 70, damping: 16 };
const STROKE_PX = 60;
const TAP_MS = 460;
const TAP_PX = 8;
/** Dragged this far from where it was pressed, a head or a body is pulled rather than stroked. */
const PULL_PX = 26;
const SQUEEZE_MS = 600;
const HIGH_FIVE_S = 1.5;
const HIGH_FIVE_PX = 44;
const UNWATCHED_S = 120;
const LOOP_FOR = 4.5;
/**
 * «В рамке», by herself: she stands, walks on the spot, stands, runs on the spot, and round again —
 * as the preview of «Мои Матии» did before the showcase: in place, turning round (the paper flip)
 * every TURN_EVERY seconds.
 */
const DEMO = ['stand', 'walk', 'stand', 'run'] as const;
const TURN_EVERY = 3.2;
/** How long each part of DEMO goes on, seconds (four turns of walking, two of running). */
const ON_SPOT = { walk: TURN_EVERY * 4, run: TURN_EVERY * 2 };
/** Gravity of a thrown Матия, m/s². */
const GRAVITY = 20;
/** Landing faster than this (m/s) knocks it flat. */
const HARD_LANDING = 11;
const MAX_THROW = 26;

export class HomeMatiaController {
  readonly view: HomeView;
  private readonly textures: TextureCache;
  renderer: SpriteCharacterRenderer;
  private readonly clockMul: number;
  private readonly reduced: boolean;
  private temper: HomeTemper;
  private body: BodyTemper;
  private base: AnimationProfile;
  private readonly focus = new Spring(1, cameraSpring);
  private disposers: (() => void)[] = [];

  // ── time ──
  private time = 0;
  private timers: { at: number; fn: () => void }[] = [];

  // ── pointer ──
  private pointer: { x: number; y: number } | null = null;
  private pointerInside = true;
  private outSince = 0;
  private hiddenAt: number | null = null;
  private press: {
    id: number;
    x0: number;
    y0: number;
    x: number;
    y: number;
    t0: number;
    part: BodyPartId | null;
    guest: Guest | null;
    moved: number;
    stroke: number;
    squeezing: boolean;
    pulled: boolean;
  } | null = null;
  private swallowClick = false;
  private lastStroke = -10;
  private hovering = false;

  // ── body ──
  private readonly pos = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private mode: Mode = 'ground';
  private on: { kind: SurfaceKind; el: Element | null } = { kind: 'home', el: null };
  private facing: 1 | -1 = 1;
  private readonly kicks = {
    head: new Spring(0, KICK),
    body: new Spring(0, KICK),
    armL: new Spring(0, KICK),
    armR: new Spring(0, KICK),
    legL: new Spring(0, KICK),
    legR: new Spring(0, KICK),
    tail: new Spring(0, KICK),
    squash: new Spring(0, KICK),
  };
  private readonly squeeze = new Spring(0, SQUEEZE);
  private readonly pitch = new Spring(0, { stiffness: 60, damping: 14 });
  private readonly gazeK = new Spring(1, { stiffness: 40, damping: 12 });
  private readonly raise = new Spring(0, { stiffness: 90, damping: 14 });
  private readonly point = new Spring(0, { stiffness: 50, damping: 13 });
  private readonly dangleK = new Spring(0, BLEND);
  private readonly sitK = new Spring(0, BLEND);
  private readonly lieK = new Spring(0, BLEND);
  private readonly hangK = new Spring(0, BLEND);
  private readonly sway = new Spring(0, { stiffness: 28, damping: 3.2 });
  private sitKind: 'floor' | 'edge' | 'chair' = 'floor';
  private pointAngle = 0;
  private gazeHistory: { t: number; x: number; y: number }[] = [];
  private sink = 0;
  private thin = 0;
  private fades = { sink: 0, thin: 0 } as Record<'sink' | 'thin', number>;
  private fadeSpeed = { sink: 1, thin: 1 } as Record<'sink' | 'thin', number>;
  private shownOpacity = 1;
  private timeScale = 1;
  private freezeUntil = 0;
  private twitchUntil = 0;
  /** `still`: the legs walk, she stays where she is (on the spot). */
  private walk: { dir: 1 | -1; speed: number; how: Gait; still?: boolean } | null = null;
  private jump: { from: THREE.Vector3; to: THREE.Vector3; t: number; T: number; arc: number } | null = null;

  // ── pulling, carrying ──
  private stretch: {
    key: LimbKey | 'head' | 'tail';
    active: boolean;
    target: THREE.Vector3;
    history: { t: number; p: THREE.Vector3 }[];
    /** Where the head or tail was grabbed, world units. */
    start: THREE.Vector3;
    angle: Spring;
    scale: Spring;
    k: Spring;
    bend: number;
    prevAngle: number | null;
    bodyX: number;
    grabX: number;
    maxSeen: number;
    stepAt: number;
    stepsLeft: number;
    lastGlyph: string;
    glyphAt: number;
  } | null = null;
  private carry: { offset: THREE.Vector3; history: { t: number; p: THREE.Vector3 }[]; since: number; resisted: boolean; escapeAt?: number } | null = null;
  private lying: { until: number } | null = null;

  // ── behaviour ──
  private steps: Step[] = [];
  private stepT = 0;
  private queue: { id: EmoteId; hold: boolean }[] = [];
  private playing: { id: EmoteId; t: number; loop: boolean; hold: boolean } | null = null;
  private afterQueue: (() => void) | null = null;
  private readonly pokes = new PokeLadder();
  private sulk: { until: number; by: string } | null = null;
  private sulkPokes: number[] = [];
  private hyperUntil = 0;
  private calmUntil = 0;
  private wobbleUntil = 0;
  private idleFor = 0;
  private stage: IdleStage = 'awake';
  private nextImpatient = 0;
  private nextCount = 0;
  private nextZ = 0;
  private nextSleepEmote = 0;
  private sleepIndex = 0;
  private wakeMoves = 0;
  private lastWakeMove = -10;
  private away: 'no' | 'leaving' | 'gone' | 'coming' = 'no';
  private leftSide: 1 | -1 = 1;
  private privately: { since: number } | null = null;
  private highFive = { near: 0, up: false };
  private nextNews = 12;
  private newsUntil = 0;
  private moodKey = '';
  private pendingGreet = false;
  private returnAt = 0;
  private outing: { place: Place; until: number; nextEmote: number; nextMove: number; lo: number; hi: number } | null = null;
  private nextOuting = 40;
  private sittingByChoice = false;

  // ── guests ──
  private others: CharacterData[] = [];
  private guests: Guest[] = [];
  private nextGuest = 30;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly home: HTMLElement,
    assets: AssetStore,
    character: CharacterData,
    private readonly opts: HomeMatiaOptions = {},
  ) {
    this.clockMul = Math.max(0.1, opts.clock ?? 1);
    this.reduced = !!opts.reducedMotion;
    this.view = new HomeView(canvas, home, !!opts.boxed);
    this.textures = new TextureCache(assets, this.view.engine.maxAnisotropy);
    this.renderer = this.makeRenderer(character);
    this.base = resolveProfile(character);
    this.temper = homeTemper(homeSource(this.base), this.base.emotes);
    this.body = bodyTemper(homeSource(this.base));
    this.nextOuting = (35 + Math.random() * 20) / this.clockMul;
    this.nextGuest = (25 + Math.random() * 20) / this.clockMul;
    this.view.frame(this.renderer.height);
    this.pos.copy(this.view.homePoint());
    this.view.engine.add((dt) => this.tick(dt));
    this.listen();
    this.greetOnStart();
    // «Живая Матия на главной» off: she stands still, drawn twice a second.
    // (Not «в рамке»: the showcase is the menu itself, not the home screen.)
    const freeze = () => (this.view.engine.frozen = !opts.boxed && !homeMatiaLive.get());
    freeze();
    this.disposers.push(homeMatiaLive.subscribe(freeze));
    this.view.engine.start();
  }

  private makeRenderer(character: CharacterData): SpriteCharacterRenderer {
    const r = new SpriteCharacterRenderer(this.textures, character);
    r.popperNick = ownNick.get();
    this.view.engine.scene.add(r.root);
    r.setOverlay((pose, dt, ctx) => this.overlay(pose, dt, ctx.F, ctx.rig));
    r.setDrawOrder(100, 1);
    return r;
  }

  /** The active Матия changed: an edit updates it in place; another Матия takes over with a walk. */
  setCharacter(character: CharacterData): void {
    const old = this.renderer;
    if (this.opts.boxed) {
      // The showcase: whoever is chosen is drawn into the same place («Перерисовка»), no walking in.
      const another = character.id !== old.data.id;
      if (!another) {
        old.setCharacter(character);
        this.adoptTemper(character);
        return;
      }
      this.resetHost();
      this.carry = null;
      this.pos.copy(this.view.homePoint());
      if (this.reduced) old.setCharacter(character);
      else old.redrawInto(character);
      this.adoptTemper(character);
      this.demo = { i: -1, until: this.time + 0.8 };
      return;
    }
    if (character.id === old.data.id || this.time < 2.5) {
      old.setCharacter(character);
      this.adoptTemper(character);
      return;
    }
    const guest = this.guests.find((g) => g.id === character.id);
    const side: 1 | -1 = this.pos.x >= this.view.homePoint().x ? 1 : -1;
    // The old one leaves as a guest would.
    old.setOverlay(null);
    old.setProfileOverride(null);
    old.stopEmote();
    old.setOpacity(1);
    old.root.visible = true;
    const leaving = new Guest(this.textures, old.data, this.pos.x, this.pos.x, true, old);
    leaving.leave(this.edgeX(side as 1 | -1));
    this.guests.push(leaving);
    if (guest) {
      this.guests = this.guests.filter((g) => g !== guest);
      this.renderer = guest.renderer;
      this.renderer.setOverlay((pose, dt, ctx) => this.overlay(pose, dt, ctx.F, ctx.rig));
      this.pos.set(guest.x, this.view.homePoint().y, 0);
    } else {
      this.renderer = this.makeRenderer(character);
      this.pos.set(this.edgeX(-side as 1 | -1), this.view.homePoint().y, 0);
    }
    this.renderer.setDrawOrder(100, 1);
    this.adoptTemper(character);
    this.resetHost();
    this.run([{ kind: 'move', to: this.view.homePoint().x, how: 'walk' }, { kind: 'call', fn: () => this.play([this.temper.greet], true) }]);
  }

  private adoptTemper(character: CharacterData): void {
    this.base = resolveProfile(character);
    this.temper = homeTemper(homeSource(this.base), this.base.emotes);
    this.body = bodyTemper(homeSource(this.base));
    this.moodKey = '';
  }

  private resetHost(): void {
    this.stopAll();
    this.steps = [];
    this.walk = null;
    this.jump = null;
    this.stretch = null;
    this.carry = null;
    this.lying = null;
    this.outing = null;
    this.sulk = null;
    this.pokes.reset();
    this.privately = null;
    this.mode = 'ground';
    this.on = { kind: 'home', el: null };
    this.stage = 'awake';
    this.away = 'no';
    this.sink = this.thin = 0;
    this.fades = { sink: 0, thin: 0 };
    this.timeScale = 1;
    this.sitK.target = this.lieK.target = this.hangK.target = this.dangleK.target = 0;
    this.sittingByChoice = false;
  }

  /** The player's other Матии, who drop by now and then. */
  setOthers(list: CharacterData[]): void {
    this.others = list;
  }

  /** Held at home (the tutorial is showing the page): it stays put, idling, and cannot be grabbed. */
  private held = false;

  setHeld(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    if (!on) return;
    this.resetHost();
    for (const g of this.guests) g.dispose();
    this.guests = [];
    this.pos.copy(this.view.homePoint());
    this.renderer.setOpacity(1);
    this.renderer.root.visible = true;
    this.hovering = false;
    this.setCursor(false, false);
  }

  /** Keys 1..0: the Матия's own emotes, as in the game (key 5 with no fifth: the one the player earned). */
  playOwn(index: number): void {
    this.activity();
    const id = slotEmote(this.base.emotes, index);
    if (id && this.away === 'no' && !this.sulk && this.mode === 'ground') this.play([id], true);
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
    document.documentElement.classList.remove('hm-grab', 'hm-grabbing');
    for (const g of this.guests) g.dispose();
    this.renderer.dispose();
    this.textures.dispose();
    this.view.dispose();
  }

  // ─── Frame ─────────────────────────────────────────────────────────────────────────────────

  private later(s: number, fn: () => void): void {
    this.timers.push({ at: this.time + s, fn });
  }

  private tick(dt: number): void {
    const cdt = dt * this.clockMul;
    this.time += dt;
    const due = this.timers.filter((x) => x.at <= this.time);
    if (due.length) {
      this.timers = this.timers.filter((x) => x.at > this.time);
      for (const d of due) d.fn();
    }
    this.focus.target = Math.max(0.6, this.renderer.height);
    this.view.frame(this.focus.update(dt));
    this.pokes.decay(dt);
    if (this.held) {
      // Only standing at home, breathing: no outings, no moods, no guests, nothing to chase.
      this.pos.copy(this.view.homePoint());
    } else if (this.opts.boxed) {
      // In the box: what the hands do to her, her moods and emotes; nothing that takes her away.
      if (this.sulk && this.time > this.sulk.until) this.makeUp();
      this.updateDemo();
      this.updateQueue(dt);
      this.updateSteps(dt);
      this.updateHighFive(dt);
      this.updateMood();
      this.updateFades(dt);
      this.updateLying();
      this.updateBody(dt);
    } else {
      this.updateUnwatched();
      this.updateLadder(cdt);
      this.updateQueue(dt);
      this.updateSteps(dt);
      this.updateHighFive(dt);
      this.updateNews();
      this.updateMood();
      this.updateFades(dt);
      this.updateOuting(cdt);
      this.updateLying();
      this.updateBody(dt);
      this.updateGuests(dt, cdt);
    }

    const walkSpeed = MOVEMENT.walkSpeed * this.base.walkSpeed;
    const walk = this.walk;
    if (!walk && this.mode === 'ground') this.chooseFacing();
    const ground = this.groundBelow();
    this.renderer.root.position.set(this.pos.x, ground, 0);
    const frozen = this.time < this.freezeUntil || (this.stage === 'asleep' && this.temper.idle.sleep.still && this.time > this.twitchUntil);
    const slowFlight = (this.mode === 'fly' || this.mode === 'carried') && this.body.carry.slow ? 0.4 : 1;
    this.renderer.update(dt * (frozen ? 0 : this.timeScale * slowFlight), {
      speed: walk ? walk.speed : 0,
      walkSpeed,
      motion: walk?.how === 'run' ? 'run' : walk ? 'walk' : 'idle',
      grounded: this.mode === 'ground',
      facing: this.facing,
      cameraYaw: 0,
      lift: Math.max(0, this.pos.y - ground),
    });
  }

  // ─── Where it stands ───────────────────────────────────────────────────────────────────────

  private surfaces(): Surface[] {
    return this.view.surfaces(this.time);
  }

  /** The floor it stands on right now (null: that floor went away — the card was closed). */
  private currentSurface(): Surface | null {
    if (this.on.kind === 'home') return this.surfaces()[0]!;
    return this.surfaces().find((s) => s.kind === this.on.kind && s.el === this.on.el) ?? null;
  }

  /** The height of the floor under the Матия (for its shadow). */
  private groundBelow(): number {
    if (this.mode === 'ground') return this.pos.y;
    let best = -Infinity;
    for (const s of this.surfaces()) if (s.y <= this.pos.y + 1e-3 && this.pos.x >= s.x0 && this.pos.x <= s.x1 && s.y > best) best = s.y;
    return Number.isFinite(best) ? best : this.pos.y;
  }

  private edgeX(side: 1 | -1): number {
    return side * (this.view.halfWidth + this.renderer.height * 0.6 + 0.4);
  }

  private atHome(): boolean {
    return this.mode === 'ground' && this.on.kind === 'home' && Math.abs(this.pos.x - this.view.homePoint().x) < 0.08;
  }

  private updateBody(dt: number): void {
    switch (this.mode) {
      case 'ground': {
        const s = this.currentSurface();
        if (!s) return this.startFall();
        if (this.on.kind === 'home') this.pos.y = this.view.homePoint().y;
        else {
          this.pos.y = s.y;
          if (this.pos.x < s.x0 - 0.1 || this.pos.x > s.x1 + 0.1) return this.startFall();
        }
        // A pulled limb drags the body along (or the sleepwalker walks after it).
        const st = this.stretch;
        if (st?.active && this.body.stretch.follow > 0) {
          const want = st.bodyX + this.body.stretch.follow * (st.target.x - st.grabX);
          const lo = this.on.kind === 'home' && !this.opts.boxed ? -Infinity : s.x0;
          const hi = this.on.kind === 'home' && !this.opts.boxed ? Infinity : s.x1;
          const to = Math.min(hi, Math.max(lo, want));
          const d = to - this.pos.x;
          if (this.body.stretch.walks && Math.abs(d) > 0.05) {
            const w = MOVEMENT.walkSpeed * this.base.walkSpeed * 0.6;
            this.pos.x += Math.sign(d) * Math.min(Math.abs(d), w * dt);
            this.walk = { dir: d > 0 ? 1 : -1, speed: w, how: 'walk' };
          } else {
            this.pos.x += d * Math.min(1, dt * 6);
            if (this.body.stretch.walks) this.walk = null;
          }
        }
        if (this.walk && !this.steps.length && !st?.active) this.walk = null;
        if (this.walk) {
          if (!this.walk.still) this.pos.x += this.walk.dir * this.walk.speed * dt;
          this.facing = this.walk.how === 'backward' ? ((-this.walk.dir) as 1 | -1) : this.walk.dir;
        }
        break;
      }
      case 'jump': {
        const j = this.jump;
        if (!j) break;
        j.t += dt;
        const u = Math.min(1, j.t / j.T);
        this.pos.x = mix(j.from.x, j.to.x, u);
        this.pos.y = mix(j.from.y, j.to.y, u) + j.arc * 4 * u * (1 - u);
        this.facing = j.to.x >= j.from.x ? 1 : -1;
        break;
      }
      case 'carried': {
        const c = this.carry;
        if (!c || !this.pointer) break;
        const w = this.view.toWorld(this.pointer.x, this.pointer.y);
        c.offset.multiplyScalar(Math.max(0, 1 - dt * 3));
        this.pos.copy(w.sub(c.offset));
        if (this.opts.boxed) this.keepInBox();
        c.history.push({ t: this.time, p: this.pos.clone() });
        while (c.history.length > 2 && c.history[0]!.t < this.time - 0.12) c.history.shift();
        const vx = c.history.length > 1 ? (this.pos.x - c.history[0]!.p.x) / Math.max(0.016, this.time - c.history[0]!.t) : 0;
        this.sway.target = Math.max(-1.3, Math.min(1.3, -vx * 0.18));
        // Held a while: wriggles, or its own way of protesting.
        if (!c.resisted && this.time - c.since > 2) {
          c.resisted = true;
          const r = this.body.carry.resist;
          if (r && r !== 'kick') this.play([r], true);
          if (r && r !== 'kick' && this.body.carry.escapes !== undefined) c.escapeAt = this.time + this.body.carry.escapes;
        }
        // Slipped out of the hand (Церетэл's poof): it is a point now, and comes back at home.
        if (c.escapeAt !== undefined && this.time >= c.escapeAt) {
          this.carry = null;
          this.sway.target = 0;
          this.pos.copy(this.view.homePoint());
          this.arrive(this.homeLanding());
        }
        break;
      }
      case 'fly':
        this.fly(dt * (this.body.carry.slow ? 0.4 : 1));
        break;
      case 'float':
        this.sway.target = 0;
        break;
      case 'hang': {
        const bar = this.view.bar(this.time);
        if (!bar) return this.startFall();
        this.pos.x = Math.min(bar.x1, Math.max(bar.x0, this.pos.x));
        // Hands on the bar: the body hangs below wherever the arms put it.
        const hs = this.renderer.handles();
        const hands = (hs.handL.y + hs.handR.y) / 2;
        this.pos.y += (bar.y - hands) * Math.min(1, dt * 10);
        this.sway.target = 0;
        break;
      }
    }
    this.sway.update(dt);
    const air = this.mode === 'carried' || this.mode === 'fly';
    this.dangleK.target = air ? 1 : 0;
    this.hangK.target = this.mode === 'hang' ? 1 : 0;
  }

  // ─── Flying ────────────────────────────────────────────────────────────────────────────────

  private startFall(): void {
    this.mode = 'fly';
    this.vel.set(0, 0, 0);
    this.walk = null;
    this.steps = [];
    this.outing = null;
    this.sitK.target = 0;
  }

  private fly(dt: number): void {
    const prevY = this.pos.y;
    this.vel.y -= GRAVITY * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.sway.target = Math.max(-1.3, Math.min(1.3, -this.vel.x * 0.12 + this.vel.y * 0.02));
    // The screen's sides and top are walls.
    const wall = this.view.halfWidth - this.renderer.height * 0.25;
    if (Math.abs(this.pos.x) > wall) {
      this.pos.x = Math.sign(this.pos.x) * wall;
      this.vel.x *= -0.55;
      this.kicks.body.impulse(Math.sign(this.vel.x) * 2);
    }
    const top = this.view.topY - this.renderer.height;
    if (this.pos.y > top && this.vel.y > 0) {
      this.pos.y = top;
      this.vel.y *= -0.4;
    }
    if (this.vel.y > 0) return;
    // In the box nothing is under the floor: let go under it, she is on it.
    const floor = this.opts.boxed ? this.surfaces()[0] : null;
    if (floor && this.pos.y <= floor.y) return this.landOn(floor, -this.vel.y);
    let land: Surface | null = null;
    for (const s of this.surfaces()) {
      if (prevY >= s.y - 1e-3 && this.pos.y <= s.y && this.pos.x >= s.x0 && this.pos.x <= s.x1 && (!land || s.y > land.y)) land = s;
    }
    if (land) this.landOn(land, -this.vel.y);
  }

  /** Where she is in DEMO, and when the next part may begin. */
  private demo = { i: -1, until: 0 };

  /** «В рамке», left alone: stands, walks, stands, runs; a gesture of hers now and then while standing. */
  private updateDemo(): void {
    if (this.press !== null || this.mode !== 'ground' || this.lying !== null || this.stretch !== null || this.sulk !== null) {
      // Hands on her: she stops; once let go, she carries on a moment later.
      if (this.press && this.steps.length) {
        this.steps = [];
        this.walk = null;
      }
      this.demo.until = Math.max(this.demo.until, this.time + 1.2);
      return;
    }
    if (this.steps.length || this.playing || this.time < this.demo.until) return;
    this.demo.i = (this.demo.i + 1) % DEMO.length;
    const phase = DEMO[this.demo.i]!;
    if (phase === 'stand' || this.reduced) {
      this.demo.until = this.time + 2.4 + Math.random() * 1.4;
      if (!this.reduced && Math.random() < 0.6) {
        this.later(0.5 + Math.random() * 0.8, () => {
          if (!this.steps.length && this.mode === 'ground' && !this.press && !this.playing) this.play([this.gesture()], false);
        });
      }
      return;
    }
    this.run([{ kind: 'onSpot', s: ON_SPOT[phase], how: phase }]);
  }

  /** One of her little gestures (the temperament's idle gags, or its emotes). */
  private gesture(): EmoteId {
    const pool = this.base.idleGags?.length ? this.base.idleGags : this.base.emotes;
    return pool[Math.floor(Math.random() * pool.length)] ?? 'wave';
  }

  /** «В рамке»: carried, she stays between the walls, under the top and on or over the floor. */
  private keepInBox(): void {
    const wall = this.view.halfWidth - this.renderer.height * 0.25;
    this.pos.x = Math.max(-wall, Math.min(wall, this.pos.x));
    this.pos.y = Math.max(this.view.homePoint().y, Math.min(this.view.topY - this.renderer.height, this.pos.y));
  }

  private landOn(s: Surface, impact: number): void {
    const carry = this.body.carry;
    this.mode = 'ground';
    this.pos.y = s.y;
    this.on = { kind: s.kind, el: s.el };
    this.vel.set(0, 0, 0);
    this.kicks.squash.impulse(-Math.min(6, impact * 0.35));
    if (carry.sleeps) {
      this.play(['goodNight'], true, true);
    } else if (impact > HARD_LANDING && !carry.feet && !this.reduced) {
      // Knocked flat, and up again (the tragic one stays down until comforted).
      this.stopAll();
      this.lying = { until: carry.lieUntilStroked ? Infinity : this.time + 1.4 };
      this.lieK.target = 1;
      if (carry.lieUntilStroked) this.renderer.spawnFx({ kind: 'glyph', text: '…' });
    } else if (carry.land) this.play([carry.land], true);
    if (!(this.on.kind === 'home')) this.returnAt = this.time + 1.6;
  }

  private updateLying(): void {
    if (this.lying && this.time >= this.lying.until) {
      this.lying = null;
      this.lieK.target = 0;
      const land = this.body.carry.land;
      if (land) this.later(0.35, () => this.play([land], true));
    }
    // Landed somewhere that isn't home: back home after a moment.
    if (this.returnAt && this.time >= this.returnAt && this.mode === 'ground' && !this.lying && !this.outing && !this.press) {
      this.returnAt = 0;
      if (!this.atHome()) this.goHome();
    }
  }

  // ─── Getting around: steps ─────────────────────────────────────────────────────────────────

  private run(steps: Step[]): void {
    this.steps = steps;
    this.stepT = 0;
    this.walk = null;
  }

  private updateSteps(dt: number): void {
    const s = this.steps[0];
    if (!s) return;
    this.stepT += dt;
    const done = () => {
      this.steps.shift();
      this.stepT = 0;
      this.walk = null;
    };
    switch (s.kind) {
      case 'wait':
        if (this.stepT >= s.s) done();
        break;
      case 'call':
        done();
        s.fn();
        break;
      case 'fade':
        this.fades[s.what] = s.to;
        this.fadeSpeed[s.what] = 1 / s.s;
        if ((s.what === 'sink' ? this.sink : this.thin) === s.to) done();
        break;
      case 'onSpot': {
        if (this.mode !== 'ground' || this.stepT >= s.s) {
          done();
          break;
        }
        const w = MOVEMENT.walkSpeed * this.base.walkSpeed;
        const dir = (this.walk?.still ? this.walk.dir : this.facing) as 1 | -1;
        // Turned round each TURN_EVERY seconds (the renderer draws the paper flip).
        const turn = Math.floor((this.stepT + dt) / TURN_EVERY) > Math.floor(this.stepT / TURN_EVERY);
        this.walk = { dir: turn ? ((-dir) as 1 | -1) : dir, speed: s.how === 'run' ? w * MOVEMENT.runMultiplier : w, how: s.how, still: true };
        break;
      }
      case 'move': {
        if (this.mode !== 'ground') {
          done();
          break;
        }
        const surf = this.currentSurface();
        const to = surf && this.on.kind !== 'home' ? Math.min(surf.x1 - 0.15, Math.max(surf.x0 + 0.15, s.to)) : s.to;
        const d = to - this.pos.x;
        const w = MOVEMENT.walkSpeed * this.base.walkSpeed;
        const speed = s.how === 'run' ? w * MOVEMENT.runMultiplier : s.how === 'slow' ? w * 0.45 : s.how === 'backward' ? w * 0.6 : w;
        if (Math.abs(d) <= Math.max(0.02, speed * dt)) {
          this.pos.x = to;
          done();
          break;
        }
        this.walk = { dir: d > 0 ? 1 : -1, speed, how: s.how };
        if (s.how === 'hop' && !this.playing && Math.random() < dt * 2) this.play(['hop'], false);
        break;
      }
      case 'jump': {
        if (!this.jump) {
          const from = this.pos.clone();
          const dist = from.distanceTo(s.to);
          this.jump = { from, to: s.to.clone(), t: 0, T: Math.min(1.1, 0.42 + dist * 0.07), arc: 0.6 + Math.max(0, s.to.y - from.y) * 0.3 };
          this.mode = 'jump';
          this.walk = null;
          this.sitK.target = 0;
          this.lieK.target = 0;
          this.hangK.target = 0;
        }
        if (this.jump.t >= this.jump.T) {
          this.pos.copy(s.to);
          this.jump = null;
          this.arrive(s.land);
          done();
        }
        break;
      }
      case 'glide': {
        this.mode = 'float';
        const d = s.to.clone().sub(this.pos);
        const speed = (s.speed ?? 2.4) * dt;
        if (d.length() <= speed) {
          this.pos.copy(s.to);
          this.arrive(s.land);
          done();
        } else {
          this.pos.add(d.setLength(speed));
          if (Math.abs(d.x) > 0.05) this.facing = d.x > 0 ? 1 : -1;
        }
        break;
      }
    }
  }

  private arrive(land: Landing): void {
    if (land.kind === 'hang') this.mode = 'hang';
    else if (land.kind === 'hover') this.mode = 'float';
    else {
      this.mode = 'ground';
      this.on = { kind: land.surf, el: land.el };
    }
  }

  private homeLanding(): Landing {
    return { kind: 'surface', surf: 'home', el: null };
  }

  /** Back to the stage: along the floor it's on, or a jump (or a glide, for the spirit). */
  private goHome(): void {
    const home = this.view.homePoint();
    this.outing = null;
    this.sitK.target = 0;
    this.lieK.target = 0;
    this.sittingByChoice = false;
    if (this.mode === 'float' || this.body.carry.floats) {
      if (this.mode !== 'ground' || this.on.kind !== 'home') return this.run([{ kind: 'glide', to: home, land: this.homeLanding() }]);
    }
    if (this.mode === 'hang') return this.run([{ kind: 'jump', to: home, land: this.homeLanding() }]);
    if (this.mode !== 'ground') return;
    if (this.on.kind === 'home') return this.run([{ kind: 'move', to: home.x, how: 'walk' }]);
    const s = this.currentSurface();
    const x = s ? Math.min(s.x1 - 0.2, Math.max(s.x0 + 0.2, home.x)) : this.pos.x;
    this.run([
      { kind: 'move', to: x, how: 'walk' },
      { kind: 'jump', to: home, land: this.homeLanding() },
    ]);
  }

  // ─── Outings to a favourite spot ───────────────────────────────────────────────────────────

  private updateOuting(cdt: number): void {
    const o = this.outing;
    if (o) {
      if (this.time >= o.until || this.stage === 'impatient' || this.stage === 'asleep') return this.goHome();
      if (this.steps.length || this.mode === 'jump') return;
      if (this.time >= o.nextEmote && !this.playing) {
        o.nextEmote = this.time + 5 + Math.random() * 4;
        const e = this.body.placeEmote;
        if (e && this.body.placeHow !== 'lie') this.play([e], false);
        if (this.body.placeHow === 'lie') this.renderer.spawnFx({ kind: 'glyph', text: 'z' });
      }
      // Pacing the top of a button; the fidget changes spots.
      if (this.body.placeHow === 'walk' && this.mode === 'ground' && this.time >= o.nextMove) {
        o.nextMove = this.time + 1.5;
        const to = Math.abs(this.pos.x - o.lo) < Math.abs(this.pos.x - o.hi) ? o.hi : o.lo;
        this.run([{ kind: 'move', to, how: 'walk' }]);
      }
      if (o.place === 'wander' && this.time >= o.nextMove) {
        o.nextMove = this.time + 10;
        this.goTo(this.pickWander(), o.until);
      }
      return;
    }
    this.nextOuting -= cdt / this.clockMul;
    if (this.nextOuting > 0) return;
    this.nextOuting = (35 + Math.random() * 25) / this.clockMul;
    const free = this.atHome() && !this.steps.length && !this.playing && !this.press && !this.sulk && !this.privately && this.away === 'no' && (this.stage === 'awake' || this.stage === 'bored');
    if (!free || this.reduced) return;
    const place = window.innerWidth < 640 ? 'title' : this.body.place === 'wander' ? this.pickWander() : this.body.place;
    this.goTo(place, this.time + (14 + Math.random() * 8) / this.clockMul, this.body.place);
  }

  private pickWander(): Place {
    const all: Place[] = ['title', 'chip', 'buttons', 'guestbook', 'peek', 'news'];
    return all[Math.floor(Math.random() * all.length)]!;
  }

  private surfaceOf(kind: SurfaceKind, which = 0): Surface | null {
    return this.surfaces().filter((s) => s.kind === kind)[which] ?? null;
  }

  /** Walks, jumps or glides to a spot on the page and stays there a while. */
  goTo(place: Place, until: number, as: Place = place): void {
    this.sitK.target = 0;
    this.lieK.target = 0;
    const how = this.body.placeHow;
    const home = this.view.homePoint();
    const land = (s: Surface): Landing => ({ kind: 'surface', surf: s.kind, el: s.el });
    const onto = (s: Surface, u: number) => new THREE.Vector3(mix(s.x0 + 0.3, s.x1 - 0.3, u), s.y, 0);
    let steps: Step[] | null = null;
    let lo = 0;
    let hi = 0;
    // A floor too close to the top of the screen would cut the head off.
    const roof = this.view.toWorld(0, 0).y - this.renderer.height * 1.15;
    const pick = (kinds: SurfaceKind[]) => kinds.map((k) => this.surfaceOf(k)).find((s) => s && s.y < roof) ?? null;
    switch (place) {
      case 'guestbook':
      case 'chip':
      case 'title':
      case 'news': {
        const s = place === 'guestbook' ? pick(['guestbook', 'chip']) : place === 'news' ? pick(['news', 'title']) : pick([place, 'title']);
        if (!s) break;
        const p = onto(s, place === 'title' ? 0.2 + Math.random() * 0.6 : 0.3);
        steps = [{ kind: 'jump', to: p, land: land(s) }];
        break;
      }
      case 'buttons':
      case 'doorman': {
        const s = this.surfaceOf('button');
        if (!s) break;
        lo = s.x0 + 0.3;
        hi = s.x1 - 0.3;
        steps = [{ kind: 'jump', to: onto(s, place === 'doorman' ? 0.97 : 0.15), land: land(s) }];
        break;
      }
      case 'hang': {
        const bar = this.view.bar(this.time);
        if (!bar) break;
        const x = mix(bar.x0, bar.x1, 0.3);
        steps = [{ kind: 'jump', to: new THREE.Vector3(x, bar.y - this.renderer.height * 1.05, 0), land: { kind: 'hang' } }];
        break;
      }
      case 'peek': {
        const side = Math.random() < 0.5 ? -1 : 1;
        steps = [{ kind: 'move', to: side * (this.view.halfWidth - this.renderer.height * 0.12), how: 'walk' }];
        break;
      }
      case 'chair':
        steps = [{ kind: 'move', to: home.x + this.renderer.height * 1.2, how: 'walk' }];
        break;
      case 'hover': {
        const s = pick(['title']);
        if (!s) break;
        steps = [{ kind: 'glide', to: new THREE.Vector3(mix(s.x0, s.x1, 0.5), s.y + this.renderer.height * 0.5, 0), land: { kind: 'hover' } }];
        break;
      }
      case 'wander':
        return this.goTo(this.pickWander(), until, 'wander');
    }
    if (!steps) return;
    steps.push({
      kind: 'call',
      fn: () => {
        if (!this.outing) return;
        if (how === 'sit') {
          this.sitKind = place === 'chair' ? 'chair' : this.on.kind === 'home' ? 'floor' : 'edge';
          this.sitK.target = 1;
        } else if (how === 'lie') this.lieK.target = 1;
      },
    });
    this.outing = { place: as, until, nextEmote: this.time + 2, nextMove: this.time + 2, lo, hi };
    this.run(steps);
  }

  // ─── Input ─────────────────────────────────────────────────────────────────────────────────

  private listen(): void {
    const on = (target: Window | Document, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };
    on(window, 'pointermove', (e: PointerEvent) => this.onMove(e), { capture: true, passive: true });
    on(window, 'pointerdown', (e: PointerEvent) => this.onDown(e), { capture: true });
    on(window, 'pointerup', (e: PointerEvent) => this.onUp(e), { capture: true });
    on(window, 'pointercancel', () => this.endPress(true), { capture: true });
    on(window, 'click', (e: MouseEvent) => {
      if (!this.swallowClick) return;
      this.swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    }, { capture: true });
    // A finger on the Матия mustn't scroll or zoom the page.
    on(window, 'touchstart', (e: TouchEvent) => {
      const t = e.touches[0];
      if (t && (this.partAt(t.clientX, t.clientY) || this.guestAt(t.clientX, t.clientY))) e.preventDefault();
    }, { capture: true, passive: false });
    on(window, 'touchmove', (e: TouchEvent) => {
      if (this.press?.part || this.press?.guest) e.preventDefault();
    }, { capture: true, passive: false });
    on(window, 'keydown', () => this.activity());
    on(window, 'resize', () => this.view.invalidate());
    on(window, 'scroll', () => this.view.invalidate(), { capture: true, passive: true });
    on(document, 'mouseout', (e: MouseEvent) => {
      if (!e.relatedTarget) {
        this.pointerInside = false;
        this.outSince = this.time;
      }
    });
    on(document, 'visibilitychange', () => {
      if (document.hidden) this.hiddenAt = performance.now();
      else if (this.hiddenAt !== null) {
        const away = ((performance.now() - this.hiddenAt) / 1000) * this.clockMul;
        this.hiddenAt = null;
        if (away >= UNWATCHED_S) this.startPrivate();
      }
    });
  }

  /** The body part of the active Матия under a page point. */
  partAt(clientX: number, clientY: number): BodyPartId | null {
    if (!this.renderer.root.visible || this.away === 'gone') return null;
    if (document.querySelector('[role="dialog"]')) return null;
    return this.renderer.pickPart(this.view.raycaster(clientX, clientY));
  }

  private guestAt(clientX: number, clientY: number): Guest | null {
    if (document.querySelector('[role="dialog"]')) return null;
    const ray = this.view.raycaster(clientX, clientY);
    return this.guests.find((g) => g.state !== 'out' && g.state !== 'gone' && g.hit(ray)) ?? null;
  }

  private setCursor(grab: boolean, grabbing: boolean): void {
    const html = document.documentElement.classList;
    html.toggle('hm-grab', grab && !grabbing);
    html.toggle('hm-grabbing', grabbing);
  }

  /** A window (the "What's new" card, a dialog, a toast) covers the Матия at this point. */
  private covered(x: number, y: number): boolean {
    return !!document.elementFromPoint(x, y)?.closest('.whats-new, .whats-new-btn, .tut-corner, .dialog-backdrop, .toasts');
  }

  private onDown(e: PointerEvent): void {
    if (this.held) return;
    this.pointer = { x: e.clientX, y: e.clientY };
    this.activity();
    if (this.covered(e.clientX, e.clientY)) return;
    const part = this.partAt(e.clientX, e.clientY);
    const guest = part ? null : this.guestAt(e.clientX, e.clientY);
    const nearHand = !part && !guest && this.highFive.up;
    if (!part && !guest && !nearHand) {
      // A click on the empty stage calls the Матия home from wherever it went.
      const r = this.home.getBoundingClientRect();
      if (this.outing && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) this.goHome();
      return;
    }
    this.press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: performance.now(), part, guest, moved: 0, stroke: 0, squeezing: false, pulled: false };
    if (part || guest) {
      e.preventDefault();
      e.stopPropagation();
      this.swallowClick = true;
      this.setCursor(true, true);
    }
  }

  private onMove(e: PointerEvent): void {
    if (this.held) return;
    this.pointer = { x: e.clientX, y: e.clientY };
    this.pointerInside = true;
    this.activity();
    const p = this.press;
    if (!p || p.id !== e.pointerId) {
      const over = !this.covered(e.clientX, e.clientY) && (!!this.partAt(e.clientX, e.clientY) || !!this.guestAt(e.clientX, e.clientY));
      if (over !== this.hovering) {
        this.hovering = over;
        this.setCursor(over, false);
      }
      return;
    }
    const d = Math.hypot(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX;
    p.y = e.clientY;
    p.moved += d;
    if (!p.part) return;
    const zone = ZONES[p.part];
    const w = this.view.toWorld(e.clientX, e.clientY);
    if (p.pulled) {
      if (this.stretch?.active) this.stretch.target.copy(w);
      return;
    }
    if (p.moved < TAP_PX) return;
    const far = Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > PULL_PX;
    if (zone === 'arms' || zone === 'legs' || zone === 'tail' || (zone === 'head' && far)) {
      p.pulled = true;
      this.startStretch(p.part, w);
      return;
    }
    if (zone === 'torso' && far) {
      p.pulled = true;
      this.pickUp(w);
      return;
    }
    // Stroking: slow strokes over the head or the body.
    const under = this.partAt(e.clientX, e.clientY);
    if (under && (ZONES[under] === 'head' || ZONES[under] === 'torso')) {
      p.stroke += d;
      if (p.stroke >= STROKE_PX && this.time - this.lastStroke > 1.4) {
        p.stroke = 0;
        this.lastStroke = this.time;
        this.onStroke(ZONES[under]);
      }
    }
  }

  private onUp(e: PointerEvent): void {
    const p = this.press;
    if (!p || p.id !== e.pointerId) return;
    if (p.part || p.guest) e.stopPropagation();
    const ms = performance.now() - p.t0;
    if (p.guest) {
      if (p.moved < TAP_PX * 2) this.opts.onChoose?.(p.guest.id);
    } else if (p.squeezing) {
      p.squeezing = false;
      this.releaseSqueeze();
    } else if (p.pulled) {
      if (this.stretch?.active) this.releaseStretch(false);
      if (this.mode === 'carried') this.throwIt();
    } else if (p.part && ms < TAP_MS && p.moved < TAP_PX) this.onPoke(p.part, e.clientX);
    else if (!p.part && this.highFive.up) this.clap();
    this.endPress(false);
  }

  private endPress(cancel: boolean): void {
    if (this.press?.squeezing) this.releaseSqueeze();
    if (cancel && this.stretch?.active) this.releaseStretch(false);
    if (cancel && this.mode === 'carried') this.throwIt();
    this.press = null;
    this.squeeze.target = 0;
    this.setCursor(this.hovering, false);
  }

  /** Any sign of life from the player. */
  private activity(): void {
    this.idleFor = 0;
    if (this.privately && this.time - this.privately.since > 1.2) this.caught();
    if (this.stage === 'asleep' || this.stage === 'deep') this.tryWake();
    else if (this.away === 'gone' || this.away === 'leaving') this.comeBack();
    else {
      this.stage = 'awake';
      if (this.sittingByChoice) {
        this.sittingByChoice = false;
        this.sitK.target = 0;
      }
    }
  }

  // ─── Pokes, strokes, sulks ─────────────────────────────────────────────────────────────────

  private onPoke(part: BodyPartId, clientX: number): void {
    const t = this.temper.touch;
    const zone = ZONES[part];
    const react = () => {
      if (this.sulk) {
        this.pokeDuringSulk();
        return;
      }
      if (this.playing?.hold) this.stopAll();
      this.kick(part, clientX);
      if (t.onPoke === 'ring') this.renderer.spawnFx({ kind: 'ring' });
      const level = this.pokes.poke(this.time);
      if (t.onPoke === 'count') this.renderer.spawnFx({ kind: 'glyph', text: String(level) });
      if (this.lying || this.mode !== 'ground') return;
      const rhythm = this.pokes.rhythm();
      if (t.loves.gesture === 'rhythm') {
        if (rhythm === 'started') return this.act(t.loves.act, true);
        if (rhythm === 'broken') return this.act(t.hates.act, true);
      }
      if (level === 2) this.play([this.randomOwn()], false);
      else if (level === 3) this.act(this.zoneAct(zone, 'poke'), false);
      else if (level === 6) this.act(t.annoyed, true);
      else if (level >= 10) {
        this.pokes.reset();
        this.act(t.finale, true);
        this.afterQueue = () => this.startSulk();
      }
    };
    if (t.delay) this.later(t.delay, react);
    else react();
  }

  private zoneAct(zone: Zone, gesture: 'poke' | 'stroke'): Act {
    const t = this.temper.touch;
    if (t.loves.gesture === gesture && t.loves.zones.includes(zone)) return t.loves.act;
    if (t.hates.zones.includes(zone)) return t.hates.act;
    return gesture === 'stroke' ? { emotes: ['nod'] } : { emotes: [this.randomOwn()] };
  }

  private onStroke(zone: Zone): void {
    const react = () => {
      this.pokes.reset();
      // Comforted: up from the floor (the tragic one only gets up for this).
      if (this.lying) {
        this.lying = { until: this.time };
        const m = this.temper.touch.makeUp;
        if (m.by !== 'never' && m.then) this.later(0.5, () => this.play([m.then!], true));
        return;
      }
      if (this.sulk) {
        if (this.temper.touch.makeUp.by !== 'never') this.makeUp();
        return;
      }
      if (this.mode === 'ground') this.act(this.zoneAct(zone, 'stroke'), true);
    };
    if (this.temper.touch.delay) this.later(this.temper.touch.delay, react);
    else react();
  }

  private pokeDuringSulk(): void {
    const t = this.temper.touch;
    if (t.sulkAct && !this.playing) this.act(t.sulkAct, false);
    const m = t.makeUp;
    this.sulkPokes.push(this.time);
    this.sulkPokes = this.sulkPokes.slice(-Math.max(3, m.by === 'pokes' ? m.count : 0));
    const iv = this.sulkPokes.slice(1).map((x, i) => x - this.sulkPokes[i]!);
    if (m.by === 'pokes') {
      if (this.sulkPokes.length >= m.count) this.makeUp();
      else if (m.poke && !this.playing) this.play([m.poke], false);
      return;
    }
    if (m.by === 'slowPokes' && iv.length >= 1 && iv.at(-1)! >= 1.4 && iv.at(-1)! <= 4) this.makeUp();
    if (m.by === 'rhythm' && iv.length >= 2 && Math.abs(iv[0]! - iv[1]!) <= 0.15 * Math.max(iv[0]!, iv[1]!) && iv[0]! < 1.3) this.makeUp();
  }

  private startSulk(): void {
    const t = this.temper.touch;
    if (t.noSulk === 'hyper') {
      this.hyperUntil = this.time + 15;
      return;
    }
    if (t.noSulk === 'sleep') {
      this.play(['goodNight'], true, true);
      return;
    }
    if (t.noSulk) return;
    const m = t.makeUp;
    this.sulk = { until: this.time + (m.by === 'time' ? m.after : 40) / this.clockMul, by: m.by };
    this.sulkPokes = [];
  }

  private makeUp(): void {
    const m = this.temper.touch.makeUp;
    this.sulk = null;
    this.pokes.reset();
    if (m.by !== 'never' && m.then) this.play([m.then], true);
  }

  private kick(part: BodyPartId, clientX: number): void {
    const head = this.view.toScreen(this.renderer.handles().neck);
    const side = clientX >= (head?.x ?? clientX) ? 1 : -1;
    const mirror = this.facing * this.renderer.artForward;
    const s = side * mirror * (this.reduced ? 0.5 : 1);
    const k = this.kicks;
    switch (part) {
      case 'head':
        k.head.impulse(s * 4.5);
        k.body.impulse(s * 0.8);
        break;
      case 'torso':
        k.body.impulse(s * 2.2);
        k.squash.impulse(-1.4);
        break;
      case 'leftArm':
        k.armL.impulse(s * 7);
        break;
      case 'rightArm':
        k.armR.impulse(s * 7);
        break;
      case 'leftLeg':
        k.legL.impulse(s * 4);
        k.squash.impulse(-0.6);
        break;
      case 'rightLeg':
        k.legR.impulse(s * 4);
        k.squash.impulse(-0.6);
        break;
      case 'tail':
        k.tail.impulse(s * 9);
        break;
    }
  }

  private updateSqueezeHold(): void {
    const p = this.press;
    if (!p || p.squeezing || p.pulled || !p.part || p.moved >= TAP_PX) return;
    if (ZONES[p.part] !== 'torso' && ZONES[p.part] !== 'head') return;
    if (performance.now() - p.t0 < SQUEEZE_MS) return;
    p.squeezing = true;
    this.squeeze.target = 1;
  }

  private releaseSqueeze(): void {
    this.squeeze.target = 0;
    this.kicks.squash.impulse(3);
    if (!this.sulk && this.mode === 'ground') this.play(['hop'], true);
  }

  // ─── Stretching (Mario 64) ─────────────────────────────────────────────────────────────────

  private snapToken(back: SnapBack): { stiffness: number; damping: number } {
    if (back === 'critical') return { stiffness: 300, damping: 2 * Math.sqrt(300) };
    if (back === 'stepped') return { stiffness: 300, damping: 30 };
    return back;
  }

  private startStretch(part: BodyPartId, w: THREE.Vector3): void {
    const key: LimbKey | 'head' | 'tail' = LIMB_OF[part] ?? (part === 'tail' ? 'tail' : 'head');
    const token = this.snapToken(this.body.stretch.back);
    this.stretch = {
      key,
      active: true,
      target: w.clone(),
      history: [],
      start: w.clone(),
      angle: new Spring(0, token),
      scale: new Spring(1, token),
      k: new Spring(0, { stiffness: 260, damping: 32 }),
      bend: 0,
      prevAngle: null,
      bodyX: this.pos.x,
      grabX: w.x,
      maxSeen: 1,
      stepAt: 0,
      stepsLeft: 3,
      lastGlyph: '',
      glyphAt: 0,
    };
    this.stretch.k.snap(1);
    this.sitK.target = 0;
    this.sittingByChoice = false;
    const during = this.body.stretch.during;
    if (during && this.mode === 'ground') this.play([during], true);
  }

  private releaseStretch(snapped: boolean): void {
    const st = this.stretch;
    if (!st || !st.active) return;
    st.active = false;
    this.walk = null;
    const b = this.body.stretch;
    if (!b.noRecoil) {
      const dir = Math.sign(st.target.x - this.pos.x) || 1;
      this.kicks.body.impulse(-dir * this.facing * this.renderer.artForward * (snapped ? 5 : 3));
    }
    if (b.ring) this.renderer.spawnFx({ kind: 'ring' });
    if (st.maxSeen > 1.8 && !snapped && this.mode === 'ground') this.kicks.squash.impulse(4);
    if (snapped) {
      // Slipped out of the hand: the limb whips back.
      st.scale.velocity -= 8;
      if (b.snap && this.mode === 'ground') this.play([b.snap], true);
      if (this.press) this.press.pulled = true;
    } else if (b.release && this.mode === 'ground') {
      const rel = b.release;
      this.later(0.45, () => this.play([rel], true));
    }
  }

  /** The pulled limb, laid over the pose. */
  private applyStretch(p: Pose, dt: number, rig: Rig): void {
    const st = this.stretch;
    if (!st) return;
    const b = this.body.stretch;
    st.history.push({ t: this.time, p: st.target.clone() });
    while (st.history.length > 2 && st.history[0]!.t < this.time - (b.lag ?? 0) - 0.05) st.history.shift();
    const target = b.lag ? st.history[0]!.p : st.target;
    const k = Math.max(0, Math.min(1, st.k.update(dt)));
    if (st.key === 'head' || st.key === 'tail') {
      if (st.active) {
        // Measured in the world from where it was grabbed, not in the torso's own space: the pull
        // tilts and stretches the torso, and a target read through it would chase itself (jitter).
        const h = Math.max(0.3, this.renderer.height);
        const up = (target.y - st.start.y) / h;
        // Pose angles are in the artwork's space: a mirrored figure turns the other way.
        const side = ((target.x - st.start.x) / h) * this.facing * this.renderer.artForward;
        const wantScale = Math.max(0.8, Math.min(1.5, 1 + up * 0.8));
        const wantAngle = Math.max(-0.9, Math.min(0.9, -side * (st.key === 'tail' ? 3 : 1.2)));
        // A little smoothing, so a shaky hand doesn't shake the Матия.
        const f = Math.min(1, dt * 22);
        st.scale.snap(mix(st.scale.value, wantScale, f));
        st.angle.snap(mix(st.angle.value, wantAngle, f));
      } else this.settleStretch(dt);
      if (st.key === 'head') {
        p.squash *= mix(1, st.scale.value, k);
        p.headY += (st.scale.value - 1) * 0.15 * k;
        p.bodyRot += st.angle.value * k;
      } else p.tail += st.angle.value * 1.5 * k;
      this.endStretchIfDone(k);
      return;
    }
    const key = st.key;
    const limb = key === 'armL' ? rig.armL : key === 'armR' ? rig.armR : key === 'legL' ? rig.legL : rig.legR;
    const natA = p[key];
    const natS = p[SCALE_OF[key]];
    if (st.active) {
      const t = this.renderer.toTorso(target);
      const dx = t.x - limb.x;
      const dy = t.y - limb.y;
      let a = Math.atan2(dx, -dy);
      // Legs are straightened against the torso's tilt afterwards; pre-compensate.
      if (key === 'legL' || key === 'legR') a += p.bodyRot * p.plantLegs;
      a = natA + Math.atan2(Math.sin(a - natA), Math.cos(a - natA));
      const sc = Math.max(0.6, Math.hypot(dx, dy) / limb.length);
      st.maxSeen = Math.max(st.maxSeen, sc);
      // Rubber hose: the middle lags behind the hand, so the limb curves against the motion.
      if (st.prevAngle !== null && dt > 0) st.bend = mix(st.bend, Math.max(-1.2, Math.min(1.2, -((a - st.prevAngle) / dt) * 0.07)), Math.min(1, dt * 10));
      st.prevAngle = a;
      st.angle.snap(a);
      st.scale.snap(sc);
      if (b.count && sc >= 1.15) {
        const g = sc.toFixed(1);
        if (g !== st.lastGlyph && this.time - st.glyphAt > 0.3) {
          st.lastGlyph = g;
          st.glyphAt = this.time;
          this.renderer.spawnFx({ kind: 'glyph', text: g });
        }
      }
      if (sc > b.max) this.releaseStretch(true);
    } else {
      st.angle.target = natA;
      st.scale.target = 1;
      st.bend = mix(st.bend, 0, Math.min(1, dt * 6));
      this.settleStretch(dt);
    }
    p[key] = mix(natA, st.angle.value, k);
    p[SCALE_OF[key]] = mix(natS, Math.max(0.5, st.scale.value), k);
    p[BEND_OF[key]] = mix(p[BEND_OF[key]], st.bend, k);
    // A stretched leg lifts the body a little rather than sinking into the floor.
    if (key === 'legL' || key === 'legR') p.bodyY += Math.max(0, Math.cos(p[key]) * (Math.max(1, st.scale.value) - 1) * limb.length * 0.2) * k;
    this.endStretchIfDone(k);
  }

  private settleStretch(dt: number): void {
    const st = this.stretch!;
    if (this.body.stretch.back === 'stepped') {
      // Three jerks back, no smooth spring at all.
      if (this.time >= st.stepAt && st.stepsLeft > 0) {
        st.stepAt = this.time + 0.13;
        const f = (st.stepsLeft - 1) / st.stepsLeft;
        st.scale.snap(st.scale.target + (st.scale.value - st.scale.target) * f);
        st.angle.snap(st.angle.target + (st.angle.value - st.angle.target) * f);
        st.stepsLeft--;
      }
      return;
    }
    const slow = this.body.carry.slow ? 0.6 : 1;
    st.scale.update(dt * slow);
    st.angle.update(dt * slow);
  }

  private endStretchIfDone(k: number): void {
    const st = this.stretch!;
    if (st.active) return;
    const settled = Math.abs(st.scale.value - st.scale.target) < 0.01 && Math.abs(st.scale.velocity) < 0.05 && Math.abs(st.angle.value - st.angle.target) < 0.02;
    if (settled || (this.body.stretch.back === 'stepped' && st.stepsLeft === 0)) st.k.target = 0;
    else st.k.target = 1;
    if (st.k.target === 0 && k < 0.02) this.stretch = null;
  }

  // ─── Carried and thrown ────────────────────────────────────────────────────────────────────

  private pickUp(w: THREE.Vector3): void {
    this.stopAll();
    this.steps = [];
    this.walk = null;
    this.outing = null;
    this.lying = null;
    this.lieK.target = 0;
    this.sitK.target = 0;
    this.sittingByChoice = false;
    this.mode = 'carried';
    this.carry = { offset: w.clone().sub(this.pos), history: [], since: this.time, resisted: false };
  }

  private throwIt(): void {
    const c = this.carry;
    this.carry = null;
    if (!c) return;
    const h = c.history;
    const v = new THREE.Vector3();
    if (h.length > 1) v.copy(h.at(-1)!.p).sub(h[0]!.p).divideScalar(Math.max(0.016, h.at(-1)!.t - h[0]!.t));
    if (v.length() > MAX_THROW) v.setLength(MAX_THROW);
    if (this.reduced) v.set(0, 0, 0);
    const carry = this.body.carry;
    if (carry.floats) {
      // Stays where it was let go, then drifts home.
      this.mode = 'float';
      this.renderer.spawnFx({ kind: 'ring' });
      this.run([{ kind: 'wait', s: 0.8 }, { kind: 'glide', to: this.view.homePoint(), land: this.homeLanding(), speed: 1.6 }]);
      return;
    }
    if (carry.stepsDown && v.length() < 8) {
      // An invisible step in the air, and down the invisible stairs.
      this.mode = 'float';
      const below = this.groundBelow();
      const s = this.surfaces().filter((x) => x.y <= this.pos.y + 1e-3 && this.pos.x >= x.x0 && this.pos.x <= x.x1).sort((a, b) => b.y - a.y)[0];
      this.run([
        { kind: 'wait', s: 0.6 },
        { kind: 'glide', to: new THREE.Vector3(this.pos.x, below, 0), land: s ? { kind: 'surface', surf: s.kind, el: s.el } : this.homeLanding(), speed: 1.3 },
        { kind: 'call', fn: () => this.play(['tipHat'], true) },
      ]);
      return;
    }
    this.mode = 'fly';
    this.vel.copy(v);
  }

  // ─── High five ─────────────────────────────────────────────────────────────────────────────

  private updateHighFive(dt: number): void {
    this.updateSqueezeHold();
    const hf = this.highFive;
    const spec = this.temper.highFive;
    const awake = this.stage === 'awake' || this.stage === 'bored' || this.stage === 'impatient';
    const ready = this.mode === 'ground' && this.away === 'no' && !this.walk && !this.sulk && awake && !this.playing && !spec?.skip && !this.privately && !this.lying && !this.stretch;
    const at = this.press && !this.press.part ? { x: this.press.x, y: this.press.y } : this.pointer;
    let near = false;
    let nearHome = false;
    if (ready && at && this.pointerInside) {
      const hands = this.renderer.handles();
      for (const hand of [hands.handL, hands.handR]) {
        const s = this.view.toScreen(hand);
        if (!s) continue;
        const d = Math.hypot(s.x - at.x, s.y - at.y);
        if (d < HIGH_FIVE_PX && !this.partAt(at.x, at.y)) near = true;
        if (d < HIGH_FIVE_PX * 2.5) nearHome = true;
      }
    }
    hf.near = near || (hf.up && ready && nearHome) ? hf.near + dt : 0;
    const up = hf.near >= HIGH_FIVE_S;
    if (up !== hf.up) {
      hf.up = up;
      this.raise.target = up ? 1 : 0;
    }
  }

  private clap(): void {
    const spec = this.temper.highFive;
    this.highFive = { near: 0, up: false };
    this.raise.target = 0;
    this.renderer.spawnFx({ kind: 'glyph', text: '✦' });
    if (spec?.ring) this.renderer.spawnFx({ kind: 'ring' });
    this.kicks.armR.impulse(-3);
    if (this.sulk && this.temper.touch.makeUp.by === 'highFive') this.makeUp();
    else this.play([spec?.emote ?? 'hop'], true);
  }

  // ─── Emote queue ───────────────────────────────────────────────────────────────────────────

  private randomOwn(): EmoteId {
    const list = this.base.emotes.filter((id) => id !== this.playing?.id);
    const pool = list.length ? list : this.base.emotes;
    return pool[Math.floor(Math.random() * pool.length)] ?? 'wave';
  }

  private play(ids: EmoteId[], interrupt: boolean, hold = false): void {
    if (!ids.length) return;
    if (interrupt) {
      this.queue = [];
      this.afterQueue = null;
      this.playing = null;
      this.renderer.stopEmote();
    } else if (this.playing && this.queue.length >= 1) return;
    ids.forEach((id, i) => this.queue.push({ id, hold: hold && i === ids.length - 1 }));
    if (interrupt) this.nextFromQueue();
  }

  private act(a: Act, interrupt: boolean): void {
    if (a.glyph) this.renderer.spawnFx({ kind: 'glyph', text: a.glyph });
    if (a.ring) this.renderer.spawnFx({ kind: 'ring' });
    if (a.calm) this.calmUntil = this.time + a.calm;
    if (a.wobble && !this.reduced) this.wobbleUntil = this.time + a.wobble;
    const run = !this.reduced && !this.opts.boxed && (a.lap || a.flee) && this.atHome();
    if (run) {
      this.stopAll();
      if (a.lap) this.lap();
      else this.flee();
      if (a.emotes?.length) this.steps.push({ kind: 'call', fn: () => this.play(a.emotes!, true, !!a.hold) });
    } else if (a.emotes?.length) this.play(a.emotes, interrupt, !!a.hold);
  }

  private nextFromQueue(): void {
    const next = this.queue.shift();
    if (!next) {
      this.playing = null;
      const after = this.afterQueue;
      this.afterQueue = null;
      after?.();
      return;
    }
    const def = GAME_EMOTES[next.id];
    this.playing = { id: next.id, t: 0, loop: !!def?.loop, hold: next.hold };
    this.renderer.playEmote(next.id);
  }

  private updateQueue(dt: number): void {
    const p = this.playing;
    if (!p) {
      if (this.queue.length) this.nextFromQueue();
      else if (this.afterQueue && !this.walk && !this.steps.length) this.nextFromQueue();
      return;
    }
    p.t += dt * this.timeScale;
    if (p.loop && !p.hold && p.t > LOOP_FOR) this.renderer.stopEmote();
    if (this.renderer.emote !== p.id) this.nextFromQueue();
  }

  private stopAll(): void {
    this.queue = [];
    this.afterQueue = null;
    this.playing = null;
    this.renderer.stopEmote();
  }

  // ─── Running off and back ──────────────────────────────────────────────────────────────────

  private updateFades(dt: number): void {
    const step = (v: number, target: number, speed: number) => (v < target ? Math.min(target, v + dt * speed) : Math.max(target, v - dt * speed));
    this.sink = step(this.sink, this.fades.sink, this.fadeSpeed.sink);
    this.thin = step(this.thin, this.fades.thin, this.fadeSpeed.thin);
    this.renderer.root.visible = this.thin < 0.999 && this.sink < 0.999 && this.away !== 'gone';
    const target = this.stage === 'asleep' && this.temper.idle.sleep.opacity ? this.temper.idle.sleep.opacity : 1;
    const o = step(this.shownOpacity, target, 1.2);
    if (o !== this.shownOpacity) {
      this.shownOpacity = o;
      this.renderer.setOpacity(o);
    }
  }

  private lap(): void {
    const home = this.view.homePoint().x;
    const e = Math.min(this.view.halfWidth * 0.8, this.renderer.height * 2.5) * (Math.random() < 0.5 ? -1 : 1);
    this.run([
      { kind: 'move', to: home + e, how: 'run' },
      { kind: 'move', to: home - e * 0.5, how: 'run' },
      { kind: 'move', to: home, how: 'run' },
    ]);
  }

  private flee(): void {
    const side: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
    const peek = side * (this.view.halfWidth - this.renderer.height * 0.12);
    this.run([
      { kind: 'move', to: this.edgeX(side), how: 'run' },
      { kind: 'wait', s: 2.5 },
      { kind: 'move', to: peek, how: 'walk' },
      { kind: 'wait', s: 1.4 },
      { kind: 'move', to: this.view.homePoint().x, how: 'walk' },
    ]);
  }

  private leave(): void {
    const how = this.reduced ? 'stay' : this.temper.idle.leave.how;
    if (how === 'stay') return;
    this.away = 'leaving';
    this.stopAll();
    const first = this.temper.idle.leave.first;
    const side: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
    const steps: Step[] = [];
    if (first) {
      steps.push({ kind: 'call', fn: () => this.play([first], true) });
      steps.push({ kind: 'wait', s: (GAME_EMOTES[first]?.seconds ?? 1.5) + 0.2 });
    }
    if (how === 'sink') steps.push({ kind: 'fade', what: 'sink', to: 1, s: 2.2 });
    else if (how === 'thin') steps.push({ kind: 'fade', what: 'thin', to: 1, s: 1 });
    else steps.push({ kind: 'move', to: this.edgeX(side), how });
    steps.push({ kind: 'call', fn: () => (this.away = 'gone') });
    this.run(steps);
    this.leftSide = side;
  }

  private comeBack(): void {
    if (this.away === 'coming' || this.away === 'no') return;
    const wasGone = this.away === 'gone';
    this.away = 'coming';
    this.stopAll();
    this.stage = 'awake';
    const back = this.temper.idle.back;
    const side = back.otherSide && wasGone ? (-this.leftSide as 1 | -1) : this.leftSide;
    const home = this.view.homePoint().x;
    const steps: Step[] = [];
    if (wasGone) steps.push({ kind: 'wait', s: 0.5 + Math.random() });
    const how: ComeHow = back.how;
    if (this.sink > 0 || how === 'rise') steps.push({ kind: 'fade', what: 'sink', to: 0, s: 1.8 });
    if (this.thin > 0 || how === 'condense') steps.push({ kind: 'fade', what: 'thin', to: 0, s: 0.8 });
    const walks = how !== 'rise' && how !== 'condense';
    if (Math.abs(this.pos.x - home) > 0.01 || (wasGone && walks)) {
      if (wasGone && walks) steps.push({ kind: 'call', fn: () => (this.pos.x = this.edgeX(side)) });
      if (how === 'peek') {
        const peek = side * (this.view.halfWidth - this.renderer.height * 0.12);
        steps.push({ kind: 'move', to: peek, how: 'walk' }, { kind: 'wait', s: 1.4 });
      }
      const gait = how === 'peek' || !walks ? 'walk' : how;
      steps.push({ kind: 'move', to: home, how: gait });
    }
    steps.push({
      kind: 'call',
      fn: () => {
        this.away = 'no';
        if (back.emote) this.play([back.emote], true);
      },
    });
    this.run(steps);
  }

  // ─── Idle ladder ───────────────────────────────────────────────────────────────────────────

  private get tempo(): number {
    return this.temper.idle.tempo * (isNight() ? 0.7 : 1);
  }

  private updateLadder(cdt: number): void {
    if (this.privately || this.away === 'leaving' || this.away === 'coming') return;
    if (this.sulk && this.time > this.sulk.until) this.makeUp();
    this.idleFor += cdt;
    const busy = this.press !== null || this.walk !== null || this.steps.length > 0 || this.mode !== 'ground' || this.lying !== null;
    if (busy) this.idleFor = Math.min(this.idleFor, 1);
    const stage = idleStage(this.idleFor, this.tempo);
    const idle = this.temper.idle;
    if (stage === 'bored' && this.stage === 'awake') {
      this.stage = 'bored';
      // Now and then it sits down and just watches the cursor.
      if (this.atHome() && !this.reduced && Math.random() < 0.5 && !idle.sleep.still) {
        this.sitKind = 'floor';
        this.sitK.target = 1;
        this.sittingByChoice = true;
      }
    }
    if (stage === 'impatient' && (this.stage === 'awake' || this.stage === 'bored')) {
      this.stage = 'impatient';
      this.nextImpatient = this.time + 0.5;
      if (this.sittingByChoice) {
        this.sittingByChoice = false;
        this.sitK.target = 0;
      }
    }
    if (!this.atHome() && (stage === 'asleep' || stage === 'gone')) {
      if (!this.outing && !this.steps.length && this.mode === 'ground') this.goHome();
      return;
    }
    if (stage === 'asleep' && (this.stage === 'impatient' || this.stage === 'bored' || this.stage === 'awake')) this.fallAsleep();
    if (stage === 'gone' && this.stage === 'asleep' && this.away === 'no') {
      this.stage = 'deep';
      if (idle.leave.how === 'stay' || this.reduced) this.nextSleepEmote = this.time;
      else this.leave();
    }
    if (this.stage === 'impatient' && this.time >= this.nextImpatient && !this.playing && !this.sulk && this.mode === 'ground') {
      this.nextImpatient = this.time + 6 + Math.random() * 3;
      this.act(pickAct(idle.impatient), false);
    }
    if (homeSource(this.base) === 'counter' && this.stage === 'impatient' && this.time >= this.nextCount) {
      this.nextCount = this.time + 1;
      this.renderer.spawnFx({ kind: 'glyph', text: String(Math.floor(this.idleFor)) });
    }
    if (this.stage === 'asleep' || this.stage === 'deep') this.updateSleep();
  }

  private fallAsleep(): void {
    const sleep = this.temper.idle.sleep;
    this.stage = 'asleep';
    this.wakeMoves = 0;
    this.nextZ = this.time + 1;
    this.nextSleepEmote = this.time;
    this.sleepIndex = 0;
    this.timeScale = sleep.slow ?? 1;
    this.sittingByChoice = false;
    this.sitK.target = 0;
    this.stopAll();
  }

  private updateSleep(): void {
    const idle = this.temper.idle;
    const sleep = idle.sleep;
    if (this.away !== 'no') return;
    if (sleep.zzz && this.time >= this.nextZ) {
      this.nextZ = this.time + 2.2;
      this.renderer.spawnFx({ kind: 'glyph', text: 'z' });
    }
    if (sleep.still && this.time >= this.twitchUntil + 3.5 + Math.random() * 2) this.twitchUntil = this.time + 0.3;
    const act = this.stage === 'deep' && idle.stayAct ? idle.stayAct : sleep.emotes?.length ? { emotes: sleep.emotes } : null;
    if (!act?.emotes?.length || this.playing || this.time < this.nextSleepEmote) return;
    const id = act.emotes[this.sleepIndex++ % act.emotes.length]!;
    const def = GAME_EMOTES[id];
    this.play([id], false, !!def?.loop && act.emotes.length === 1);
    if (act.glyph) this.renderer.spawnFx({ kind: 'glyph', text: act.glyph });
    this.nextSleepEmote = this.time + (def?.loop ? LOOP_FOR : (def?.seconds ?? 2)) + 1.5;
  }

  private tryWake(): void {
    const need = this.temper.idle.wake.needs ?? 1;
    if (this.time < 1.5) return;
    if (this.time - this.lastWakeMove > 0.3) {
      this.wakeMoves++;
      this.lastWakeMove = this.time;
    }
    if (this.wakeMoves < need) return;
    if (this.away === 'gone' || this.away === 'leaving') return this.comeBack();
    this.stage = 'awake';
    this.timeScale = 1;
    this.twitchUntil = 0;
    this.stopAll();
    this.kicks.squash.impulse(-2);
    this.kicks.head.impulse(this.facing * 2);
    const wake = this.temper.idle.wake.emote;
    const greet = this.pendingGreet;
    this.pendingGreet = false;
    const list: EmoteId[] = [];
    if (wake) list.push(wake);
    if (greet) list.push('hop', this.temper.greet);
    this.play(list, true);
  }

  // ─── Unwatched ─────────────────────────────────────────────────────────────────────────────

  private updateUnwatched(): void {
    if (!this.pointerInside && !this.privately && (this.time - this.outSince) * this.clockMul >= UNWATCHED_S) this.startPrivate();
  }

  startPrivate(): void {
    if (this.opts.boxed || this.privately || this.away !== 'no' || this.reduced || !this.atHome()) return;
    const doing = this.temper.idle.caught.doing;
    this.stage = 'awake';
    this.idleFor = 0;
    this.stopAll();
    this.sitK.target = 0;
    this.privately = { since: this.time };
    if (doing.timeScale) this.timeScale = doing.timeScale;
    if (doing.emote) this.play([doing.emote], true, true);
    if (doing.lap) this.privateLap();
    this.moodKey = '';
  }

  private privateLap(): void {
    if (!this.privately) return;
    const home = this.view.homePoint().x;
    const e = this.renderer.height * 1.6;
    this.run([
      { kind: 'move', to: home + e, how: 'run' },
      { kind: 'move', to: home - e, how: 'run' },
      { kind: 'call', fn: () => this.privateLap() },
    ]);
  }

  private caught(): void {
    const cover = this.temper.idle.caught.cover;
    this.privately = null;
    this.steps = [];
    this.walk = null;
    this.freezeUntil = this.time + 0.3;
    this.moodKey = '';
    this.later(0.3, () => {
      this.timeScale = 1;
      this.stopAll();
      if (cover) this.play([cover], true);
      if (!this.atHome()) this.run([{ kind: 'move', to: this.view.homePoint().x, how: 'walk' }]);
    });
  }

  // ─── Greeting, news, mood ──────────────────────────────────────────────────────────────────

  private greetOnStart(): void {
    if (this.opts.boxed) return; // she starts her round (DEMO) instead of a greeting
    const days = this.opts.daysAway;
    if (days !== null && days !== undefined && days >= 3 && !this.reduced) {
      this.pendingGreet = true;
      this.idleFor = IDLE_LADDER.asleep * this.tempo;
      this.fallAsleep();
      return;
    }
    if (!this.opts.greet) return;
    if (!this.reduced && (this.opts.dropIn || Math.random() < 0.25)) {
      // Drops in from the top of the screen, lands, and says hello.
      this.pos.y = this.view.toWorld(0, 0).y + 1;
      this.mode = 'fly';
      this.vel.set(0, 0, 0);
      this.later(1.6, () => this.play([this.temper.greet], false));
      return;
    }
    this.later(0.7, () => this.play([this.temper.greet], false));
  }

  private updateNews(): void {
    const target = this.opts.newsTarget?.() ?? null;
    const awake = this.stage === 'awake' || this.stage === 'bored' || this.stage === 'impatient';
    if (!target || !awake || this.away !== 'no' || this.sulk || this.privately || this.mode !== 'ground') {
      this.point.target = 0;
      return;
    }
    if (this.time >= this.nextNews && !this.playing && !this.walk) {
      this.nextNews = this.time + 22 + Math.random() * 8;
      this.newsUntil = this.time + 3.2;
    }
    const pointing = this.time < this.newsUntil;
    this.point.target = pointing ? 1 : 0;
    if (pointing) {
      const s = this.view.toScreen(this.renderer.handles().chestTop);
      if (s) {
        const dx = Math.abs(target.left + target.width / 2 - s.x);
        const dy = target.top + target.height / 2 - s.y;
        this.pointAngle = Math.min(2.8, Math.max(0.5, Math.atan2(dx, dy)));
      }
    }
  }

  private updateMood(): void {
    const b = this.base;
    const night = isNight();
    const hyper = this.time < this.hyperUntil;
    const bored = this.stage === 'bored' || this.stage === 'impatient';
    const quiet = this.stage === 'asleep' || this.stage === 'deep' || this.sulk !== null || this.privately !== null || this.away !== 'no' || this.mode !== 'ground' || this.lying !== null;
    const plain = this.privately !== null && !!this.temper.idle.caught.doing.plain;
    const calm = this.time < this.calmUntil;
    const gag = quiet ? 0 : hyper ? 4 : bored ? 2 : 1;
    const amp = (hyper ? 1.3 : 1) * (night ? 0.92 : 1);
    const idleMul = night ? 0.7 : 1;
    const key = `${b.id}|${gag}|${amp}|${idleMul}|${plain}|${calm}`;
    if (key === this.moodKey) return;
    this.moodKey = key;
    if (gag === 1 && amp === 1 && idleMul === 1 && !plain && !calm) {
      this.renderer.setProfileOverride(null);
      return;
    }
    const p: AnimationProfile = {
      ...b,
      idleEmoteChance: b.idleEmoteChance * gag,
      amplitude: b.amplitude * amp,
      idleSpeed: b.idleSpeed * idleMul,
      jitter: calm || plain ? 0 : b.jitter,
    };
    if (plain) delete p.style;
    this.renderer.setProfileOverride(p);
  }

  // ─── Guests ────────────────────────────────────────────────────────────────────────────────

  /** Sends one of the other Матии over now (the e2e scenario calls it). */
  spawnGuest(crossing?: boolean): void {
    const here = new Set(this.guests.map((g) => g.id));
    const pool = this.others.filter((c) => c.id !== this.renderer.data.id && !here.has(c.id));
    const c = pool[Math.floor(Math.random() * pool.length)];
    if (!c) return;
    const side: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
    const home = this.view.homePoint().x;
    const hostFree = this.atHome() && this.away === 'no';
    const cross = crossing ?? (!hostFree || Math.random() < 0.35);
    const to = cross ? this.edgeX(-side as 1 | -1) : home + side * Math.max(0.9, this.renderer.height * 0.95);
    const g = new Guest(this.textures, c, this.edgeX(side), to, cross);
    this.view.engine.scene.add(g.renderer.root);
    g.renderer.setDrawOrder(10 + this.guests.length, 1);
    this.guests.push(g);
  }

  private updateGuests(dt: number, cdt: number): void {
    if (!this.reduced && this.others.some((c) => c.id !== this.renderer.data.id)) {
      this.nextGuest -= cdt / this.clockMul;
      if (this.nextGuest <= 0) {
        this.nextGuest = (50 + Math.random() * 40) / this.clockMul;
        if (this.guests.length < 3) this.spawnGuest();
      }
    }
    const y = this.view.homePoint().y;
    const homeX = this.view.homePoint().x;
    for (const g of this.guests) {
      if (g.arrived() && g.finished(this.time)) {
        g.leave(this.edgeX(g.x < homeX ? -1 : 1));
      } else if (g.arrived() && g.state === 'meet') {
        const hostFree = this.atHome() && this.mode === 'ground' && !this.playing && !this.sulk && this.away === 'no' && (this.stage === 'awake' || this.stage === 'bored' || this.stage === 'impatient');
        if (hostFree) {
          // Up from sitting to greet the guest.
          this.sittingByChoice = false;
          this.sitK.target = 0;
          const guest = resolveProfile(g.character);
          const scene = pairScene({ id: homeSource(this.base), emotes: this.base.emotes }, { id: homeSource(guest), emotes: guest.emotes });
          this.facing = g.x > this.pos.x ? 1 : -1;
          this.play([scene.host], true);
          g.playScene(scene.guest, this.time);
        } else g.lingerUntil(this.time + 2);
      }
      g.update(dt, this.time, y, g.state === 'meet' || g.state === 'scene' ? this.pos.x : null);
    }
    const gone = this.guests.filter((g) => g.state === 'gone');
    if (gone.length) {
      for (const g of gone) g.dispose();
      this.guests = this.guests.filter((g) => g.state !== 'gone');
    }
  }

  // ─── Looking ───────────────────────────────────────────────────────────────────────────────

  private gazeTarget(): { x: number; y: number } | null {
    if (this.time < this.newsUntil) {
      const r = this.opts.newsTarget?.();
      if (r) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    // Looking at the guest during a scene.
    const g = this.guests.find((x) => x.state === 'scene');
    if (g) return this.view.toScreen(new THREE.Vector3(g.x, this.pos.y + this.renderer.height * 0.8, 0));
    if (!this.pointer || !this.pointerInside) return null;
    if (this.temper.gaze !== 'late') return this.pointer;
    const now = this.time;
    this.gazeHistory.push({ t: now, ...this.pointer });
    while (this.gazeHistory.length > 2 && this.gazeHistory[1]!.t <= now - 0.9) this.gazeHistory.shift();
    return this.gazeHistory[0] ?? this.pointer;
  }

  private chooseFacing(): void {
    if (this.stage === 'asleep' || this.stage === 'deep' || this.privately || (this.playing && this.guests.some((g) => g.state === 'scene'))) {
      if (this.temper.idle.sleep.turnAway && this.stage === 'asleep') this.facing = (-this.cursorSide() || this.facing) as 1 | -1;
      return;
    }
    const side = this.cursorSide();
    if (!side) return;
    const away = this.sulk && !this.temper.touch.sulkAct;
    this.facing = (away ? -side : side) as 1 | -1;
  }

  private cursorSide(): 1 | -1 | 0 {
    const target = this.gazeTarget();
    const head = this.view.toScreen(this.renderer.handles().neck);
    if (!target || !head) return 0;
    const dx = target.x - head.x;
    if (Math.abs(dx) < 26) return 0;
    return dx > 0 ? 1 : -1;
  }

  // ─── The pose layer ────────────────────────────────────────────────────────────────────────

  private overlay(pose: Pose, dt: number, F: number, rig: Rig): void {
    const k = this.kicks;
    for (const s of Object.values(k)) {
      s.target = 0;
      s.update(dt);
    }
    const h = this.renderer.data.proportions.height;

    // Whole-body poses: sitting, lying, hanging from a bar, dangling from a hand.
    const sk = Math.max(0, this.sitK.update(dt));
    sit(pose, rig, F, sk, this.sitKind, this.time, h);
    const lk = Math.max(0, this.lieK.update(dt));
    lie(pose, F, lk, this.time);
    const hk = Math.max(0, this.hangK.update(dt));
    hang(pose, hk, this.sway.value * 0.5, this.time);
    const dk = Math.max(0, this.dangleK.update(dt));
    const style = this.mode === 'fly' ? (this.body.carry.dangle === 'still' ? 'still' : 'loose') : this.body.carry.dangle;
    const resisting = !!this.carry?.resisted && this.body.carry.resist === 'kick';
    dangle(pose, rig, F, dk, style, this.sway.value, this.time, resisting);

    // Looking at the cursor.
    const gazeOn = this.stage !== 'asleep' && this.stage !== 'deep' && !this.walk && !(this.sulk && !this.temper.touch.sulkAct) && !this.privately && this.mode === 'ground' && !this.lying;
    this.gazeK.target = gazeOn ? (this.playing ? 0.3 : 1) : 0;
    const gk = Math.max(0, this.gazeK.update(dt));
    const target = this.gazeTarget();
    const head = this.view.toScreen(this.renderer.handles().neck);
    let pitch = 0;
    if (target && head) {
      const dx = Math.max(40, Math.abs(target.x - head.x));
      const dy = head.y - target.y;
      const near = Math.hypot(target.x - head.x, dy) < 160 ? 1 : 0.65;
      pitch = Math.max(-0.45, Math.min(0.6, Math.atan2(dy, dx))) * near;
    }
    const gaze = this.temper.gaze;
    this.pitch.setToken(gaze === 'jumpy' ? { stiffness: 170, damping: 7 } : gaze === 'late' ? { stiffness: 18, damping: 8 } : { stiffness: 60, damping: 14 });
    this.pitch.target = pitch;
    const look = gaze === 'exact' ? pitch : this.pitch.update(dt);
    if (gaze === 'exact') this.pitch.snap(pitch);
    pose.headRot += F * look * 0.75 * gk;
    if (gaze !== 'headOnly') pose.bodyRot += F * look * 0.12 * gk;

    // Pokes.
    pose.headRot += k.head.value * 0.12;
    pose.bodyRot += k.body.value * 0.06;
    pose.armL += k.armL.value * 0.1;
    pose.armR += k.armR.value * 0.1;
    pose.legL += k.legL.value * 0.06;
    pose.legR += k.legR.value * 0.06;
    pose.tail += k.tail.value * 0.1;
    pose.squash += k.squash.value * 0.05;

    const sq = Math.max(0, this.squeeze.update(dt));
    pose.squash *= mix(1, 0.72, sq);
    pose.bodyY -= 0.05 * sq;

    if (this.time < this.wobbleUntil) {
      const w = Math.min(1, (this.wobbleUntil - this.time) / 0.6);
      pose.bodyRot += Math.sin(this.time * 9) * 0.12 * w;
      pose.headRot += Math.sin(this.time * 7 + 1) * 0.2 * w;
    }

    const up = Math.max(0, this.raise.update(dt));
    pose.armR = mix(pose.armR, F * 2.35, up);
    pose.armRBend = mix(pose.armRBend, 0, up);
    const pt = Math.max(0, this.point.update(dt));
    pose.armR = mix(pose.armR, F * this.pointAngle, pt);

    this.applyStretch(pose, dt, rig);

    if (this.sink > 0) {
      const s = smooth(this.sink);
      pose.figureY = Math.min(pose.figureY, -(this.renderer.height + 0.3) * s);
      pose.legL += F * 0.3 * Math.max(0, Math.sin(this.time * 4)) * (1 - s);
      pose.legR += F * 0.3 * Math.max(0, -Math.sin(this.time * 4)) * (1 - s);
    }
    if (this.thin > 0) {
      const s = smooth(this.thin);
      pose.spin *= mix(1, 0.02, s);
      pose.squash += 0.12 * s;
    }
  }

  // ─── For the e2e scenario ──────────────────────────────────────────────────────────────────

  /** A point of the active Матия on the page (neck, hands…), client px. */
  screenOf(world: THREE.Vector3): { x: number; y: number } | null {
    return this.view.toScreen(world);
  }
}

function pickAct(a: Act): Act {
  if (!a.emotes || a.emotes.length <= 1) return a;
  return { ...a, emotes: [a.emotes[Math.floor(Math.random() * a.emotes.length)]!] };
}

function isNight(): boolean {
  return new Date().getHours() < 6;
}

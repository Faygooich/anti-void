import * as THREE from 'three';
import { MOVEMENT } from '../../config/player';
import { mix, smooth } from '../../game/character/animMath';
import type { Pose } from '../../game/character/CharacterAnimator';
import { GAME_EMOTES } from '../../game/character/emoteTable';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import { Engine } from '../../game/Engine';
import { TextureCache } from '../../game/rendering/TextureCache';
import { resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { AnimationProfile, BodyPartId, CharacterData, EmoteId } from '../../types/character';
import { Spring } from '../motion/spring';
import { cameraSpring } from '../motion/tokens';
import { homeTemper, type Act, type ComeHow, type HomeTemper, type LeaveHow, type Zone } from './homeTemper';
import { idleStage, IDLE_LADDER, PokeLadder, type IdleStage } from './homeLadder';

/*
 * The Матия on the home screen, alive: it looks at the cursor, flinches from pokes and reacts to
 * where it was touched (see homeTemper.ts), gets bored, falls asleep, wanders off and comes back,
 * and gets caught doing its own things when nobody was looking. Its head also goes into the round
 * portrait on the "Your Матия" chip.
 */

export interface HomeMatiaOptions {
  /** Speeds up every timer (idle ladder, sulks, "caught") — for checking it all in a minute. */
  clock?: number;
  reducedMotion?: boolean;
  /** Days since the player last opened the home screen (null: never). */
  daysAway?: number | null;
  /** Whether this is the first home screen of the session (the greeting). */
  greet?: boolean;
  /** Where the "What's new" button is, when there is an update not yet read. */
  newsTarget?: () => DOMRect | null;
}

type StepKind =
  | { kind: 'move'; to: number; how: LeaveHow | ComeHow }
  | { kind: 'wait'; s: number }
  | { kind: 'call'; fn: () => void }
  | { kind: 'fade'; what: 'sink' | 'thin'; to: 0 | 1; s: number };

const ZONES: Record<BodyPartId, Zone> = {
  head: 'head',
  torso: 'torso',
  leftArm: 'arms',
  rightArm: 'arms',
  leftLeg: 'legs',
  rightLeg: 'legs',
  tail: 'tail',
};

/** A kick that swings a part away from a poke and settles back with a small wobble. */
const KICK = { stiffness: 230, damping: 11 };
/** Grow/shrink of a squeeze. */
const SQUEEZE = { stiffness: 140, damping: 16 };
/** Pixels of stroking that count as one stroke. */
const STROKE_PX = 60;
/** A tap: shorter and shorter-moving than this. */
const TAP_MS = 260;
const TAP_PX = 8;
const SQUEEZE_MS = 600;
/** Hover near a hand this long and it rises for a high five. */
const HIGH_FIVE_S = 1.5;
const HIGH_FIVE_PX = 44;
/** Unwatched this long (tab hidden or cursor outside the window) → it starts doing its own things. */
const UNWATCHED_S = 120;
/** A loop that nobody asked to hold stops after this. */
const LOOP_FOR = 4.5;

export class HomeMatiaController {
  readonly engine: Engine;
  private readonly textures: TextureCache;
  readonly renderer: SpriteCharacterRenderer;
  private readonly clockMul: number;
  private readonly reduced: boolean;
  private temper: HomeTemper;
  private base: AnimationProfile;
  private readonly focus = new Spring(1, cameraSpring);
  private readonly raycaster = new THREE.Raycaster();
  private readonly v = new THREE.Vector3();
  private disposers: (() => void)[] = [];
  private portrait: HTMLCanvasElement | null = null;
  private portraitClock = 0;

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
    moved: number;
    stroke: number;
    squeezing: boolean;
  } | null = null;
  private lastStroke = -10;
  private hoverPart: BodyPartId | null = null;

  // ── body ──
  private x = 0;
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
  private pointAngle = 0;
  private gazeHistory: { t: number; x: number; y: number }[] = [];
  private sink = 0;
  private thin = 0;
  private fades = { sink: 0, thin: 0 } as Record<'sink' | 'thin', number>;
  private fadeSpeed = { sink: 1, thin: 1 } as Record<'sink' | 'thin', number>;
  private opacity = 1;
  private shownOpacity = 1;
  private timeScale = 1;
  private freezeUntil = 0;
  private twitchUntil = 0;
  private walk: { dir: 1 | -1; speed: number; how: LeaveHow | ComeHow } | null = null;

  // ── behaviour ──
  private steps: StepKind[] = [];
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
  private privately: { since: number } | null = null;
  private highFive = { near: 0, up: false };
  private nextNews = 12;
  private newsUntil = 0;
  private moodKey = '';

  constructor(
    canvas: HTMLCanvasElement,
    private readonly host: HTMLElement,
    assets: AssetStore,
    character: CharacterData,
    private readonly opts: HomeMatiaOptions = {},
  ) {
    this.clockMul = Math.max(0.1, opts.clock ?? 1);
    this.reduced = !!opts.reducedMotion;
    this.engine = new Engine(canvas);
    this.textures = new TextureCache(assets, this.engine.maxAnisotropy);
    this.renderer = new SpriteCharacterRenderer(this.textures, character);
    this.engine.scene.add(this.renderer.root);
    this.base = resolveProfile(character);
    this.temper = homeTemper(this.base.id, this.base.emotes);
    this.renderer.setOverlay((pose, dt, ctx) => this.overlay(pose, dt, ctx.F));
    this.engine.add((dt) => this.tick(dt));
    this.disposers.push(this.engine.addAfterDraw(() => this.copyPortrait()));
    this.listen();
    this.greetOnStart();
    this.engine.start();
  }

  setCharacter(character: CharacterData): void {
    this.renderer.setCharacter(character);
    this.base = resolveProfile(character);
    this.temper = homeTemper(this.base.id, this.base.emotes);
    this.moodKey = '';
  }

  /** The round portrait on the "Your Матия" chip gets the head from every few frames. */
  setPortrait(canvas: HTMLCanvasElement | null): void {
    this.portrait = canvas;
    this.portraitClock = 0;
  }

  /** Keys 1–4: the Матия's own emotes, as in the game. */
  playOwn(index: number): void {
    this.activity();
    const id = this.base.emotes[index];
    if (id && this.away === 'no' && !this.sulk) this.play([id], true);
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
    this.renderer.dispose();
    this.textures.dispose();
    this.engine.dispose();
  }

  // ─── Timing ────────────────────────────────────────────────────────────────────────────────

  private later(s: number, fn: () => void): void {
    this.timers.push({ at: this.time + s, fn });
  }

  private tick(dt: number): void {
    // Real seconds drive the motion; only the idle ladder, sulks and "unwatched" run on the
    // (possibly sped-up) behaviour clock.
    const cdt = dt * this.clockMul;
    this.time += dt;
    const due = this.timers.filter((x) => x.at <= this.time);
    if (due.length) {
      this.timers = this.timers.filter((x) => x.at > this.time);
      for (const d of due) d.fn();
    }
    this.pokes.decay(dt);
    this.updateUnwatched();
    this.updateLadder(cdt);
    this.updateQueue(dt);
    this.updateSteps(dt);
    this.updateHighFive(dt);
    this.updateNews();
    this.updateMood();
    this.updateFades(dt);

    const walk = this.walk;
    const walkSpeed = MOVEMENT.walkSpeed * this.base.walkSpeed;
    let speed = 0;
    if (walk) {
      speed = walk.speed;
      this.x += walk.dir * speed * dt;
      this.facing = walk.how === 'backward' ? ((-walk.dir) as 1 | -1) : walk.dir;
    } else {
      this.chooseFacing();
    }
    this.renderer.root.position.x = this.x;
    const frozen = this.time < this.freezeUntil || (this.stage === 'asleep' && this.temper.idle.sleep.still && this.time > this.twitchUntil);
    const scale = frozen ? 0 : this.timeScale;
    this.renderer.update(dt * scale, {
      speed: walk ? speed : 0,
      walkSpeed,
      motion: walk?.how === 'run' ? 'run' : walk ? 'walk' : 'idle',
      grounded: true,
      facing: this.facing,
      cameraYaw: 0,
      lift: 0,
    });
    // Frame the whole Матия whatever its height, as the editor preview does.
    this.focus.target = Math.max(0.6, this.renderer.height);
    const h = this.focus.update(dt);
    this.engine.camera.position.set(0, h * 0.62, h * 2.9 + 1.2);
    this.engine.camera.lookAt(0, h * 0.5, 0);
  }

  // ─── Input ─────────────────────────────────────────────────────────────────────────────────

  private listen(): void {
    const on = <K extends keyof WindowEventMap>(target: Window | Document | HTMLElement, type: K | string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };
    on(window, 'pointermove', (e: PointerEvent) => {
      this.pointer = { x: e.clientX, y: e.clientY };
      this.pointerInside = true;
      this.activity();
    }, { passive: true });
    on(window, 'keydown', () => this.activity());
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
    const el = this.host;
    on(el, 'pointerdown', (e: PointerEvent) => this.onDown(e));
    on(el, 'pointermove', (e: PointerEvent) => this.onMove(e));
    on(el, 'pointerup', (e: PointerEvent) => this.onUp(e));
    on(el, 'pointercancel', () => this.endPress());
    on(el, 'pointerleave', () => {
      this.hoverPart = null;
      el.style.cursor = '';
    });
  }

  /** The body part under a screen point. */
  private partAt(clientX: number, clientY: number): BodyPartId | null {
    if (this.away !== 'no' && this.away !== 'coming') return null;
    const r = this.engine.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.engine.camera);
    return this.renderer.pickPart(this.raycaster);
  }

  private onDown(e: PointerEvent): void {
    this.activity();
    const part = this.partAt(e.clientX, e.clientY);
    this.press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: performance.now(), part, moved: 0, stroke: 0, squeezing: false };
    if (part) {
      this.host.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  }

  private onMove(e: PointerEvent): void {
    const p = this.press;
    if (!p || p.id !== e.pointerId) {
      // Just hovering: a hand cursor over the Матия.
      const part = this.partAt(e.clientX, e.clientY);
      if (part !== this.hoverPart) {
        this.hoverPart = part;
        this.host.style.cursor = part ? 'pointer' : '';
      }
      return;
    }
    const d = Math.hypot(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX;
    p.y = e.clientY;
    p.moved += d;
    if (!p.part) return;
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
    const ms = performance.now() - p.t0;
    if (p.squeezing) {
      p.squeezing = false;
      this.releaseSqueeze();
    } else if (p.part && ms < TAP_MS + 200 && p.moved < TAP_PX) this.onPoke(p.part, e.clientX);
    else if (!p.part && this.highFive.up) this.clap();
    this.endPress();
  }

  private endPress(): void {
    if (this.press?.squeezing) this.releaseSqueeze();
    this.press = null;
    this.squeeze.target = 0;
  }

  /** Any sign of life from the player. */
  private activity(): void {
    this.idleFor = 0;
    if (this.privately && this.time - this.privately.since > 1.2) this.caught();
    if (this.stage === 'asleep' || this.stage === 'deep') this.tryWake();
    else if (this.away === 'gone') this.comeBack();
    else if (this.away === 'leaving') this.comeBack();
    else this.stage = 'awake';
  }

  // ─── Touch reactions ───────────────────────────────────────────────────────────────────────

  private onPoke(part: BodyPartId, clientX: number): void {
    const t = this.temper.touch;
    const zone = ZONES[part];
    const react = () => {
      if (this.sulk) {
        this.pokeDuringSulk();
        return;
      }
      // A poke ends a held pose (asleep after a stroke, face on the desk).
      if (this.playing?.hold) this.stopAll();
      this.kick(part, clientX);
      if (t.onPoke === 'ring') this.renderer.spawnFx({ kind: 'ring' });
      const level = this.pokes.poke(this.time);
      if (t.onPoke === 'count') this.renderer.spawnFx({ kind: 'glyph', text: String(level) });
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
      if (this.sulk) {
        const m = this.temper.touch.makeUp;
        // A stroke makes up with anyone who sulks, not only with the ones who ask for it.
        if (m.by !== 'never') this.makeUp();
        return;
      }
      this.act(this.zoneAct(zone, 'stroke'), true);
    };
    if (this.temper.touch.delay) this.later(this.temper.touch.delay, react);
    else react();
  }

  private pokeDuringSulk(): void {
    const t = this.temper.touch;
    if (t.sulkAct && !this.playing) this.act(t.sulkAct, false);
    const m = t.makeUp;
    this.sulkPokes.push(this.time);
    this.sulkPokes = this.sulkPokes.slice(-3);
    const iv = this.sulkPokes.slice(1).map((x, i) => x - this.sulkPokes[i]!);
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
    // Away from the finger: the part swings to the side opposite the poke.
    const head = this.screenOf(this.renderer.handles().neck);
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

  /** Pressed on the body and held still: squeezed flat, and a hop on release. */
  private updateSqueezeHold(): void {
    const p = this.press;
    if (!p || p.squeezing || !p.part || p.moved >= TAP_PX) return;
    if (ZONES[p.part] !== 'torso' && ZONES[p.part] !== 'head') return;
    if (performance.now() - p.t0 < SQUEEZE_MS) return;
    p.squeezing = true;
    this.squeeze.target = 1;
  }

  private releaseSqueeze(): void {
    this.squeeze.target = 0;
    this.kicks.squash.impulse(3);
    if (!this.sulk) this.play(['hop'], true);
  }

  // ─── High five ─────────────────────────────────────────────────────────────────────────────

  private updateHighFive(dt: number): void {
    this.updateSqueezeHold();
    const hf = this.highFive;
    const spec = this.temper.highFive;
    const ready = this.away === 'no' && !this.walk && !this.sulk && this.stage === 'awake' && !this.playing && !spec?.skip && !this.privately;
    const at = this.press && !this.press.part ? { x: this.press.x, y: this.press.y } : this.pointer;
    let near = false;
    if (ready && at && this.pointerInside) {
      const hands = this.renderer.handles();
      for (const hand of [hands.handL, hands.handR]) {
        const s = this.screenOf(hand);
        if (s && Math.hypot(s.x - at.x, s.y - at.y) < HIGH_FIVE_PX && !this.partAt(at.x, at.y)) near = true;
      }
    }
    hf.near = near || (hf.up && ready && at !== null && this.nearStage(at)) ? hf.near + dt : 0;
    const up = hf.near >= HIGH_FIVE_S;
    if (up !== hf.up) {
      hf.up = up;
      this.raise.target = up ? 1 : 0;
    }
  }

  private nearStage(at: { x: number; y: number }): boolean {
    const r = this.host.getBoundingClientRect();
    return at.x > r.left - 30 && at.x < r.right + 30 && at.y > r.top - 30 && at.y < r.bottom + 30;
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

  /** Plays emotes one after another; `interrupt` drops whatever was playing or waiting. */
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
    const run = !this.reduced && (a.lap || a.flee);
    if (run) {
      this.stopAll();
      if (a.lap) this.lap();
      else this.flee();
      // Emotes wait until the running is over.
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

  // ─── Moving around the stage ───────────────────────────────────────────────────────────────

  /** How far out a Матия must walk to be fully out of the frame, world units. */
  private get edge(): number {
    const cam = this.engine.camera;
    const dist = cam.position.z;
    const half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * dist * cam.aspect;
    return half + 0.25 + this.renderer.height * 0.35;
  }

  private run(steps: StepKind[]): void {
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
      case 'move': {
        const dir = Math.sign(s.to - this.x) as 1 | -1 | 0;
        if (dir === 0 || Math.abs(s.to - this.x) < 0.02) {
          this.x = s.to;
          done();
          break;
        }
        const w = MOVEMENT.walkSpeed * this.base.walkSpeed;
        const speed = s.how === 'run' ? w * MOVEMENT.runMultiplier : s.how === 'slow' ? w * 0.45 : s.how === 'backward' ? w * 0.6 : w;
        this.walk = { dir, speed, how: s.how };
        if (s.how === 'hop' && !this.playing && Math.random() < dt * 2) this.play(['hop'], false);
        // Don't overshoot the mark.
        if (Math.abs(s.to - this.x) <= speed * dt) {
          this.x = s.to;
          done();
        }
        break;
      }
    }
  }

  private updateFades(dt: number): void {
    const step = (v: number, target: number, speed: number) => (v < target ? Math.min(target, v + dt * speed) : Math.max(target, v - dt * speed));
    this.sink = step(this.sink, this.fades.sink, this.fadeSpeed.sink);
    this.thin = step(this.thin, this.fades.thin, this.fadeSpeed.thin);
    this.renderer.root.visible = this.thin < 0.999 && this.sink < 0.999;
    const target = this.stage === 'asleep' && this.temper.idle.sleep.opacity ? this.temper.idle.sleep.opacity : this.opacity;
    const o = step(this.shownOpacity, target, 1.2);
    if (Math.abs(o - this.shownOpacity) > 1e-3 || (o === target && this.shownOpacity !== target)) {
      this.shownOpacity = o;
      this.renderer.setOpacity(o);
    }
  }

  private lap(): void {
    const e = this.edge * 0.9 * (Math.random() < 0.5 ? -1 : 1);
    this.run([
      { kind: 'move', to: e, how: 'run' },
      { kind: 'move', to: -e * 0.4, how: 'run' },
      { kind: 'move', to: 0, how: 'run' },
    ]);
  }

  private flee(): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    const peek = this.edge - this.renderer.height * 0.35 - 0.1;
    this.run([
      { kind: 'move', to: side * this.edge, how: 'run' },
      { kind: 'wait', s: 2.5 },
      { kind: 'move', to: side * peek, how: 'walk' },
      { kind: 'wait', s: 1.4 },
      { kind: 'move', to: 0, how: 'walk' },
    ]);
  }

  private leave(): void {
    const how = this.reduced ? 'stay' : this.temper.idle.leave.how;
    if (how === 'stay') return;
    this.away = 'leaving';
    this.stopAll();
    const first = this.temper.idle.leave.first;
    const side = Math.random() < 0.5 ? -1 : 1;
    const steps: StepKind[] = [];
    if (first) {
      steps.push({ kind: 'call', fn: () => this.play([first], true) });
      steps.push({ kind: 'wait', s: (GAME_EMOTES[first]?.seconds ?? 1.5) + 0.2 });
    }
    if (how === 'sink') steps.push({ kind: 'fade', what: 'sink', to: 1, s: 2.2 });
    else if (how === 'thin') steps.push({ kind: 'fade', what: 'thin', to: 1, s: 1 });
    else steps.push({ kind: 'move', to: side * this.edge, how });
    steps.push({ kind: 'call', fn: () => (this.away = 'gone') });
    this.run(steps);
    this.leftSide = side as 1 | -1;
  }
  private leftSide: 1 | -1 = 1;

  private comeBack(): void {
    if (this.away === 'coming' || this.away === 'no') return;
    const wasGone = this.away === 'gone';
    this.away = 'coming';
    this.stopAll();
    this.stage = 'awake';
    const back = this.temper.idle.back;
    const side = back.otherSide && wasGone ? (-this.leftSide as 1 | -1) : this.leftSide;
    const steps: StepKind[] = [];
    if (wasGone) steps.push({ kind: 'wait', s: 0.5 + Math.random() });
    const how: ComeHow = back.how;
    if (this.sink > 0 || how === 'rise') steps.push({ kind: 'fade', what: 'sink', to: 0, s: 1.8 });
    if (this.thin > 0 || how === 'condense') steps.push({ kind: 'fade', what: 'thin', to: 0, s: 0.8 });
    if (Math.abs(this.x) > 0.01 || (wasGone && how !== 'rise' && how !== 'condense')) {
      if (wasGone && how !== 'rise' && how !== 'condense') steps.push({ kind: 'call', fn: () => (this.x = side * this.edge) });
      if (how === 'peek') {
        const peek = this.edge - this.renderer.height * 0.35 - 0.1;
        steps.push({ kind: 'move', to: side * peek, how: 'walk' }, { kind: 'wait', s: 1.4 });
      }
      const gait = how === 'peek' || how === 'rise' || how === 'condense' ? 'walk' : how;
      steps.push({ kind: 'move', to: 0, how: gait });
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
    const night = isNight() ? 0.7 : 1;
    return this.temper.idle.tempo * night;
  }

  private updateLadder(cdt: number): void {
    if (this.privately || this.away === 'leaving' || this.away === 'coming') return;
    if (this.sulk && this.time > this.sulk.until) this.makeUp();
    this.idleFor += cdt;
    const busy = this.press !== null || this.walk !== null || this.steps.length > 0;
    if (busy) this.idleFor = Math.min(this.idleFor, 1);
    const stage = idleStage(this.idleFor, this.tempo);
    const idle = this.temper.idle;
    if (stage === 'bored' && this.stage === 'awake') this.stage = 'bored';
    if (stage === 'impatient' && (this.stage === 'awake' || this.stage === 'bored')) {
      this.stage = 'impatient';
      this.nextImpatient = this.time + 0.5;
    }
    if (stage === 'asleep' && (this.stage === 'impatient' || this.stage === 'bored' || this.stage === 'awake')) this.fallAsleep();
    if (stage === 'gone' && this.stage === 'asleep' && this.away === 'no') {
      this.stage = 'deep';
      if (idle.leave.how === 'stay' || this.reduced) this.nextSleepEmote = this.time;
      else this.leave();
    }

    if (this.stage === 'impatient' && this.time >= this.nextImpatient && !this.playing && !this.sulk) {
      this.nextImpatient = this.time + 6 + Math.random() * 3;
      this.act(pickAct(idle.impatient), false);
    }
    // The counter counts the seconds you've kept him waiting.
    if (this.base.id === 'counter' && this.stage === 'impatient' && this.time >= this.nextCount) {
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
    // Just opened and found asleep: a moment to see it before the first twitch of the mouse wakes it.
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

  // ─── Unwatched: its own little things ──────────────────────────────────────────────────────

  private updateUnwatched(): void {
    if (!this.pointerInside && !this.privately && (this.time - this.outSince) * this.clockMul >= UNWATCHED_S) this.startPrivate();
  }

  private startPrivate(): void {
    if (this.privately || this.away !== 'no' || this.reduced) return;
    const doing = this.temper.idle.caught.doing;
    this.stage = 'awake';
    this.idleFor = 0;
    this.stopAll();
    this.privately = { since: this.time };
    if (doing.timeScale) this.timeScale = doing.timeScale;
    if (doing.emote) this.play([doing.emote], true, true);
    if (doing.lap) this.privateLap();
    this.moodKey = '';
  }

  private privateLap(): void {
    if (!this.privately) return;
    const e = this.edge * 0.55;
    this.run([
      { kind: 'move', to: e, how: 'run' },
      { kind: 'move', to: -e, how: 'run' },
      { kind: 'call', fn: () => this.privateLap() },
    ]);
  }

  private caught(): void {
    const cover = this.temper.idle.caught.cover;
    this.privately = null;
    this.steps = [];
    this.walk = null;
    // Frozen for a beat, then quickly pretending nothing happened.
    this.freezeUntil = this.time + 0.3;
    this.moodKey = '';
    this.later(0.3, () => {
      this.timeScale = 1;
      this.stopAll();
      if (cover) this.play([cover], true);
      if (Math.abs(this.x) > 0.01) this.run([{ kind: 'move', to: 0, how: 'walk' }]);
    });
  }

  // ─── Greeting, news, mood ──────────────────────────────────────────────────────────────────

  private pendingGreet = false;

  private greetOnStart(): void {
    const days = this.opts.daysAway;
    if (days !== null && days !== undefined && days >= 3 && !this.reduced) {
      // Long time no see: found asleep, and very glad once woken up.
      this.pendingGreet = true;
      this.idleFor = IDLE_LADDER.asleep * this.tempo;
      this.fallAsleep();
      return;
    }
    if (this.opts.greet) this.later(0.7, () => this.play([this.temper.greet], false));
  }

  private updateNews(): void {
    const target = this.opts.newsTarget?.() ?? null;
    if (!target || this.stage !== 'awake' || this.away !== 'no' || this.sulk || this.privately) {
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
      const s = this.screenOf(this.renderer.handles().chestTop);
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
    const quiet = this.stage === 'asleep' || this.stage === 'deep' || this.sulk !== null || this.privately !== null || this.away !== 'no';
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

  // ─── Looking ───────────────────────────────────────────────────────────────────────────────

  /** A world point on the page, CSS px. */
  private screenOf(world: THREE.Vector3): { x: number; y: number } | null {
    const cam = this.engine.camera;
    cam.updateMatrixWorld();
    this.v.copy(world).project(cam);
    if (!Number.isFinite(this.v.x)) return null;
    const r = this.engine.canvas.getBoundingClientRect();
    return { x: r.left + ((this.v.x + 1) / 2) * r.width, y: r.top + ((1 - this.v.y) / 2) * r.height };
  }

  /** What the Матия looks at: the "What's new" button while pointing at it, else the cursor. */
  private gazeTarget(): { x: number; y: number } | null {
    if (this.time < this.newsUntil) {
      const r = this.opts.newsTarget?.();
      if (r) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    if (!this.pointer || !this.pointerInside) return null;
    if (this.temper.gaze !== 'late') return this.pointer;
    // Seen a second late.
    const now = this.time;
    this.gazeHistory.push({ t: now, ...this.pointer });
    while (this.gazeHistory.length > 2 && this.gazeHistory[1]!.t <= now - 0.9) this.gazeHistory.shift();
    return this.gazeHistory[0] ?? this.pointer;
  }

  private chooseFacing(): void {
    if (this.stage === 'asleep' || this.stage === 'deep' || this.privately) {
      if (this.temper.idle.sleep.turnAway && this.stage === 'asleep') this.facing = (-this.cursorSide() || this.facing) as 1 | -1;
      return;
    }
    const side = this.cursorSide();
    if (!side) return;
    // Sulking: turned away from you (the butler is above that).
    const away = this.sulk && !this.temper.touch.sulkAct;
    this.facing = (away ? -side : side) as 1 | -1;
  }

  /** Which side of the head the cursor is on, with a dead zone so it doesn't flicker. */
  private cursorSide(): 1 | -1 | 0 {
    const target = this.gazeTarget();
    const head = this.screenOf(this.renderer.handles().neck);
    if (!target || !head) return 0;
    const dx = target.x - head.x;
    if (Math.abs(dx) < 26) return 0;
    return dx > 0 ? 1 : -1;
  }

  // ─── The pose layer ────────────────────────────────────────────────────────────────────────

  private overlay(pose: Pose, dt: number, F: number): void {
    const k = this.kicks;
    for (const s of Object.values(k)) {
      s.target = 0;
      s.update(dt);
    }
    // Looking at the cursor: the head (and a little of the body) turns up or down to it.
    const gazeOn = this.stage !== 'asleep' && this.stage !== 'deep' && !this.walk && !(this.sulk && !this.temper.touch.sulkAct) && !this.privately;
    this.gazeK.target = gazeOn ? (this.playing ? 0.3 : 1) : 0;
    const gk = Math.max(0, this.gazeK.update(dt));
    const target = this.gazeTarget();
    const head = this.screenOf(this.renderer.handles().neck);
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

    // Squeezed flat.
    const sq = Math.max(0, this.squeeze.update(dt));
    pose.squash *= mix(1, 0.72, sq);
    pose.bodyY -= 0.05 * sq;

    // Dizzy after spinning.
    if (this.time < this.wobbleUntil) {
      const w = Math.min(1, (this.wobbleUntil - this.time) / 0.6);
      pose.bodyRot += Math.sin(this.time * 9) * 0.12 * w;
      pose.headRot += Math.sin(this.time * 7 + 1) * 0.2 * w;
    }

    // A raised palm for a high five; an arm pointing at "What's new".
    const up = Math.max(0, this.raise.update(dt));
    pose.armR = mix(pose.armR, F * 2.35, up);
    pose.armRBend = mix(pose.armRBend, 0, up);
    const pt = Math.max(0, this.point.update(dt));
    pose.armR = mix(pose.armR, F * this.pointAngle, pt);

    // Walking down into the floor, or squeezing into a line and vanishing.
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

  // ─── Portrait ──────────────────────────────────────────────────────────────────────────────

  /** Copies the head into the chip's round portrait, while the Матия stands in the middle. */
  private copyPortrait(): void {
    const out = this.portrait;
    if (!out) return;
    this.portraitClock -= 1;
    if (this.portraitClock > 0) return;
    const calm = this.away === 'no' && !this.walk && Math.abs(this.x) < 0.01 && this.sink === 0 && this.thin === 0 && !this.playing && this.stage !== 'asleep' && this.stage !== 'deep';
    if (!calm) return;
    this.portraitClock = 12;
    const hs = this.renderer.handles();
    const top = this.screenOf(hs.headTop);
    const neck = this.screenOf(hs.neck);
    if (!top || !neck) return;
    const canvas = this.engine.canvas;
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const px = canvas.width / r.width;
    const size = Math.max(8, (neck.y - top.y) * 1.25) * px;
    const cx = ((top.x + neck.x) / 2 - r.left) * px;
    const cy = ((top.y + neck.y) / 2 - r.top) * px;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, cx - size / 2, cy - size / 2, size, size, 0, 0, out.width, out.height);
  }
}

function pickAct(a: Act): Act {
  if (!a.emotes || a.emotes.length <= 1) return a;
  return { ...a, emotes: [a.emotes[Math.floor(Math.random() * a.emotes.length)]!] };
}

function isNight(): boolean {
  const h = new Date().getHours();
  return h < 6;
}

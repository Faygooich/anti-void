import * as THREE from 'three';
import { MOVEMENT } from '../../config/player';
import { GAME_EMOTES } from '../../game/character/emoteTable';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import type { TextureCache } from '../../game/rendering/TextureCache';
import { resolveProfile } from '../../model/profiles';
import type { CharacterData, EmoteId } from '../../types/character';

/*
 * Your other Матии drop by the home screen now and then: one walks across, or comes up to the
 * active one for a little scene of two (the butler announces the guest, the counter counts
 * everyone, the sleepwalker greets the butler as a wardrobe…), then leaves. Click a guest and it
 * becomes your active Матия.
 */

/** Emotes of a scene of two: what the host plays and what the guest plays. */
export interface PairScene {
  host: EmoteId;
  guest: EmoteId;
}

type Rule = { a: string; b?: string; aPlays: EmoteId; bPlays: EmoteId };

/** Pairs first (in either order), then one temperament that leads whoever it meets. */
const RULES: Rule[] = [
  { a: 'grandpa', b: 'fidget', aPlays: 'inMyDay', bPlays: 'forgotWhy' },
  { a: 'tragic', b: 'sleepy', aPlays: 'soliloquy', bPlays: 'goodNight' },
  { a: 'sleepwalker', b: 'butler', aPlays: 'greetWardrobe', bPlays: 'disapprove' },
  { a: 'energetic', b: 'drained', aPlays: 'hop', bPlays: 'fiveMoreMinutes' },
  { a: 'diva', b: 'student', aPlays: 'autograph', bPlays: 'tooFriendly' },
  { a: 'butler', aPlays: 'announceGuest', bPlays: 'nod' },
  { a: 'counter', aPlays: 'countHeads', bPlays: 'nod' },
  { a: 'diva', aPlays: 'autograph', bPlays: 'wave' },
  { a: 'mime', aPlays: 'invisibleWall', bPlays: 'shrug' },
  { a: 'voidSpirit', aPlays: 'welcome', bPlays: 'wave' },
];

/** The scene two temperaments play when they meet; two of a kind do the same thing, mirrored. */
export function pairScene(host: { id: string; emotes: EmoteId[] }, guest: { id: string; emotes: EmoteId[] }): PairScene {
  for (const r of RULES) {
    if (r.b) {
      if (host.id === r.a && guest.id === r.b) return { host: r.aPlays, guest: r.bPlays };
      if (guest.id === r.a && host.id === r.b) return { host: r.bPlays, guest: r.aPlays };
    }
  }
  for (const r of RULES) {
    if (r.b) continue;
    if (host.id === r.a) return { host: r.aPlays, guest: r.bPlays };
    if (guest.id === r.a) return { host: r.bPlays, guest: r.aPlays };
  }
  if (host.id === guest.id) {
    const e = host.emotes[0] ?? 'wave';
    return { host: e, guest: e };
  }
  return { host: 'wave', guest: 'wave' };
}

export type GuestState = 'in' | 'meet' | 'scene' | 'out' | 'gone';

export class Guest {
  readonly renderer: SpriteCharacterRenderer;
  x: number;
  facing: 1 | -1;
  state: GuestState = 'in';
  private target: number;
  private sceneUntil = 0;
  private waitUntil = 0;

  constructor(
    textures: TextureCache,
    readonly character: CharacterData,
    /** Where it comes from (world x, off screen) and where it walks to. */
    from: number,
    to: number,
    /** Crosses the page without stopping (no scene). */
    readonly crossing: boolean,
    /** An existing figure to walk (the Матия that was active until now). */
    renderer?: SpriteCharacterRenderer,
  ) {
    this.renderer = renderer ?? new SpriteCharacterRenderer(textures, character);
    this.x = from;
    this.target = to;
    this.facing = to > from ? 1 : -1;
  }

  get id(): string {
    return this.character.id;
  }

  get walkSpeed(): number {
    return MOVEMENT.walkSpeed * resolveProfile(this.character).walkSpeed;
  }

  /** Walks off towards `to` (off screen) and is gone there. */
  leave(to: number): void {
    this.state = 'out';
    this.target = to;
  }

  /** Stops beside the host; the controller starts the scene. */
  arrived(): boolean {
    return this.state === 'meet';
  }

  playScene(id: EmoteId, now: number): void {
    this.state = 'scene';
    this.renderer.playEmote(id);
    const def = GAME_EMOTES[id];
    this.sceneUntil = now + Math.min(def?.loop ? 3.5 : (def?.seconds ?? 2), 5) + 0.6;
  }

  /** Waits a moment by the host (nobody is home to meet). */
  lingerUntil(t: number): void {
    this.waitUntil = t;
    this.sceneUntil = Infinity;
  }

  update(dt: number, now: number, y: number, faceTo: number | null): void {
    let speed = 0;
    if (this.state === 'in' || this.state === 'out') {
      const d = this.target - this.x;
      const step = this.walkSpeed * dt;
      if (Math.abs(d) <= step) {
        this.x = this.target;
        if (this.state === 'out') this.state = 'gone';
        else this.state = this.crossing ? 'gone' : 'meet';
      } else {
        this.x += Math.sign(d) * step;
        this.facing = d > 0 ? 1 : -1;
        speed = this.walkSpeed;
      }
    } else if (faceTo !== null) {
      this.facing = faceTo > this.x ? 1 : -1;
    }
    if (this.state === 'scene' && now > this.sceneUntil) {
      this.renderer.stopEmote();
      this.state = 'meet';
      this.sceneUntil = Infinity;
    }
    this.renderer.root.position.set(this.x, y, 0);
    this.renderer.update(dt, { speed, walkSpeed: this.walkSpeed, motion: speed ? 'walk' : 'idle', grounded: true, facing: this.facing, cameraYaw: 0, lift: 0 });
  }

  /** Done with its scene (or its wait) and ready to leave. */
  finished(now: number): boolean {
    return this.state === 'meet' && this.sceneUntil === Infinity && now > this.waitUntil;
  }

  hit(ray: THREE.Raycaster): boolean {
    return this.renderer.pickPart(ray) !== null;
  }

  dispose(): void {
    this.renderer.dispose();
  }
}

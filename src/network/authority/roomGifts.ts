import { newGiftBrain, openGift, stepGiftBrain, type GiftBrain } from '../../game/gift/giftBrain';
import type { BadgeView } from '../../model/badges';
import { standable, type NavGrid } from '../../model/navgrid';
import { randomInside } from '../../model/roomShape';
import type { RoomDimensions } from '../../types/subspace';
import type { ServerMessage } from '../protocol';

/**
 * The New Year 2027 gifts in one subspace (server/ny2027.ts has the event's rules): on entering,
 * a player may find one of their waiting gifts here (the roll is the event's); it is theirs alone,
 * nobody else is told. Its brain runs on the room's tick; a click on it is believed only if the
 * player's Матия, as the room last saw her, is near enough. Caught, it opens and stays, strolling.
 */

export type GiftNo = 1 | 2 | 3;

export interface GiftHooks {
  /** Entering: the gift waiting here for this player, or null (the 25% roll, the event open). */
  roll(userId: string): GiftNo | null;
  /**
   * Caught: how many are open now and the badge «2027» with the third; null = refused (caught in
   * another tab already, the event over and its chase never begun). `chased` = the chase had begun.
   */
  catch(userId: string, gift: GiftNo, chased: boolean): { count: number; badge: BadgeView | null; emote?: string; kolpak?: true } | null;
  /** How many this player has opened in subspaces so far (for the count over an opened one). */
  count(userId: string): number;
}

/** How near the Матия must be, m, and the slack for her position being a moment old. */
export const GIFT_REACH = 1.6;
const REACH_SLACK = 0.6;
/** A gift comes out for this long before it can be caught (its spawn), ms. */
const CATCHABLE_AFTER_MS = 2000;
/** How far from the Матия it comes out, m (or as far as the room allows). */
const SPAWN_AWAY = 3;
/** How often its place is sent, in ticks (100 ms each). */
const SEND_EVERY = 2;
/** How long the opening plays before it strolls: 'open' / 'finale' (giftActor's beats). */
const OPEN_S = 2.6;
const FINALE_S = 3.4;
/** After its opening it vanishes (the author, 2026-11-25): gone from the room this long after the catch. */
const GONE_AFTER_OPEN_S = { open: OPEN_S + 1.3, finale: FINALE_S + 1.3 };

interface Live {
  id: string;
  gift: GiftNo;
  userId: string;
  brain: GiftBrain;
  born: number;
  opened: boolean;
  /** Seconds left before an opened gift leaves the room. */
  leaving?: number;
  count: number;
  ticks: number;
}

export class RoomGifts {
  /** By the player's session key (its user id). */
  private readonly live = new Map<string, Live>();
  private seq = 0;

  constructor(
    private readonly hooks: GiftHooks,
    private readonly env: {
      send(userId: string, msg: ServerMessage): void;
      nav(): NavGrid;
      room(): RoomDimensions;
      /** Where the player's Матия is now (the room's last word), or null. */
      matia(userId: string): { x: number; z: number } | null;
      now(): number;
      rand?(): number;
    },
  ) {}

  private rand(): number {
    return this.env.rand?.() ?? Math.random();
  }

  /** A player came in (not hidden): maybe their gift is here. */
  join(userId: string): void {
    this.live.delete(userId);
    const gift = this.hooks.roll(userId);
    if (!gift) return;
    const at = this.spawnPoint(this.env.matia(userId));
    const g: Live = { id: `g${++this.seq}${Math.floor(this.rand() * 1e6).toString(36)}`, gift, userId, brain: newGiftBrain(at.x, at.z), born: this.env.now(), opened: false, count: this.hooks.count(userId), ticks: 0 };
    this.live.set(userId, g);
    this.sendState(g);
  }

  leave(userId: string): void {
    this.live.delete(userId);
  }

  /** The player stays but may not have it any more (gone invisible): it goes from their screen too. */
  drop(userId: string): void {
    const g = this.live.get(userId);
    if (!g) return;
    this.live.delete(userId);
    this.env.send(userId, { type: 'GIFT_GONE', id: g.id });
  }

  /** The player's gift (tests, the dev tools). */
  of(userId: string): Readonly<Live> | null {
    return this.live.get(userId) ?? null;
  }

  private free = (x: number, z: number) => standable(this.env.nav(), { x, z });

  private side(): number {
    const r = this.env.room();
    return Math.min(r.width, r.depth);
  }

  /** Somewhere free at least 3 m from the Матия, or the farthest free spot tried. */
  private spawnPoint(m: { x: number; z: number } | null): { x: number; z: number } {
    const room = this.env.room();
    let best: { x: number; z: number } | null = null;
    let bestD = -1;
    for (let i = 0; i < 40; i++) {
      const p = randomInside(room, 0.5, () => this.rand());
      if (!this.free(p.x, p.z)) continue;
      const d = m ? Math.hypot(p.x - m.x, p.z - m.z) : SPAWN_AWAY;
      if (d >= SPAWN_AWAY) return p;
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    // no free floor found at all: right by her (easy to catch, and honest)
    return best ?? (m ? { x: m.x + 0.8, z: m.z } : { x: 0, z: 0 });
  }

  tick(dt: number): void {
    if (!this.live.size) return;
    const world = { free: this.free, side: this.side() };
    for (const g of this.live.values()) {
      const cue = stepGiftBrain(g.brain, dt, g.opened ? null : this.env.matia(g.userId), world, () => this.rand());
      g.ticks++;
      if (g.leaving !== undefined && (g.leaving -= dt) <= 0) {
        this.live.delete(g.userId);
        this.env.send(g.userId, { type: 'GIFT_GONE', id: g.id });
        continue;
      }
      if (cue || g.ticks % SEND_EVERY === 0) this.sendState(g, cue ?? undefined);
    }
  }

  private sendState(g: Live, cue?: 'notice' | 'jump'): void {
    const b = g.brain;
    const r = (n: number) => Math.round(n * 1000) / 1000;
    this.env.send(g.userId, { type: 'GIFT', id: g.id, gift: g.gift, x: r(b.x), z: r(b.z), vx: r(b.vx), vz: r(b.vz), mode: b.mode, ...(cue ? { cue } : {}), count: g.count });
  }

  /**
   * A click on the gift. Believed when it is this player's gift, out long enough, not opened yet,
   * and their Матия was last seen within reach. `asGuest`: an editor playing as a guest can't catch it.
   */
  catch(userId: string, id: string, asGuest: boolean): void {
    const g = this.live.get(userId);
    if (!g || g.id !== id || g.opened || asGuest) return;
    if (this.env.now() - g.born < CATCHABLE_AFTER_MS || g.brain.mode === 'jump') return;
    const m = this.env.matia(userId);
    if (!m || Math.hypot(m.x - g.brain.x, m.z - g.brain.z) > GIFT_REACH + REACH_SLACK) return;
    const r = this.hooks.catch(userId, g.gift, g.brain.chasedOnce);
    if (!r) {
      this.live.delete(userId);
      this.env.send(userId, { type: 'GIFT_GONE', id: g.id });
      return;
    }
    g.opened = true;
    g.count = r.count;
    openGift(g.brain, r.badge ? FINALE_S : OPEN_S);
    g.leaving = r.badge ? GONE_AFTER_OPEN_S.finale : GONE_AFTER_OPEN_S.open;
    this.env.send(userId, { type: 'GIFT_OPEN', id: g.id, count: r.count, badge: r.badge, ...(r.emote ? { emote: r.emote } : {}), ...(r.kolpak ? { kolpak: true as const } : {}) });
  }
}

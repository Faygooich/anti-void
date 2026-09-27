/** How often one peer may send one kind of message. */
export interface RateRule {
  /** Messages allowed per window. */
  max: number;
  windowMs: number;
  /** Count a strike for gross abuse: this many times the limit inside one window. */
  abuseFactor?: number;
}

/** What to do with a message: handle it, drop it quietly, or drop it and strike the sender. */
export type RateVerdict = 'ok' | 'over' | 'abuse';

/**
 * A sliding-window flood guard for one peer and one kind of message: at most `max` messages
 * in any `windowMs`. Messages over the limit are not counted, so a peer that calms down is
 * served again as soon as its old messages leave the window.
 */
export class RateLimit {
  private times: number[] = [];
  private excess = 0;
  private excessSince = 0;

  constructor(private readonly rule: RateRule) {}

  check(now: number): RateVerdict {
    const { max, windowMs, abuseFactor } = this.rule;
    while (this.times.length && now - this.times[0]! >= windowMs) this.times.shift();
    if (this.times.length < max) {
      this.times.push(now);
      return 'ok';
    }
    if (now - this.excessSince >= windowMs) {
      this.excess = 0;
      this.excessSince = now;
    }
    this.excess += 1;
    return abuseFactor && this.excess + max > max * abuseFactor ? 'abuse' : 'over';
  }

  /** When the next message would be allowed (for a trailing update), ms from `now`. */
  waitMs(now: number): number {
    if (this.times.length < this.rule.max) return 0;
    return Math.max(0, this.times[0]! + this.rule.windowMs - now);
  }
}

/** Per-peer limits of the room authority. */
export const RATE_RULES = {
  /** Kept as it was: 5 messages in any 5 s. */
  chat: { max: 5, windowMs: 5000 },
  /**
   * E presses, clicks and zone crossings: each rule has its own cooldown too; this caps a player
   * going through many objects, or a modified client.
   */
  interact: { max: 12, windowMs: 1000 },
  /** A full snapshot is the costliest thing a peer can ask for (the whole world, up to MBs). */
  resync: { max: 1, windowMs: 2000 },
  /** Clients send 12 Hz. */
  move: { max: 30, windowMs: 1000, abuseFactor: 5 },
  character: { max: 2, windowMs: 1000, abuseFactor: 5 },
  guestbookOpen: { max: 1, windowMs: 1000, abuseFactor: 5 },
  assetRequest: { max: 20, windowMs: 1000, abuseFactor: 5 },
} as const satisfies Record<string, RateRule>;

export type RateKind = keyof typeof RATE_RULES;

/** One peer's guards, created on first use. */
export class RateLimits {
  private readonly limits = new Map<RateKind, RateLimit>();

  get(kind: RateKind): RateLimit {
    let limit = this.limits.get(kind);
    if (!limit) this.limits.set(kind, (limit = new RateLimit(RATE_RULES[kind])));
    return limit;
  }

  check(kind: RateKind, now: number): RateVerdict {
    return this.get(kind).check(now);
  }
}

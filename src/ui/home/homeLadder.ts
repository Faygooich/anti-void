/** Seconds without a sign of life before each step of the idle ladder (× the temperament's tempo). */
export const IDLE_LADDER = { bored: 15, impatient: 30, asleep: 60, gone: 180 } as const;

export type LadderStep = 'awake' | 'bored' | 'impatient' | 'asleep' | 'gone';
/** Where the Матия is on the ladder; `deep` = asleep past the "gone" mark (left, or stayed to sleep on). */
export type IdleStage = 'awake' | 'bored' | 'impatient' | 'asleep' | 'deep';

export function idleStage(idleFor: number, tempo: number): LadderStep {
  const t = idleFor / Math.max(0.05, tempo);
  if (t >= IDLE_LADDER.gone) return 'gone';
  if (t >= IDLE_LADDER.asleep) return 'asleep';
  if (t >= IDLE_LADDER.impatient) return 'impatient';
  if (t >= IDLE_LADDER.bored) return 'bored';
  return 'awake';
}

/** One poke off the count every this many seconds. */
export const POKE_DECAY_S = 3;
/** Pokes whose intervals differ by at most this share count as a rhythm. */
const RHYTHM_TOLERANCE = 0.15;
const RHYTHM_MAX_INTERVAL = 1.3;

/**
 * Counts pokes in a row (1 flinch, 2 an emote, 3 the zone's reaction, 6 annoyed, 10 the finale),
 * forgetting one every few seconds, and hears whether they come in rhythm.
 */
export class PokeLadder {
  private count = 0;
  /** Seconds since the last poke or the last one forgotten. */
  private quiet = 0;
  private times: number[] = [];
  private inRhythm = false;

  get level(): number {
    return this.count;
  }

  poke(time: number): number {
    this.count += 1;
    this.quiet = 0;
    this.times.push(time);
    if (this.times.length > 4) this.times.shift();
    return this.count;
  }

  decay(dt: number): void {
    if (!this.count) return;
    this.quiet += dt;
    if (this.quiet >= POKE_DECAY_S) {
      this.quiet = 0;
      this.count -= 1;
    }
  }

  reset(): void {
    this.count = 0;
    this.times = [];
    this.inRhythm = false;
  }

  /** 'started' on the poke that makes three even intervals, 'broken' on the first uneven one after. */
  rhythm(): 'started' | 'broken' | null {
    const t = this.times;
    const iv = t.slice(1).map((x, i) => x - t[i]!);
    const even = (a: number, b: number) => Math.abs(a - b) <= RHYTHM_TOLERANCE * Math.max(a, b) && Math.max(a, b) <= RHYTHM_MAX_INTERVAL;
    if (iv.length >= 3 && even(iv[0]!, iv[1]!) && even(iv[1]!, iv[2]!)) {
      if (this.inRhythm) return null;
      this.inRhythm = true;
      return 'started';
    }
    if (this.inRhythm && iv.length >= 2 && !even(iv.at(-2)!, iv.at(-1)!)) {
      this.inRhythm = false;
      return 'broken';
    }
    return null;
  }
}

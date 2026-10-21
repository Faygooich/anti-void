/*
 * Церетэл drops in. At every :00 and :30 Moscow time each running subspace with enough things in it
 * and someone inside rolls once; on a hit he pops out somewhere in the room, winks and is gone
 * (the authority picks the spot, every client inside plays it: RoomAuthority.cereteelVisit).
 */

/** Fewer objects than this, and he has nothing to look at. */
export const VISIT_MIN_OBJECTS = 20;
export const VISIT_CHANCE_PER_PLAYER = 0.05;
export const VISIT_CHANCE_PER_VALUE = 0.01;
export const VISIT_CHANCE_MAX = 0.75;

/** Every half hour. Moscow is UTC+3 all year, so its :00 and :30 are UTC's :00 and :30 too. */
const SLOT_MS = 30 * 60_000;

/** 5% for each player inside and 1% for each point of the subspace's value, at most 75%. */
export function visitChance(players: number, value: number): number {
  if (players < 1) return 0;
  return Math.min(VISIT_CHANCE_MAX, players * VISIT_CHANCE_PER_PLAYER + Math.max(0, value) * VISIT_CHANCE_PER_VALUE);
}

/** How long until the next :00 or :30 (Moscow) after `now`. */
export function msUntilNextSlot(now: number): number {
  return SLOT_MS - (now % SLOT_MS);
}

/** A running subspace as the roll sees it. */
export interface VisitRoom {
  objects: number;
  players: number;
  value(): number;
  visit(): void;
}

/** Rolls for every room once; returns how many got a visit. */
export function rollVisits(rooms: Iterable<VisitRoom>, random: () => number = Math.random): number {
  let n = 0;
  for (const room of rooms) {
    if (room.objects < VISIT_MIN_OBJECTS || room.players < 1) continue;
    if (random() >= visitChance(room.players, room.value())) continue;
    room.visit();
    n++;
  }
  return n;
}

/** Rolls at every slot from now on. */
export function startCereteelVisits(rooms: () => Iterable<VisitRoom>): void {
  const next = () => {
    setTimeout(() => {
      const n = rollVisits(rooms());
      if (n) console.log(`[cereteel] visits ${n} subspace(s)`);
      next();
    }, msUntilNextSlot(Date.now()) + 50).unref();
  };
  next();
}

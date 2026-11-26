import { randomBytes } from 'node:crypto';
import type { AppDatabase } from './db';

const EPOCH_KEY = 'roomCache.epoch';
const CLEAN_KEY = 'roomCache.cleanExit';

/**
 * The room-cache epoch. Browsers keep a room's copy by (epoch, id, version) and offer it back on
 * the next visit (src/network/roomCache.ts). A version names the same room content as long as the
 * server never hands it out twice — true while every version a room reached is saved before the
 * process ends. A crash may lose the last unsaved ops, and the next run would reach those
 * versions again with other content: so after any exit that was not clean, the epoch changes and
 * every kept copy is refused once (the room is just sent whole, as before).
 */
export function roomCacheEpoch(db: Pick<AppDatabase, 'getMeta' | 'setMeta'>): { epoch: string; markClean(): void } {
  let epoch = db.getMeta(EPOCH_KEY);
  if (!epoch || db.getMeta(CLEAN_KEY) !== '1') {
    epoch = randomBytes(9).toString('base64url');
    db.setMeta(EPOCH_KEY, epoch);
  }
  db.setMeta(CLEAN_KEY, '0');
  return {
    epoch,
    /** Every room is saved: this run's versions are all in the database. */
    markClean: () => db.setMeta(CLEAN_KEY, '1'),
  };
}

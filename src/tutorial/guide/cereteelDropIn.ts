import type { GameSession } from '../../game/GameSession';
import { NpcObjectView } from '../../game/objects/NpcObjectView';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import { GUIDE_USERNAME } from '../kiss';
import { pop, wakeSound } from '../sound';
import { loadCereteel, loadFaces, type Face } from './cereteel';
import { RoomVisit } from './roomVisit';

/** Half his own size: a little dream walking through. */
const SIZE = 0.5;
/** How long he stands looking round at the Матии before the wink. */
const LOOK_MS = 5000;
/** How long he looks at one Матия before the next. */
const GLANCE_MS = 1700;

let faces: Promise<Partial<Record<Face, CharacterData>>> | null = null;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Церетэл drops in on a busy subspace (the server's half-hourly roll, or the admin's /summon): he
 * comes out of a point at `at`, half his size, hanging in the air if that is where he came out,
 * looks round at the Матии here, winks, gathers into a point and is gone, his cap a moment after
 * him (as at the end of the tutorial). The chat shows him come and go like a player.
 * `stop` ends him at once (the room is left).
 */
export function cereteelDropIn(
  game: GameSession,
  assets: AssetStore,
  at: { x: number; z: number; lift: number },
  note: (kind: 'joined' | 'left', who: string) => void,
): { stop(): void } {
  let visit: RoomVisit | null = null;
  let stopped = false;
  const who = `@${GUIDE_USERNAME}`;
  void (async () => {
    const character = await loadCereteel(assets);
    faces ??= loadFaces(assets, character).catch(() => ({}));
    const drawn = await faces;
    if (stopped) return;
    visit = new RoomVisit(game, assets, character, { ...at, size: SIZE });
    note('joined', who);
    wakeSound();
    pop(true);
    await visit.appear();
    // The Матии here, the nearest first, one after another.
    const others = [...NpcObjectView.players()].sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z));
    for (let t = 0, i = 0; t < LOOK_MS && !stopped; t += GLANCE_MS, i++) {
      visit.look(others.length ? others[i % others.length]! : null);
      await wait(Math.min(GLANCE_MS, LOOK_MS - t));
    }
    if (stopped) return;
    await visit.wink(drawn);
    await wait(300);
    if (stopped) return;
    pop(false);
    await visit.vanish();
    note('left', who);
    visit.dispose();
  })().catch((e: unknown) => console.warn('cereteel drop-in', e));
  return {
    stop() {
      stopped = true;
      visit?.dispose();
    },
  };
}

import { cereteelForNow } from './cereteelSystem';
import type * as THREE from 'three';
import type { GameSession } from '../../game/GameSession';
import { NpcObjectView } from '../../game/objects/NpcObjectView';
import type { AssetStore } from '../../storage/AssetStore';
import { GUIDE_USERNAME } from '../kiss';
import { pop, wakeSound } from '../sound';
import { RoomVisit } from './roomVisit';

/** Half his own size: a little dream walking through. */
const SIZE = 0.5;
/** How long he stands looking round at the Матии before the wink. */
const LOOK_MS = 5000;
/** How long he looks at one Матия before the next. */
const GLANCE_MS = 1700;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A visit going on: ended by `stop`, clicked through `pick`. */
export interface DropIn {
  stop(): void;
  /** A click: true if it lands on him (the first one catches him, see `caught`). */
  pick(raycaster: THREE.Raycaster): boolean;
  /** Is the pointer over him (for the cursor)? */
  over(raycaster: THREE.Raycaster): boolean;
}

/**
 * Церетэл drops in on a busy subspace (the server's half-hourly roll, or the admin's /summon): he
 * comes out of a point at `at`, half his size, hanging in the air if that is where he came out,
 * looks round at the Матии here, winks, gathers into a point and is gone, his cap a moment after
 * him (as at the end of the tutorial). The chat shows him come and go like a player.
 * Clicked while here, he is caught (`caught`, once): he stops looking round and winks at once.
 * `stop` ends him at once (the room is left).
 */
export function cereteelDropIn(
  game: GameSession,
  assets: AssetStore,
  at: { x: number; z: number; lift: number },
  note: (kind: 'joined' | 'left', who: string) => void,
  caught: () => void,
): DropIn {
  let visit: RoomVisit | null = null;
  let stopped = false;
  let gotYou = false;
  const who = `@${GUIDE_USERNAME}`;
  void (async () => {
    // Already in the room's GPU memory (GameSession.cereteel): nothing loads between his steps.
    const held = await game.cereteel.kit;
    if (!held || stopped) return;
    // In the колпак during the New Year event (both looks are already on the GPU).
    const kit = cereteelForNow(held);
    const { character, faces: drawn } = kit;
    visit = new RoomVisit(game, assets, character, { ...at, size: SIZE }, game.cereteel.textures);
    note('joined', who);
    wakeSound();
    pop(true);
    await visit.appear();
    // The Матии here, the nearest first, one after another.
    const others = [...NpcObjectView.players()].sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z));
    for (let t = 0, i = 0; t < LOOK_MS && !stopped && !gotYou; t += GLANCE_MS, i++) {
      visit.look(others.length ? others[i % others.length]! : null);
      // Looked in short steps, so a click is answered at once.
      for (let s = 0; s < Math.min(GLANCE_MS, LOOK_MS - t) && !gotYou; s += 100) await wait(100);
    }
    if (stopped) return;
    // Caught: a wink at whoever clicked (their own Матия).
    if (gotYou) visit.look(null);
    await visit.wink(drawn);
    await wait(300);
    if (stopped) return;
    pop(false);
    await visit.vanish();
    note('left', who);
    visit.dispose();
  })().catch((e: unknown) => console.warn('cereteel drop-in', e));
  const over = (raycaster: THREE.Raycaster) => !stopped && !!visit?.pick(raycaster);
  return {
    stop() {
      stopped = true;
      visit?.dispose();
    },
    over,
    pick(raycaster) {
      if (!over(raycaster)) return false;
      if (!gotYou) {
        gotYou = true;
        caught();
      }
      return true;
    },
  };
}

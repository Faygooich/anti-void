import type { GiftsView, ServerBackend } from '../../backend/ServerBackend';
import { Store } from '../../utils/emitter';

/**
 * The New Year 2027 gifts of this player, as the server last told them (server/ny2027.ts): the
 * home screen draws the ones still running there, «Сёрфинг Сабспейсов» wears a sticker for each one
 * waiting in the subspaces. null = not asked yet (or no server).
 */
export const giftsView = new Store<GiftsView | null>(null);

export async function loadGifts(server: ServerBackend): Promise<void> {
  giftsView.set(await server.giftState());
}

export type GiftId = 1 | 2 | 3;

/** Caught at home and still on their way into the button: their stickers wait until they are in. */
export const giftsFlying = new Store<GiftId[]>([]);

/** The gift has dived into the button: its sticker shows. */
export function homeGiftLanded(gift: GiftId): void {
  giftsFlying.set(giftsFlying.get().filter((g) => g !== gift));
}

/**
 * A gift caught on the home screen. The picture runs on at once (the jump, the sticker); the server
 * is told meanwhile. If it doesn't answer (no network), the gift comes back on the next visit and
 * nothing is lost: until the server knows, no subspace has it.
 */
export function catchHomeGift(server: ServerBackend, gift: GiftId): void {
  giftsFlying.set([...giftsFlying.get(), gift]);
  const v = giftsView.get();
  if (v) giftsView.set({ ...v, homeLeft: v.homeLeft.filter((g) => g !== gift), waiting: v.waiting.includes(gift) ? v.waiting : [...v.waiting, gift].sort() });
  void server
    .giftCatchHome(gift)
    .then((next) => giftsView.set(next))
    .catch((err) => console.warn('[ny2027] the gift caught at home was not saved:', err));
}

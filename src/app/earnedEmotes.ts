import { isEarnedEmote, type EarnedEmote } from '../model/profiles';
import { Store } from '../utils/emitter';

/**
 * The emotes this player has earned (model/profiles EARNED_EMOTES: the New Year's «Хлопушка»…), as
 * the server said on sign-in or when a gift gave one. They play on any Матия with key 5 («Эмоция 5»);
 * the room drops them from anyone who hasn't got them, so this list only decides what is offered.
 */
export const earnedEmotes = new Store<readonly EarnedEmote[]>([]);

export function setEarnedEmotes(ids: readonly string[] | undefined): void {
  earnedEmotes.set((ids ?? []).filter(isEarnedEmote));
}

export function addEarnedEmote(id: string): void {
  if (isEarnedEmote(id) && !earnedEmotes.get().includes(id)) earnedEmotes.set([...earnedEmotes.get(), id]);
}

/**
 * The emote on key 5: the one earned last. When emotes and temperaments can be put together from any
 * emotes, this slot becomes one of the player's own.
 */
export const slotFiveEmote = (): EarnedEmote | null => earnedEmotes.get().at(-1) ?? null;

/** The player's own @nick (without @), for what is drawn from it outside a room (the popper's colours on the home screen). */
export const ownNick = new Store<string | null>(null);

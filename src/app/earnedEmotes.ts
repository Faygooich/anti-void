import { isEarnedEmote, type EarnedEmote } from '../model/profiles';
import type { EmoteId } from '../types/character';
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

/** The emote earned last: key 5 plays it when the character has no fifth emote of its own. */
export const slotFiveEmote = (): EarnedEmote | null => earnedEmotes.get().at(-1) ?? null;

/**
 * What key `slot` (0..9 for keys 1..0) plays for a character with these emotes: its own emote there,
 * or on key 5 with none there, the earned one. An earned emote put in a character's list plays only
 * for whoever has earned it (the room drops it from anyone else too).
 */
export function slotEmote(emotes: readonly EmoteId[], slot: number, earned: readonly EarnedEmote[] = earnedEmotes.get()): EmoteId | null {
  const id = emotes[slot];
  if (id) return isEarnedEmote(id) && !earned.includes(id) ? null : id;
  return slot === 4 ? (earned.at(-1) ?? null) : null;
}

/** The player's own @nick (without @), for what is drawn from it outside a room (the popper's colours on the home screen). */
export const ownNick = new Store<string | null>(null);

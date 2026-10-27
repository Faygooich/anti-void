import type { BadgeView } from '../../model/badges';
import { Store } from '../../utils/emitter';

/** Badges waiting for their award scene, oldest first (AwardHost plays them one after another). */
export const awardQueue = new Store<BadgeView[]>([]);

/** New badges from the server (notices, or one just earned in a room); each is queued once. */
export function queueAwards(list: readonly BadgeView[]): void {
  const waiting = new Set(awardQueue.get().map((b) => b.id));
  const fresh = list.filter((b) => b.data.scene !== 'silent' && !waiting.has(b.id) && !played.has(b.id));
  if (fresh.length) awardQueue.set([...awardQueue.get(), ...fresh]);
}

/** Played in this tab already (the server is told, but a notice may come again before it hears). */
const played = new Set<string>();

/** The admin's «Вручить себе»: the scene alone, wherever one is (nothing is given, no profile opens). */
const PREVIEW = 'preview:';
export function previewAward(badge: BadgeView): void {
  const id = PREVIEW + badge.id;
  awardQueue.set([...awardQueue.get().filter((b) => b.id !== id), { ...badge, id, data: { ...badge.data, scene: 'room' } }]);
}
export const isPreview = (id: string): boolean => id.startsWith(PREVIEW);

export function takeAward(id: string): void {
  if (isPreview(id)) return awardQueue.set(awardQueue.get().filter((b) => b.id !== id));
  played.add(id);
  awardQueue.set(awardQueue.get().filter((b) => b.id !== id));
}

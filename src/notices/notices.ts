import type { Notice } from '../model/notices';
import { Store } from '../utils/emitter';

export type { Notice };

/** This player's live notifications, newest first. */
export const notices = new Store<Notice[]>([]);

const readKey = (accountId: string) => `anti-void.noticesRead.${accountId}`;

/** Ids this player has already read (kept in this browser). */
export function readNotices(accountId: string): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(readKey(accountId)) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markNoticesRead(accountId: string, ids: readonly string[]): void {
  const all = readNotices(accountId);
  for (const id of ids) all.add(id);
  // Only the live ones are worth keeping.
  const live = new Set(notices.get().map((n) => n.id));
  try {
    localStorage.setItem(readKey(accountId), JSON.stringify([...all].filter((id) => live.has(id))));
  } catch {
    /* private window: read state lives until reload */
  }
}

/** Dev only: `?notices=demo` puts sample notifications in the corner (`?notices=reset`: all unread again). */
export function demoNotices(): Notice[] | null {
  if (!import.meta.env.DEV) return null;
  const mode = new URLSearchParams(location.search).get('notices');
  if (mode !== 'demo' && mode !== 'reset') return null;
  if (mode === 'reset') {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('anti-void.noticesRead.')) localStorage.removeItem(k);
    } catch {
      /* nothing kept */
    }
  }
  const now = Date.now();
  const day = 86_400_000;
  return [
    { id: 'demo-4', text: 'Новости игры теперь в t.me/antivoid_game, а поддержать нас можно на https://boosty.to/antivoid.', createdAt: now - 600_000, expiresAt: now + day, dismissOnRead: false },
    { id: 'demo-3', text: '**Завтра в 18:00** сервер перезапустится на пару минут.\nСохраните комнаты, чтобы ничего не потерять. Подробности в **t.me/antivoid_game**.', createdAt: now - 3_600_000, expiresAt: now + day, dismissOnRead: false },
    { id: 'demo-2', text: 'В @subtale открылся @subtalegrillbys, заходите посмотреть.', createdAt: now - day, expiresAt: now + 6 * day, dismissOnRead: false },
    { id: 'demo-1', text: 'Спасибо, что прошли туториал! Если что-то непонятно, пишите в «Поддержку».', createdAt: now - 2 * day, expiresAt: now + 5 * day, dismissOnRead: true },
  ];
}

/**
 * "What's new" on the home screen. The newest entry goes first; its card shows until the player
 * closes it, and comes back once when a newer entry is added. Give each entry a fresh `id`.
 */
export interface ChangelogEntry {
  id: string;
  /** ISO date of the update. */
  date: string;
  /** A headline and a few short paragraphs. */
  ru: { title: string; paragraphs: string[] };
  en: { title: string; paragraphs: string[] };
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-09-24-phones',
    date: '2026-09-24',
    ru: {
      title: 'Поддержка телефонов',
      paragraphs: [
        'Теперь, чтобы управлять вашим персонажем, вы можете использовать касания или джойстик. Поменять их можно через Меню → Управление.',
        'Рекомендовано играть с телефонов, держа их в горизонтальном положении.',
        'Экраны, меню, чат, редакторы и многое другое подстроены под маленький экран и управление пальцами.',
      ],
    },
    en: {
      title: 'Phone support',
      paragraphs: [
        'You can now control your character with taps or a joystick. Switch between them in Menu → Controls.',
        'We recommend playing on phones held in landscape.',
        'Screens, menus, chat, editors and much more now fit small screens and finger controls.',
      ],
    },
  },
];

const SEEN_KEY = 'anti-void.changelog.seen';

/** The id of the entry the player last closed, if any. */
export function changelogSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function markChangelogSeen(id: string): void {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    /* private mode: it will show again next visit */
  }
}

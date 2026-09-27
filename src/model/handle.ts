/**
 * Subspace @ids, Telegram-style: Latin letters, digits and `_`, 4–32 characters, starting with a
 * letter. Case-insensitive — stored lowercase. The @id is how people find a subspace; the
 * subspace itself keeps its own stable id, so changing the @id never recreates the room.
 */
export const HANDLE_RE = /^[a-z][a-z0-9_]{3,31}$/;

/** "@My_Room", " my_room " → "my_room", or null when it can't be a handle. */
export function normalizeHandle(input: string): string | null {
  const h = input.trim().replace(/^@+/, '').toLowerCase();
  return HANDLE_RE.test(h) ? h : null;
}

/** A readable default @id from a name: transliterated, trimmed, padded, plus a short suffix. */
export function suggestHandle(name: string, taken: (h: string) => boolean = () => false): string {
  const base =
    translit(name.toLowerCase())
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^[_0-9]+|_+$/g, '')
      .slice(0, 24) || 'subspace';
  const padded = base.length < 4 ? `${base}_room` : base;
  if (!taken(padded)) return padded;
  for (let i = 2; i < 1000; i++) {
    const h = `${padded.slice(0, 27)}_${i}`;
    if (!taken(h)) return h;
  }
  return `${padded.slice(0, 20)}_${Date.now().toString(36)}`;
}

const RU: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function translit(s: string): string {
  let out = '';
  for (const ch of s) out += RU[ch] ?? ch;
  return out;
}

/**
 * Names nobody can newly take — neither a player nor a subspace — so no one can pass for the
 * site itself. Whoever already holds one keeps it.
 */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([
  'admin', 'administrator', 'admins', 'moderator', 'moderators', 'mod', 'mods', 'staff', 'team',
  'support', 'help', 'official', 'system', 'root', 'server', 'api', 'anti_void', 'antivoid', 'antipustota',
  'home', 'profile', 'settings', 'login', 'register', 'everyone', 'here', 'null', 'undefined',
]);

/** Account logins follow the same shape (3–24 chars) so @username and @subspace look alike. */
export const USERNAME_RE = /^[a-z][a-z0-9_]{2,23}$/;

export function normalizeUsername(input: string): string | null {
  const u = input.trim().replace(/^@+/, '').toLowerCase();
  return USERNAME_RE.test(u) ? u : null;
}

import { z } from 'zod';

/** What a profile counts about its player (the server works it out). */
export interface ProfileStats {
  /** Subspaces they own. */
  rooms: number;
  /** Different players who have been inside their subspaces. */
  guests: number;
  /** Drawings guests left in their subspaces' guestbooks. */
  drawings: number;
  /** Stickers others stuck on their profile (hanging or in the archive). */
  stickers: number;
  /** Time spent inside subspaces, seconds. */
  playedSeconds: number;
  /** Матии they have made. */
  matias: number;
  /** Badges they have (not the archived ones). */
  badges: number;
}

export const emptyStats = (): ProfileStats => ({ rooms: 0, guests: 0, drawings: 0, stickers: 0, playedSeconds: 0, matias: 0, badges: 0 });

// ── what a badge is ─────────────────────────────────────────────

/**
 * How the pin's face is finished: a drawn glint (gloss), a fine grain (matte), a rainbow film (holo),
 * a riso print whose colour layers part as it turns (riso), a soft sheen round the edge when tilted (velvet),
 * fine glitter, each flake catching the lamp at its own angle (glitter; first worn by «2027»).
 */
export const BADGE_FINISHES = ['gloss', 'matte', 'holo', 'riso', 'velvet', 'glitter'] as const;
export type BadgeFinish = (typeof BADGE_FINISHES)[number];

/** Where the award scene plays: at once wherever the player is, on the main menu, or nowhere. */
export const BADGE_SCENES = ['room', 'menu', 'silent'] as const;
export type BadgeScene = (typeof BADGE_SCENES)[number];

/** The numbers a «stat» badge can wait for (hours = time inside subspaces, badges = other badges had). */
export const BADGE_STATS = ['rooms', 'guests', 'drawings', 'matias', 'stickers', 'hours', 'badges'] as const;
export type BadgeStat = (typeof BADGE_STATS)[number];

/** The pictures a badge without its own uploaded image is drawn with (src/ui/badges/pinArt.ts). */
export const PIN_GLYPHS = ['key', 'shield', 'cake', 'house', 'people', 'pencil', 'flag', 'lotus', 'crown', 'star', 'heart'] as const;
export type PinGlyph = (typeof PIN_GLYPHS)[number];

/** The Tab list's signs: the staff's ranks and a player's role in the room. */
export const ROLE_SIGNS = ['admin', 'moderator', 'owner', 'editor'] as const;
export type RoleSign = (typeof ROLE_SIGNS)[number];

/** ny2027 = caught the New Year gift (31.12 to 4.01, 2027); its holders stand on the group photo. */
export const BADGE_EVENTS = ['cereteelCatch', 'darkness', 'tutorial', 'ny2027'] as const;
export type BadgeEvent = (typeof BADGE_EVENTS)[number];

/** How a badge comes to a player. */
export const badgeRuleSchema = z.discriminatedUnion('kind', [
  /** Only the admin gives and takes it. */
  z.object({ kind: z.literal('manual') }),
  /** Held while the account has this staff role; taken away with it. */
  z.object({ kind: z.literal('role'), role: z.enum(['admin', 'moderator']) }),
  /** When a number the profile counts reaches `min`. */
  z.object({ kind: z.literal('stat'), stat: z.enum(BADGE_STATS), min: z.number().int().min(1).max(1_000_000) }),
  /** When the account is this many days old. */
  z.object({ kind: z.literal('age'), days: z.number().int().min(1).max(36500) }),
  /** The first `n` players to make a subspace (counted back from the oldest subspace that still exists). */
  z.object({ kind: z.literal('firstCreators'), n: z.number().int().min(1).max(100_000) }),
  /** Something done in the game: clicking a visiting Церетэл, staying in Lowerspace to the very end, going through the tutorial. */
  z.object({ kind: z.literal('event'), event: z.enum(BADGE_EVENTS) }),
  /** Staying this many hours on end in a subspace with nobody else in it (an invisible admin is not counted). */
  z.object({ kind: z.literal('alone'), hours: z.number().min(0.1).max(1000) }),
  /** For a donation: given by the admin in «За донаты», each one with its own thanks to the player. */
  z.object({ kind: z.literal('donation') }),
  /** Not a badge to earn: the Tab list's sign for a rank or a role in the room. */
  z.object({ kind: z.literal('roleSign'), sign: z.enum(ROLE_SIGNS) }),
]);
export type BadgeRule = z.infer<typeof badgeRuleSchema>;

const sha = z.string().regex(/^[0-9a-f]{64}$/);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const text = (max: number) => z.string().max(max).transform((s) => s.trim());

export const BADGE_PLATE_SIZE = { min: 0.5, max: 2 } as const;

export const BADGE_LIMITS = { name: 40, desc: 200, ring: 40 } as const;

/** A badge as the admin makes it in «Значки». */
export const badgeDataSchema = z.object({
  name: z.object({ ru: text(BADGE_LIMITS.name).default(''), en: text(BADGE_LIMITS.name).default('') }).default(() => ({ ru: '', en: '' })),
  desc: z.object({ ru: text(BADGE_LIMITS.desc).default(''), en: text(BADGE_LIMITS.desc).default('') }).default(() => ({ ru: '', en: '' })),
  /** The round picture, 512 px (the card, the award scene) and 128 px (the plate, the Tab list). */
  image: sha.nullable().default(null),
  thumb: sha.nullable().default(null),
  finish: z.preprocess((v) => (v === 'metal' ? 'gloss' : v), z.enum(BADGE_FINISHES)).default('gloss'),
  /** The rolled edge's colour. */
  rim: color.default('#e9e5dc'),
  /** A picture over the rim's colour (any texture), and the back with its pin (else the drawn metal one). */
  rimImage: sha.nullable().default(null),
  backImage: sha.nullable().default(null),
  /** Who drew the picture: an account's username (no «@»), or empty. */
  artist: z
    .string()
    .max(40)
    .transform((s) => s.trim().replace(/^@+/, '').toLowerCase())
    .default(''),
  /** Others' collections show «???» until it is earned. */
  secret: z.boolean().default(false),
  scene: z.enum(BADGE_SCENES).default('room'),
  /** How big its pin is on a profile's badges plate, as a multiple of the usual size (nowhere else). */
  plateSize: z.number().min(BADGE_PLATE_SIZE.min).max(BADGE_PLATE_SIZE.max).default(1),
  rule: badgeRuleSchema.default({ kind: 'manual' }),
  /** Drawn in its place until a picture is uploaded: a colour, a glyph and words round the edge. */
  fallback: z
    .object({ bg: color.default('#ffe27a'), fg: color.default('#2c2a27'), glyph: z.enum(PIN_GLYPHS).default('star'), ring: text(BADGE_LIMITS.ring).default('') })
    .default(() => ({ bg: '#ffe27a', fg: '#2c2a27', glyph: 'star' as const, ring: '' })),
});
export type BadgeData = z.infer<typeof badgeDataSchema>;

export const BADGE_ID_RE = /^[a-z0-9-]{1,40}$/;

export interface BadgeDef {
  id: string;
  /** Its place in the admin's list: the default order on plates and in collections. */
  sort: number;
  /** Hidden from everyone (kept, can come back). */
  archived: boolean;
  data: BadgeData;
}

/** A badge a player has, as a profile, the award scene and the Tab list get it. */
export interface BadgeView {
  id: string;
  data: BadgeData;
  /** When it came (ISO); empty for a role sign. */
  gotAt: string;
  /** How many players have it. */
  owners: number;
  /** The admin's own thanks to this player (a donation badge), shown on its card to everyone. */
  note?: string;
}

/** How long a donation badge's thanks can be. */
export const BADGE_NOTE_MAX = 300;

/** The pictures a badge uses (kept by the server's asset clean-up). */
export const badgeAssetIds = (d: BadgeData): string[] => [d.image, d.thumb, d.rimImage, d.backImage].filter((a): a is string => !!a);

/** A badge's name in a language (the Russian one when there is no English). */
export const badgeName = (d: BadgeData, lang: string): string => (lang === 'en' && d.name.en) || d.name.ru || d.name.en;
export const badgeDesc = (d: BadgeData, lang: string): string => (lang === 'en' && d.desc.en) || d.desc.ru || d.desc.en;

const DAY_MS = 24 * 3600_000;

/**
 * Whether the player should have a badge that comes by itself (role, numbers, account age), or
 * null for those given another way (by hand, by an event, to the first creators; role signs).
 */
export function autoEligible(rule: BadgeRule, stats: ProfileStats, role: 'user' | 'moderator' | 'admin', createdAt: string, now = Date.now()): boolean | null {
  switch (rule.kind) {
    case 'role':
      return role === rule.role;
    case 'stat': {
      const have = rule.stat === 'hours' ? stats.playedSeconds / 3600 : stats[rule.stat];
      return have >= rule.min;
    }
    case 'age':
      return now - Date.parse(createdAt) >= rule.days * DAY_MS;
    default:
      return null;
  }
}

// ── the plate in the profile head ────────────────────────────────

/** Safety limit only: how many badges fit on a plate is decided by its free room (findSpot), not by this number. */
export const BADGE_PLATE_MAX = 200;
/** How many badges a player shows beside the name in the Tab list. */
export const BADGE_TAB_MAX = 3;

export const badgePinSchema = z.object({
  id: z.string().regex(BADGE_ID_RE),
  /** The centre, in % of the plate. */
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  /** Degrees. */
  rot: z.number().min(-45).max(45),
});
export type BadgePin = z.infer<typeof badgePinSchema>;

/** Where the owner put the badges on the plate, which ones they took off it, and the 1-3 shown in the Tab list. */
export const badgeBoardSchema = z.object({
  pins: z.array(badgePinSchema).max(BADGE_PLATE_MAX).default([]),
  stowed: z.array(z.string().regex(BADGE_ID_RE)).max(500).default([]),
  tab: z.array(z.string().regex(BADGE_ID_RE)).max(BADGE_TAB_MAX).default([]),
});
export type BadgeBoard = z.infer<typeof badgeBoardSchema>;

/**
 * The badges hanging on a plate: the ones the owner placed (if still had), then the newest of the
 * rest not taken off, as many as the plate has room for (a new badge hangs by itself while there is room; the cap is only a safety limit).
 * `newestFirst` are the ids the player has, newest first.
 */
export function hangingIds(board: BadgeBoard, newestFirst: readonly string[]): string[] {
  const have = new Set(newestFirst);
  const placed = board.pins.map((p) => p.id).filter((id, i, all) => have.has(id) && all.indexOf(id) === i);
  const stowed = new Set(board.stowed);
  const rest = newestFirst.filter((id) => !placed.includes(id) && !stowed.has(id));
  return [...placed, ...rest].slice(0, BADGE_PLATE_MAX);
}

// ── the badges the game starts with ──────────────────────────────

type Seed = { id: string; data: z.input<typeof badgeDataSchema> };
const fb = (bg: string, fg: string, glyph: PinGlyph, ring: string) => ({ bg, fg, glyph, ring });

/** Written once into a database that has no badges yet; the admin changes them from there. */
export const BUILTIN_BADGES: Seed[] = [
  {
    id: 'admin',
    data: { name: { ru: 'Администратор', en: 'Admin' }, desc: { ru: 'Держит ключи от Анти-пустоты.', en: 'Holds the keys to the Anti-void.' }, rim: '#d9b45a', scene: 'menu', rule: { kind: 'role', role: 'admin' }, fallback: fb('#2c2a27', '#f4d27a', 'key', 'АДМИН · АНТИ-ПУСТОТА · ') },
  },
  {
    id: 'moderator',
    data: { name: { ru: 'Модератор', en: 'Moderator' }, desc: { ru: 'Следит, чтобы в сабспейсах было хорошо.', en: 'Keeps the subspaces a good place.' }, scene: 'menu', rule: { kind: 'role', role: 'moderator' }, fallback: fb('#3f6fb0', '#ffffff', 'shield', 'МОДЕРАТОР · МОДЕРАТОР · ') },
  },
  {
    id: 'year',
    data: { name: { ru: 'Старожил', en: 'Old-timer' }, desc: { ru: 'Год на Анти-пустоте.', en: 'A year on the Anti-void.' }, finish: 'matte', scene: 'menu', rule: { kind: 'age', days: 365 }, fallback: fb('#f1c3a0', '#7a4a2a', 'cake', 'ГОД · ГОД · ГОД · ГОД · ') },
  },
  {
    id: 'first-room',
    data: { name: { ru: 'Свой сабспейс', en: 'A subspace of my own' }, desc: { ru: 'Построил(а) свой первый сабспейс.', en: 'Built their first subspace.' }, scene: 'menu', rule: { kind: 'stat', stat: 'rooms', min: 1 }, fallback: fb('#9fd0a8', '#24452c', 'house', 'СВОЙ УГОЛ · СВОЙ УГОЛ · ') },
  },
  {
    id: 'guests-10',
    data: { name: { ru: '10 гостей', en: '10 guests' }, desc: { ru: 'В твоих сабспейсах побывало десять разных игроков.', en: 'Ten different players have been in your subspaces.' }, scene: 'menu', rule: { kind: 'stat', stat: 'guests', min: 10 }, fallback: fb('#fff3c4', '#2c2a27', 'people', 'ГОСТИ · ГОСТИ · ГОСТИ · ') },
  },
  {
    id: 'guests-100',
    data: { name: { ru: '100 гостей', en: '100 guests' }, desc: { ru: 'В твоих сабспейсах побывало сто разных игроков.', en: 'A hundred different players have been in your subspaces.' }, rim: '#d9b45a', scene: 'menu', rule: { kind: 'stat', stat: 'guests', min: 100 }, fallback: fb('#ffe27a', '#2c2a27', 'people', 'СТО ГОСТЕЙ · СТО ГОСТЕЙ · ') },
  },
  {
    id: 'drawings-10',
    data: { name: { ru: '10 рисунков', en: '10 drawings' }, desc: { ru: 'Гости оставили десять рисунков в твоих гостевых.', en: 'Guests left ten drawings in your guestbooks.' }, finish: 'matte', scene: 'menu', rule: { kind: 'stat', stat: 'drawings', min: 10 }, fallback: fb('#ffffff', '#2c2a27', 'pencil', 'РИСУНКИ · РИСУНКИ · ') },
  },
  {
    id: 'drawings-100',
    data: { name: { ru: '100 рисунков', en: '100 drawings' }, desc: { ru: 'Гости оставили сто рисунков в твоих гостевых.', en: 'Guests left a hundred drawings in your guestbooks.' }, rim: '#d9b45a', scene: 'menu', rule: { kind: 'stat', stat: 'drawings', min: 100 }, fallback: fb('#f6efe2', '#2c2a27', 'pencil', 'СТО РИСУНКОВ · СТО РИСУНКОВ · ') },
  },
  {
    id: 'cereteel',
    data: { name: { ru: 'Поймал Церетэла', en: 'Caught Cereteel' }, desc: { ru: 'Успел кликнуть, пока он не исчез. Он подмигнул именно тебе.', en: 'Clicked him before he vanished. He winked at you.' }, finish: 'holo', scene: 'room', rule: { kind: 'event', event: 'cereteelCatch' }, fallback: fb('#f7c6d9', '#7b2c55', 'lotus', 'ЦЕРЕТЭЛ · ЦЕРЕТЭЛ · ') },
  },
  {
    id: 'pioneer',
    data: { name: { ru: 'Первопроходец', en: 'Pioneer' }, desc: { ru: 'Один из первых ста, кто построил свой сабспейс в Анти-пустоте.', en: 'One of the first hundred to build a subspace in the Anti-void.' }, rim: '#d9b45a', scene: 'menu', rule: { kind: 'firstCreators', n: 100 }, fallback: fb('#2f5d4e', '#ffe9a3', 'flag', 'ПЕРВЫЕ СТО · ПЕРВЫЕ СТО · ') },
  },
  // Only a name, no words under it; a black placeholder until the admin puts the real picture on.
  { id: 'ny2027', data: { name: { ru: '2027', en: '2027' }, desc: { ru: 'С новым годом d;)', en: 'Happy New Year d;)' }, finish: 'glitter', scene: 'room', rule: { kind: 'event', event: 'ny2027' }, fallback: fb('#1f3550', '#f4f3f0', 'star', '2027 · 2027 · 2027 · 2027 · ') } },
  { id: 'darkness', data: { name: { ru: 'Тьма', en: 'Darkness' }, scene: 'menu', rule: { kind: 'event', event: 'darkness' }, fallback: fb('#000000', '#000000', 'star', '') } },
  { id: 'sign-owner', data: { name: { ru: 'Владелец сабспейса', en: 'Subspace owner' }, scene: 'silent', rule: { kind: 'roleSign', sign: 'owner' }, fallback: fb('#ffe27a', '#2c2a27', 'crown', '') } },
  { id: 'sign-editor', data: { name: { ru: 'Соредактор', en: 'Co-editor' }, finish: 'matte', scene: 'silent', rule: { kind: 'roleSign', sign: 'editor' }, fallback: fb('#ffffff', '#2c2a27', 'pencil', '') } },
];

/** A Tab list sign, not a badge to earn. */
export const isRoleSign = (d: BadgeData): boolean => d.rule.kind === 'roleSign';

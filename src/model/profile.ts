import { z } from 'zod';
import { badgeBoardSchema, type BadgeView, type ProfileStats } from './badges';
import type { Sticker } from './stickers';
import type { CharacterData } from '../types/character';
import type { WindowLook } from './look';

/**
 * A player's profile: what they tell about themselves on anti-void.ru/@nick. Stored as one JSON
 * document per account; every field has a default, so an older document (or none) reads as a
 * complete profile and new fields can be added later without a migration.
 */
export const PROFILE_LIMITS = {
  displayName: 32,
  status: 80,
  about: 1000,
} as const;

/** One line: no line breaks, no runs of spaces. */
const line = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, max));

/** Paragraphs: line breaks kept, but at most one empty line between them. */
const paragraphs = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) =>
      s
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, max),
    );

const assetId = z.string().regex(/^[0-9a-f]{64}$/);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i).transform((c) => c.toLowerCase());
const num = (min: number, max: number, dflt: number) => z.number().finite().transform((v) => Math.min(max, Math.max(min, v))).default(dflt);

/** A picture of your own instead of the Матия's portrait: square or round, zoomed and moved inside. */
export const profileAvatarSchema = z.object({
  asset: assetId.nullable().default(null),
  shape: z.enum(['square', 'circle']).default('square'),
  zoom: num(1, 4, 1),
  /** -1…1: which part of the picture is in the middle. */
  x: num(-1, 1, 0),
  y: num(-1, 1, 0),
  /** Pixel art: scaled without smoothing, every pixel a crisp square. */
  pixelated: z.boolean().default(false),
});

/** A frame over the avatar (a picture with a transparent middle), `scale` times its size. */
export const profileFrameSchema = z.object({
  asset: assetId.nullable().default(null),
  scale: num(1, 1.6, 1.2),
  pixelated: z.boolean().default(false),
});

/** Under the whole window. */
export const profileBackgroundSchema = z.object({
  kind: z.enum(['none', 'color', 'gradient', 'image']).default('none'),
  color: hex.default('#f4f3f0'),
  color2: hex.default('#d9dcf7'),
  angle: num(0, 360, 160),
  asset: assetId.nullable().default(null),
  fit: z.enum(['cover', 'tile']).default('cover'),
  /** 0…0.8: darkens the picture so the text on it stays readable. */
  dim: num(0, 0.8, 0),
  blur: num(0, 20, 0),
  pixelated: z.boolean().default(false),
});

/** null: the game's own colour. */
export const profileColorsSchema = z.object({
  text: hex.nullable().default(null),
  accent: hex.nullable().default(null),
  panel: hex.nullable().default(null),
  /** How solid the panels over the background are. */
  panelOpacity: num(0, 1, 0.82),
});

/**
 * A font: 'default' (the game's own), 'p:<id>' (one of the ready-made or classic fonts) or
 * 'f:<asset>' (a font file of your own).
 */
export const fontRefSchema = z.string().regex(/^(default|p:[a-z0-9-]{1,40}|f:[0-9a-f]{64})$/);
export type FontRef = string;

/** Each text of a profile has its own font. */
export const PROFILE_FONT_FIELDS = ['name', 'caption', 'status', 'heading', 'about', 'buttons'] as const;
export type ProfileFontField = (typeof PROFILE_FONT_FIELDS)[number];
export const profileFontsSchema = z.object({
  name: fontRefSchema.default('default'),
  /** @nick and «На Анти-пустоте с …». */
  caption: fontRefSchema.default('default'),
  status: fontRefSchema.default('default'),
  /** Titles of the blocks («О себе»…). */
  heading: fontRefSchema.default('default'),
  about: fontRefSchema.default('default'),
  /** «Ссылка на профиль», «Редактировать». */
  buttons: fontRefSchema.default('default'),
});

/**
 * How the panels (the head, «О себе», later blocks) look. 'sketch' (Набросок) is drawn by hand like the
 * interface; 'pixel2', 'retro2' and 'outline2' are the redrawn «Пиксельные», «Ретро-окно» and «Рамка».
 * The first ones ('pixel', 'retro', 'outline') and «Тетрадь» stay as they were for whoever has them.
 */
export const PANEL_STYLES = ['sketch', 'modern', 'pixel', 'retro', 'notebook', 'outline', 'none', 'pixel2', 'retro2', 'outline2'] as const;
export type PanelStyle = (typeof PANEL_STYLES)[number];
/** The styles offered in the picker; an older one shows there only while it is the chosen one. */
export const PICKED_PANEL_STYLES: readonly PanelStyle[] = ['sketch', 'modern', 'pixel2', 'retro2', 'outline2', 'none'];
/** Only a line round the panel, no plate under the text. */
export const lineOnly = (style: PanelStyle): boolean => style === 'outline' || style === 'outline2';

/** A picture of your own drawn around every panel, 9-slice: corners kept, edges stretched or repeated. */
export const profilePanelImageSchema = z.object({
  asset: assetId.nullable().default(null),
  /** How far in from the picture's edges the corners go, in its own pixels. */
  slice: num(1, 256, 16),
  /** How thick the drawn border is, in screen pixels. */
  width: num(1, 96, 16),
  repeat: z.enum(['stretch', 'round', 'repeat']).default('stretch'),
  /** The picture's middle fills the panel too. */
  fill: z.boolean().default(true),
  pixelated: z.boolean().default(false),
});

export const profilePanelsSchema = z.object({
  // New looks are drawn by hand («Набросок»); saved ones keep the style they were saved with.
  style: z.enum(PANEL_STYLES).default('sketch'),
  radius: num(0, 32, 14),
  borderWidth: num(0, 8, 0),
  borderColor: hex.nullable().default(null),
  shadow: z.enum(['none', 'soft', 'hard']).default('none'),
  /** The background seen through a panel is blurred. */
  blur: z.boolean().default(true),
  image: profilePanelImageSchema.default(() => profilePanelImageSchema.parse({})),
});

/** The uploaded file behind a font reference, if it is one. */
export function fontRefAsset(ref: FontRef): string | null {
  return ref.startsWith('f:') ? ref.slice(2) : null;
}

/** A font file of your own: up to this many bytes. */
export const MAX_FONT_BYTES = 4 * 1024 * 1024;

/** A block's id, unique within the profile. */
const blockId = z.string().regex(/^[a-z0-9_-]{1,24}$/);
/** How many subspaces one showcase holds. */
export const SHOWCASE_MAX = 6;
export const BLOCKS_MAX = 20;

/** «О себе»: the about text, where the player puts it. */
export const aboutBlockSchema = z.object({ id: blockId, type: z.literal('about') });
/** A showcase of subspaces: the player's own and those they co-edit, each with a line of its own. */
export const roomsBlockSchema = z.object({
  id: blockId,
  type: z.literal('rooms'),
  title: line(60).default(''),
  rooms: z
    .array(z.object({ id: z.string().regex(/^s_[A-Za-z0-9_-]{1,40}$/), note: line(80).default('') }))
    .max(SHOWCASE_MAX)
    .default([])
    // The same subspace once.
    .transform((rooms) => rooms.filter((r, i) => rooms.findIndex((o) => o.id === r.id) === i)),
});
/** How many Матии one stage holds. */
export const STAGE_MAX = 8;
/** «Мои Матии»: the player's chosen Матии standing together on a live stage, each with a line. */
export const matiasBlockSchema = z.object({
  id: blockId,
  type: z.literal('matias'),
  title: line(60).default(''),
  matias: z
    .array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), note: line(80).default('') }))
    .max(STAGE_MAX)
    .default([])
    .transform((list) => list.filter((m, i) => list.findIndex((o) => o.id === m.id) === i)),
});
/** «Текст»: a title and text with simple marks (**bold**, *italic*, ~~struck~~, @links), aligned. */
export const TEXT_BLOCK_MAX = 2000;
export const textBlockSchema = z.object({
  id: blockId,
  type: z.literal('text'),
  title: line(60).default(''),
  text: paragraphs(TEXT_BLOCK_MAX).default(''),
  align: z.enum(['left', 'center', 'right']).default('left'),
});

/** «Статистика»: what the server counts about the player. */
export const statsBlockSchema = z.object({ id: blockId, type: z.literal('stats'), title: line(60).default('') });

/**
 * «Достижения»: what the player earned in subspaces, grouped by room. `hidden` holds what they
 * chose not to show: a room's id (all of its), or `roomId/achievementId`.
 */
export const achievementsBlockSchema = z.object({
  id: blockId,
  type: z.literal('achievements'),
  title: line(60).default(''),
  hidden: z.array(z.string().max(140)).max(500).default([]),
});

/** The key a hidden achievement is kept under. */
export const achievementKey = (a: { roomId: string; id: string }) => `${a.roomId}/${a.id}`;

/** Whether a profile hides this achievement (by itself, or its whole room). */
export function achievementHidden(p: ProfileData, a: { roomId: string; id: string }): boolean {
  const key = achievementKey(a);
  return p.blocks.some((b) => b.type === 'achievements' && (b.hidden.includes(a.roomId) || b.hidden.includes(key)));
}

/** «Картинки»: up to 6 pictures or GIFs with captions, laid out one under another, in a grid or a strip. */
export const IMAGES_MAX = 6;
export const imagesBlockSchema = z.object({
  id: blockId,
  type: z.literal('images'),
  title: line(60).default(''),
  layout: z.enum(['single', 'grid', 'strip']).default('grid'),
  /** Height of each picture, CSS px. */
  height: num(80, 640, 240),
  /** 'cover': fills its place, cut at the edges; 'contain': whole. */
  fit: z.enum(['cover', 'contain']).default('cover'),
  images: z
    .array(z.object({ asset: assetId, caption: line(80).default(''), pixelated: z.boolean().default(false) }))
    .max(IMAGES_MAX)
    .default([]),
});

export const profileBlockSchema = z.discriminatedUnion('type', [aboutBlockSchema, roomsBlockSchema, matiasBlockSchema, textBlockSchema, imagesBlockSchema, statsBlockSchema, achievementsBlockSchema]);
export type ProfileBlock = z.infer<typeof profileBlockSchema>;
export type RoomsBlock = z.infer<typeof roomsBlockSchema>;
export type MatiasBlock = z.infer<typeof matiasBlockSchema>;
export type TextBlock = z.infer<typeof textBlockSchema>;
export type ImagesBlock = z.infer<typeof imagesBlockSchema>;
export type StatsBlock = z.infer<typeof statsBlockSchema>;
export type AchievementsBlock = z.infer<typeof achievementsBlockSchema>;
/**
 * The badges block: always there (it cannot be removed), placed among the blocks by the owner.
 * `at`: its place in the column (0: first, before every block); `look`: a look of its own
 * (null: like the other panels).
 */
export const badgeBlockSchema = z.object({
  at: z.number().int().min(0).max(BLOCKS_MAX).default(0),
  title: line(60).default(''),
  look: z
    .object({
      colors: profileColorsSchema.default(() => profileColorsSchema.parse({})),
      panels: profilePanelsSchema.default(() => profilePanelsSchema.parse({})),
    })
    .nullable()
    .default(null),
  /** Taken off (only where the block is optional, see BADGES_OPTIONAL_FOR); null = the profile's default. */
  hidden: z.boolean().nullable().default(null),
  /** The plate's height, px, stretched by its bottom edge while editing; null = the usual 180. */
  height: z.number().int().min(100).max(800).nullable().default(null),
});
/** The one profile whose badges block is optional, and hidden until its owner adds it. */
export const BADGES_OPTIONAL_FOR = 'cereteel';
export type BadgeBlock = z.infer<typeof badgeBlockSchema>;
export const BLOCK_TYPES = ['about', 'rooms', 'matias', 'text', 'images', 'stats', 'achievements'] as const;

export const profileSchema = z.object({
  displayName: line(PROFILE_LIMITS.displayName).default(''),
  status: line(PROFILE_LIMITS.status).default(''),
  about: paragraphs(PROFILE_LIMITS.about).default(''),
  avatar: profileAvatarSchema.default(() => profileAvatarSchema.parse({})),
  frame: profileFrameSchema.default(() => profileFrameSchema.parse({})),
  background: profileBackgroundSchema.default(() => profileBackgroundSchema.parse({})),
  colors: profileColorsSchema.default(() => profileColorsSchema.parse({})),
  fonts: profileFontsSchema.default(() => profileFontsSchema.parse({})),
  // A new profile's panels: «Набросок» with a 2 px line (signs and window looks start without one).
  panels: profilePanelsSchema.default(() => profilePanelsSchema.parse({ borderWidth: 2 })),
  /** Stickers from guests: whether others may stick new ones (the owner always may). */
  stickers: z.object({ open: z.boolean().default(true) }).default(() => ({ open: true })),
  /** The badge plate in the head: where the owner hung the badges and which they took off. */
  badgeBoard: badgeBoardSchema.default(() => ({ pins: [], stowed: [], tab: [] })),
  /** The badges block (the plate lives in it): where it stands and how it looks. */
  badgeBlock: badgeBlockSchema.default(() => badgeBlockSchema.parse({})),
  /** The blocks under the head, in order. «О себе» is one of them. */
  blocks: z
    .array(profileBlockSchema)
    .max(BLOCKS_MAX)
    .default(() => [{ id: 'about', type: 'about' as const }])
    // Ids stay unique; at most one «О себе».
    .transform((blocks) => blocks.filter((b, i) => blocks.findIndex((o) => o.id === b.id) === i && (b.type !== 'about' || blocks.findIndex((o) => o.type === 'about') === i))),
});

/** Every subspace a profile's showcases point at. */
export function profileRoomIds(p: ProfileData): string[] {
  return [...new Set(p.blocks.flatMap((b) => (b.type === 'rooms' ? b.rooms.map((r) => r.id) : [])))];
}

/** Every Матия a profile's stages show. */
export function profileMatiaIds(p: ProfileData): string[] {
  return [...new Set(p.blocks.flatMap((b) => (b.type === 'matias' ? b.matias.map((m) => m.id) : [])))];
}

/** A subspace as a showcase shows it. */
export interface ShowcaseRoom {
  id: string;
  handle: string;
  name: string;
  owner: string;
  cover: string | null;
  visits: number;
  drawings: number;
  online: number;
}

export type ProfileData = z.infer<typeof profileSchema>;

export const emptyProfile = (): ProfileData => profileSchema.parse({});

/** A picture this small (its longer side) is most likely pixel art: shown without smoothing at first. */
export const PIXEL_ART_MAX_SIDE = 256;

/** Every uploaded file a profile uses (kept by the server's asset clean-up). */
export function profileAssetIds(p: ProfileData): string[] {
  const blockPictures = p.blocks.flatMap((b) => (b.type === 'images' ? b.images.map((i) => i.asset) : []));
  return [p.avatar.asset, p.frame.asset, p.background.asset, p.panels.image.asset, p.badgeBlock.look?.panels.image.asset, ...Object.values(p.fonts).map(fontRefAsset), ...blockPictures].filter((a, i, all): a is string => !!a && all.indexOf(a) === i);
}

/** A stored document (maybe older or damaged) as a complete profile. */
export function readProfile(raw: unknown): ProfileData {
  const parsed = profileSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : emptyProfile();
}

/** An achievement a player earned in a subspace, as their profile shows it. */
export interface EarnedAchievement {
  roomId: string;
  handle: string;
  roomName: string;
  id: string;
  name: string;
  description: string;
  image: string | null;
  pixelated: boolean;
  earnedAt: string;
  /** How its card looked in its room when it was earned (none: the plain row). */
  look?: WindowLook;
}

/** What anyone signed in sees at anti-void.ru/@nick. */
export interface ProfileView {
  username: string;
  createdAt: string;
  role: 'user' | 'moderator' | 'admin';
  /** The Матия they play as now: the avatar until a picture of their own is set. */
  matia: CharacterData | null;
  profile: ProfileData;
  /** The showcased subspaces this viewer may see (a hidden or gone one is simply missing). */
  rooms: Record<string, ShowcaseRoom>;
  /** The Матии on the profile's stages (a deleted one is simply missing). */
  matias: Record<string, CharacterData>;
  /** Which Матия the player plays as now. */
  activeMatiaId: string | null;
  /** The stickers on the profile now, oldest first. */
  stickers: Sticker[];
  /** What the server counts about the player. */
  stats: ProfileStats;
  /** The achievements earned in subspaces, newest first (others don't get the ones hidden). */
  achievements: EarnedAchievement[];
  /** Their badges, newest first: all of them for the owner, the ones on the plate for others. */
  badges: BadgeView[];
}

/**
 * A player as a guestbook entry shows them: their profile's avatar with its frame, as it is now.
 * Readable without an account, like the guestbooks.
 */
export interface UserLook {
  avatar: ProfileData['avatar'];
  frame: ProfileData['frame'];
  /** The Матия they play as now: the avatar until a picture of their own is set. */
  matia: CharacterData | null;
}

/** How many players one request for looks asks about. */
export const LOOKS_MAX = 100;

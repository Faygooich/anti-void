import { z } from 'zod';
import type { CharacterData } from '../types/character';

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
const fontRef = z.string().regex(/^(default|p:[a-z0-9-]{1,40}|f:[0-9a-f]{64})$/);
export type FontRef = string;

/** Each text of a profile has its own font. */
export const PROFILE_FONT_FIELDS = ['name', 'caption', 'status', 'heading', 'about', 'buttons'] as const;
export type ProfileFontField = (typeof PROFILE_FONT_FIELDS)[number];
export const profileFontsSchema = z.object({
  name: fontRef.default('default'),
  /** @nick and «На Анти-пустоте с …». */
  caption: fontRef.default('default'),
  status: fontRef.default('default'),
  /** Titles of the blocks («О себе»…). */
  heading: fontRef.default('default'),
  about: fontRef.default('default'),
  /** «Ссылка на профиль», «Редактировать». */
  buttons: fontRef.default('default'),
});

/** How the panels (the head, «О себе», later blocks) look. */
export const PANEL_STYLES = ['modern', 'pixel', 'retro', 'notebook', 'outline', 'none'] as const;
export type PanelStyle = (typeof PANEL_STYLES)[number];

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
  style: z.enum(PANEL_STYLES).default('modern'),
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

export const profileSchema = z.object({
  displayName: line(PROFILE_LIMITS.displayName).default(''),
  status: line(PROFILE_LIMITS.status).default(''),
  about: paragraphs(PROFILE_LIMITS.about).default(''),
  avatar: profileAvatarSchema.default(() => profileAvatarSchema.parse({})),
  frame: profileFrameSchema.default(() => profileFrameSchema.parse({})),
  background: profileBackgroundSchema.default(() => profileBackgroundSchema.parse({})),
  colors: profileColorsSchema.default(() => profileColorsSchema.parse({})),
  fonts: profileFontsSchema.default(() => profileFontsSchema.parse({})),
  panels: profilePanelsSchema.default(() => profilePanelsSchema.parse({})),
});

export type ProfileData = z.infer<typeof profileSchema>;

export const emptyProfile = (): ProfileData => profileSchema.parse({});

/** A picture this small (its longer side) is most likely pixel art: shown without smoothing at first. */
export const PIXEL_ART_MAX_SIDE = 256;

/** Every uploaded file a profile uses (kept by the server's asset clean-up). */
export function profileAssetIds(p: ProfileData): string[] {
  return [p.avatar.asset, p.frame.asset, p.background.asset, p.panels.image.asset, ...Object.values(p.fonts).map(fontRefAsset)].filter((a, i, all): a is string => !!a && all.indexOf(a) === i);
}

/** A stored document (maybe older or damaged) as a complete profile. */
export function readProfile(raw: unknown): ProfileData {
  const parsed = profileSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : emptyProfile();
}

/** What anyone signed in sees at anti-void.ru/@nick. */
export interface ProfileView {
  username: string;
  createdAt: string;
  role: 'user' | 'moderator' | 'admin';
  /** The Матия they play as now: the avatar until a picture of their own is set. */
  matia: CharacterData | null;
  profile: ProfileData;
}

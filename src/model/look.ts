import { z } from 'zod';
import { fontRefAsset, fontRefSchema, profileBackgroundSchema, profileColorsSchema, profilePanelsSchema, type ProfileData } from './profile';

/**
 * A look made like a profile's: a background, colours, a panel style and a font. Things in a room
 * wear it (a sign; later the menu windows, achievements and boards), set up with the same controls
 * as a profile. Every field has a default, so a part left out reads as the plain look.
 */
export const lookSchema = z.object({
  background: profileBackgroundSchema.default(() => profileBackgroundSchema.parse({})),
  colors: profileColorsSchema.default(() => profileColorsSchema.parse({})),
  panels: profilePanelsSchema.default(() => profilePanelsSchema.parse({})),
  /** 'default': the thing's own face (the heading face on a sign). */
  font: fontRefSchema.default('default'),
  /** A leaderboard's rows ('default': the interface's text face); its title takes `font`. */
  rowsFont: fontRefSchema.default('default'),
});
export type Look = z.infer<typeof lookSchema>;

/** A leaderboard's plate look as its window's: the same background, colours and panels, its fonts for title and rows. */
export function boardWindowLook(look: Look): WindowLook {
  return { background: look.background, colors: look.colors, panels: look.panels, fonts: { title: look.font, text: look.rowsFont, buttons: look.rowsFont }, answerColor: null };
}

/** The texts of a window that each have a font: its title, its text, its buttons (and the answer field). */
export const WINDOW_FONT_FIELDS = ['title', 'text', 'buttons'] as const;
export type WindowFontField = (typeof WINDOW_FONT_FIELDS)[number];
const windowFontsSchema = z.object({
  title: fontRefSchema.default('default'),
  text: fontRefSchema.default('default'),
  buttons: fontRefSchema.default('default'),
});

/**
 * A rule's window (a menu, a question) dressed like a profile: the background under the whole
 * window, the buttons and the answer field as its panels, a font for each text.
 */
export const windowLookSchema = z.object({
  background: profileBackgroundSchema.default(() => profileBackgroundSchema.parse({})),
  colors: profileColorsSchema.default(() => profileColorsSchema.parse({})),
  panels: profilePanelsSchema.default(() => profilePanelsSchema.parse({})),
  fonts: windowFontsSchema.default(() => windowFontsSchema.parse({})),
  /** What the player types into the answer field (null: the look's text colour). */
  answerColor: z.string().regex(/^#[0-9a-f]{6}$/i).transform((c) => c.toLowerCase()).nullable().default(null),
});
export type WindowLook = z.infer<typeof windowLookSchema>;

/** A window look before any setting: the profile's own defaults. */
export function plainWindowLook(): WindowLook {
  return windowLookSchema.parse({});
}

export function windowLookAssetIds(look: WindowLook): string[] {
  return [look.background.asset, look.panels.image.asset, ...Object.values(look.fonts).map(fontRefAsset)].filter((a): a is string => !!a);
}

/** The parts of a look the profile shares, so the same controls set both. */
export type LookParts = Pick<ProfileData, 'background' | 'colors' | 'panels'>;

/** A new sign's look before any setting: dark letters on a white plate drawn by hand. */
export function plainSignLook(): Look {
  const look = lookSchema.parse({});
  look.colors = { ...look.colors, panel: '#ffffff', panelOpacity: 1 };
  look.panels = { ...look.panels, radius: 16, blur: false };
  return look;
}

/** A sign from before looks had panel styles: the plain rounded plate it always wore, not the new drawn one. */
function legacySignLook(): Look {
  const look = plainSignLook();
  look.panels = { ...look.panels, style: 'modern' };
  return look;
}

/** The files a look uses: its pictures and a font of its own. */
export function lookAssetIds(look: Look): string[] {
  return [look.background.asset, look.panels.image.asset, fontRefAsset(look.font), fontRefAsset(look.rowsFont)].filter((a): a is string => !!a);
}

export const signAlign = z.enum(['left', 'center', 'right']);

/** A sign from before looks (a letter colour and a plate colour) read into one; anything else as it is. */
export function migrateSign(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || 'look' in raw) return raw;
  const old = raw as { text?: unknown; color?: unknown; background?: unknown; align?: unknown };
  const look = legacySignLook();
  if (typeof old.color === 'string') look.colors.text = old.color.toLowerCase();
  if (typeof old.background === 'string') look.colors.panel = old.background.toLowerCase();
  else if (old.background === null) look.panels.style = 'none';
  return { text: old.text, align: old.align, look };
}

/** A sign as stored (texts up to `maxText`). */
export const signSchema = (maxText: number) =>
  z.preprocess(
    migrateSign,
    z.object({
      text: z.string().max(maxText),
      align: signAlign.default('center'),
      /** 0.3…1: how big the letters are next to the largest that fits. */
      size: z.number().finite().transform((v) => Math.min(1, Math.max(0.3, v))).default(1),
      look: lookSchema.default(() => legacySignLook()),
    }),
  );

/** A new sign with this text. */
export function newSign(text: string, align: 'left' | 'center' | 'right' = 'center'): { text: string; align: 'left' | 'center' | 'right'; size: number; look: Look } {
  return { text, align, size: 1, look: plainSignLook() };
}

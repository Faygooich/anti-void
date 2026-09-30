import { z } from 'zod';

/**
 * Stickers on a profile: a guest draws one and sticks it anywhere on the profile. It sits on a
 * block (or the head) and rides with it: its place is a share of that block's width and height,
 * so it stays on the same spot of the same block on any screen and after the blocks move.
 */
export const STICKERS_HANGING_MAX = 20;
export const STICKER_CAPTION_MAX = 80;
/** The drawing's canvas, px as shown (the PNG is twice that: see DRAWING_SCALE). */
export const STICKER_SIDE = 200;
/** A sticker's width on the profile at scale 1, CSS px. */
export const STICKER_BASE_WIDTH = 132;
/** One sticker per guest per profile this often (the owner: any time). */
export const STICKER_COOLDOWN_MS = 10 * 60_000;
/** The head of the profile, as an anchor. */
export const HEAD_ANCHOR = 'head';

export const stickerPlaceSchema = z.object({
  /** A block's id, or 'head'. */
  anchor: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  /** The sticker's middle, as shares of the anchor's width and height (a little over the edge is fine). */
  x: z.number().min(-0.2).max(1.2),
  y: z.number().min(-0.2).max(1.2),
  /** Degrees. */
  rot: z.number().min(-45).max(45),
  scale: z.number().min(0.5).max(1.6),
});
export type StickerPlace = z.infer<typeof stickerPlaceSchema>;

export const STICKER_STYLES = ['cut', 'paper'] as const;
export type StickerStyle = (typeof STICKER_STYLES)[number];

/** What a guest sends. */
export const stickerDraftSchema = z.object({
  drawing: z.string().regex(/^[a-f0-9]{64}$/),
  caption: z.string().max(STICKER_CAPTION_MAX).transform((s) => s.replace(/\s+/g, ' ').trim()),
  style: z.enum(STICKER_STYLES),
  place: stickerPlaceSchema,
});
export type StickerDraft = z.infer<typeof stickerDraftSchema>;

/** The owner's changes to their stickers, saved with the profile. */
export const stickerChangesSchema = z.object({
  changed: z
    .array(z.object({ id: z.string().max(40), place: stickerPlaceSchema, pinned: z.boolean(), hanging: z.boolean() }))
    .max(200),
  removed: z.array(z.string().max(40)).max(200),
});
export type StickerChanges = z.infer<typeof stickerChangesSchema>;

export interface Sticker {
  id: string;
  authorId: string;
  username: string;
  matiaName: string;
  drawing: string;
  caption: string;
  style: StickerStyle;
  place: StickerPlace;
  /** Kept on the profile when newer ones come. */
  pinned: boolean;
  createdAt: string;
}

import { z } from 'zod';
import { STICKER_STYLES, type StickerStyle } from './stickers';
import { MASK_HEX, WALL_SCALE_MAX, WALL_SCALE_MIN, type PhoneSpot } from './supportWall';

/**
 * «Поддержать игру»: a player pays any of the amounts below, may stick a sticker on the support wall,
 * and gets the author's «Благодарность» badge by hand within two days.
 */
export const SUPPORT_MIN = 50;
export const SUPPORT_MAX = 2000;
export const SUPPORT_STEP = 50;

/** The site's texts, each with its own address: anti-void.ru/oferta, /refund, /privacy, /rules, /consent. */
export const SUPPORT_DOCS = ['oferta', 'refund', 'privacy', 'rules', 'consent'] as const;
export type SupportDoc = (typeof SUPPORT_DOCS)[number];

/** Which of them the address names (/oferta or /oferta/), or null. */
export function supportDocAt(pathname: string = (typeof location === 'undefined' ? undefined : location.pathname) ?? '/'): SupportDoc | null {
  const name = pathname.replace(/^\/|\/$/g, '');
  return (SUPPORT_DOCS as readonly string[]).includes(name) ? (name as SupportDoc) : null;
}

/** A sticker's spot on the wall: its middle (x from the wall's middle line, y from its top, px), turn and size. */
export const wallSpotSchema = z.object({
  x: z.number().min(-4000).max(4000),
  y: z.number().min(0).max(200_000),
  rot: z.number().min(-45).max(45),
  scale: z.number().min(WALL_SCALE_MIN).max(WALL_SCALE_MAX),
});

/** Its spot on a phone's wall (units of a wall 360 wide): above the receipt, or below it counted from its bottom. */
export const phoneSpotSchema = wallSpotSchema.extend({
  x: z.number().min(-400).max(400),
  zone: z.enum(['top', 'bottom']),
});

/** What the receipt sends when «Оплатить» is pressed. */
export const supportOrderSchema = z.object({
  amount: z
    .number()
    .int()
    .min(SUPPORT_MIN)
    .max(SUPPORT_MAX)
    .refine((v) => v % SUPPORT_STEP === 0),
  anon: z.boolean(),
  hideAmount: z.boolean(),
  /** Null: no sticker, the badge only. */
  sticker: z
    .object({
      drawing: z.string().regex(/^[a-f0-9]{64}$/),
      style: z.enum(STICKER_STYLES),
      spot: wallSpotSchema,
      phone: phoneSpotSchema,
      /** What is drawn (supportWall MASK_N); null for a paper slip, whose whole square counts. */
      mask: z
        .string()
        .regex(new RegExp(`^[0-9a-f]{${MASK_HEX}}$`))
        .nullish(),
    })
    .nullable(),
  /** A sticker the author gave by hand (the money came, the sticker did not): no paying, the grant's amount. */
  grant: z.string().max(40).optional(),
});
export type SupportOrderDraft = z.infer<typeof supportOrderSchema>;

/** A sticker on the wall as everyone sees it: who and how much only when the payer let it show. */
export interface SupportWallSticker {
  id: string;
  drawing: string;
  style: StickerStyle;
  x: number;
  y: number;
  rot: number;
  scale: number;
  /** Its spot on a phone; none on stickers stuck before phones had their own (then found by itself). */
  phone?: PhoneSpot | null;
  /** What is drawn (supportWall MASK_N); none = the whole square. */
  mask?: string | null;
  amount: number | null;
  nick: string | null;
}

/** A paid order for the author's list: who is still waiting for the badge. */
export interface SupportOrderView {
  id: string;
  username: string;
  amount: number;
  anon: boolean;
  hideAmount: boolean;
  drawing: string | null;
  stickerRemoved: boolean;
  paidAt: string;
  badgeGivenAt: string | null;
}

/**
 * A sticker the author gave by hand: the player paid, but the sticker did not get on the wall (a slip
 * on the receipt, a payment that never reached the server). On /support it is put on without paying.
 */
export interface SupportGrant {
  id: string;
  username: string;
  /** What the money was: shown under the sticker as if paid on the receipt. */
  amount: number;
  /** The order it makes waits for «Благодарность» too (the money never reached the list). */
  badge: boolean;
  createdAt: string;
}

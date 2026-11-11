import { z } from 'zod';

/** Who an admin's notification is for. */
export type NoticeAudience = 'all' | 'played' | 'user' | 'tutorial';
export const NOTICE_AUDIENCES: readonly NoticeAudience[] = ['all', 'played', 'user', 'tutorial'];

export const NOTICE_LIMITS = {
  text: 600,
  /** The longest a notification may stay, hours (a month). */
  maxHours: 24 * 31,
} as const;

/** One notification as a player receives it. */
export interface Notice {
  id: string;
  text: string;
  /** When it was posted, ms. */
  createdAt: number;
  /** When it goes away for everyone, ms. */
  expiresAt: number;
  /** Gone for this player once read (and the list closed). */
  dismissOnRead: boolean;
}

/** As the admin's tab lists it: the same, with whom it is for. */
export interface NoticeAdminView extends Notice {
  audience: NoticeAudience;
  minHours: number | null;
  target: string | null;
  author: string;
}

export const noticePostSchema = z.object({
  text: z.string().min(1).max(NOTICE_LIMITS.text * 2),
  audience: z.enum(['all', 'played', 'user', 'tutorial']),
  /** `played`: from this many hours played. */
  minHours: z.number().min(0).max(100_000).optional(),
  /** `user`: the player's @name. */
  target: z.string().max(64).optional(),
  hours: z.number().min(0.05).max(NOTICE_LIMITS.maxHours),
  dismissOnRead: z.boolean(),
});
export type NoticePost = z.infer<typeof noticePostSchema>;

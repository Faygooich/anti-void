import { z } from 'zod';

/**
 * Messages players send to the staff: a note to «Поддержка» or a complaint about someone's content.
 * Both land in the admin's inbox, which administrators and moderators read.
 */
export const REPORT_TEXT_MAX = 500;
/** How many notes (and, apart, how many complaints) one account may send in REPORT_WINDOW_MS. */
export const REPORTS_PER_WINDOW = 3;
export const REPORT_WINDOW_MS = 24 * 60 * 60_000;

/** The inbox has two shelves: what players wrote to the support and complaints about content. */
export type ReportGroup = 'support' | 'complaints';
export const REPORT_GROUPS: readonly ReportGroup[] = ['support', 'complaints'];
export const COMPLAINT_KINDS = ['guestbook', 'chat', 'matia', 'subspace'] as const;
export type ComplaintKind = (typeof COMPLAINT_KINDS)[number];
export type ReportKind = 'support' | ComplaintKind;
export const reportGroup = (kind: ReportKind): ReportGroup => (kind === 'support' ? 'support' : 'complaints');

/** What the player says they are complaining about: just enough for the server to find it itself. */
export const reportRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('support') }),
  /** An entry of a guestbook: the main page's ('home') or a subspace's (its id). */
  z.object({ kind: z.literal('guestbook'), book: z.string().min(1).max(64), entry: z.string().min(1).max(64) }),
  /** A chat line is not stored anywhere, so the complainer's copy of it is all there is. */
  z.object({ kind: z.literal('chat'), authorId: z.string().min(1).max(64), text: z.string().min(1).max(400), room: z.string().max(64).nullable() }),
  z.object({ kind: z.literal('matia'), username: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('subspace'), id: z.string().min(1).max(64) }),
]);
export type ReportRef = z.infer<typeof reportRefSchema>;

export const reportDraftSchema = z.object({ text: z.string().max(REPORT_TEXT_MAX), ref: reportRefSchema });
export type ReportDraft = z.infer<typeof reportDraftSchema>;

/** What the server keeps about the content at the time of the complaint (it may be gone later). */
export type ReportTarget =
  | { kind: 'support' }
  | { kind: 'guestbook'; book: string; entry: string; authorId: string; username: string; text: string; drawing: string | null; roomHandle: string | null }
  /** `confirmed`: a running room heard this very line from this player within the last half hour (missing on older complaints). */
  | { kind: 'chat'; authorId: string; username: string; text: string; roomHandle: string | null; confirmed?: boolean }
  | { kind: 'matia'; userId: string; username: string; matiaId: string | null; matiaName: string }
  | { kind: 'subspace'; id: string; handle: string; name: string; ownerId: string; owner: string };

/** A row of the admin's inbox. */
export interface ReportItem {
  id: string;
  from: { id: string; username: string };
  text: string;
  target: ReportTarget;
  createdAt: number;
  /** Who dealt with it and when, null while it waits. */
  done: { by: string; at: number } | null;
}

/** How many wait on each shelf (the tabs show it). */
export interface ReportCounts {
  support: number;
  complaints: number;
}

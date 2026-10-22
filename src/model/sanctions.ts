/**
 * What the staff can put on a player short of a ban. Each lasts for a time and comes with a
 * reason the player sees. A mute shuts the chat; the others shut one thing.
 */
export const SANCTION_KINDS = ['mute', 'guestbook', 'drawings', 'nick', 'public'] as const;
export type SanctionKind = (typeof SANCTION_KINDS)[number];

export const isSanctionKind = (s: string): s is SanctionKind => (SANCTION_KINDS as readonly string[]).includes(s);

/** The terms offered to the staff, in minutes. */
export const SANCTION_MINUTES = [10, 60, 24 * 60, 7 * 24 * 60] as const;

/** What can be reset on a player's look. */
export const RESET_KINDS = ['avatar', 'frame', 'profile', 'matia'] as const;
export type ResetKind = (typeof RESET_KINDS)[number];

export const isResetKind = (s: string): s is ResetKind => (RESET_KINDS as readonly string[]).includes(s);

/** A running sanction as the player's side learns it. */
export interface ActiveSanction {
  kind: SanctionKind;
  reason: string;
  /** ms since epoch. */
  until: number;
}

/** A message from the staff waiting for the player to read it («Понял»). */
export interface StaffNotice {
  id: string;
  /** `warning`, `reset`, `rename`, `sanction` (something was shut for a time). */
  kind: 'warning' | 'reset' | 'rename' | 'sanction';
  reason: string;
  /** What exactly: the reset part, the new name, the shut thing with its end. */
  detail: string;
  at: number;
}

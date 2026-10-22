/**
 * The hint for the staff: what the next step is for a player who already has that many marks
 * (warnings, mutes, shut things and bans of the last 30 days, taken back ones not counted).
 * Only a hint: the staff picks the punishment themselves.
 */
export const LADDER_DAYS = 30;

/** Warnings come first, then mutes, then bans. */
export const LADDER_WARNINGS = 4;

export type LadderStep = { kind: 'warn' } | { kind: 'mute'; minutes: 10 | 60 | 1440 | 10080 } | { kind: 'ban'; minutes: number | null };

const AFTER_WARNINGS: LadderStep[] = [
  { kind: 'mute', minutes: 10 },
  { kind: 'mute', minutes: 60 },
  { kind: 'mute', minutes: 1440 },
  { kind: 'mute', minutes: 10080 },
  { kind: 'ban', minutes: 7 * 1440 },
  { kind: 'ban', minutes: null },
];

/** The step after `marks` earlier ones. */
export function nextStep(marks: number): LadderStep {
  if (marks < LADDER_WARNINGS) return { kind: 'warn' };
  return AFTER_WARNINGS[Math.min(marks - LADDER_WARNINGS, AFTER_WARNINGS.length - 1)]!;
}

/** One earlier mark as the staff sees it. */
export interface PunishmentMark {
  /** `warn`, `mute`, `restrict` or `ban`. */
  kind: 'warn' | 'mute' | 'restrict' | 'ban';
  at: number;
  /** The reason (or what was shut). */
  detail: string;
}

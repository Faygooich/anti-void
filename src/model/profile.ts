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

export const profileSchema = z.object({
  displayName: line(PROFILE_LIMITS.displayName).default(''),
  status: line(PROFILE_LIMITS.status).default(''),
  about: paragraphs(PROFILE_LIMITS.about).default(''),
});

export type ProfileData = z.infer<typeof profileSchema>;

export const emptyProfile = (): ProfileData => profileSchema.parse({});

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

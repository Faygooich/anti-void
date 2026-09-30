import type { Activity } from '../../../types/character';
import type { EmoteDef } from '../CharacterAnimator';
import { CALM } from './calm';
import type { ActivitySet } from './types';

export type { ActivitySet } from './types';

/**
 * Every temperament's activity loops, by profile id. A temperament without a set of its own (a new
 * or a studio one) plays the calm one.
 */
export const ACTIVITY_SETS: Readonly<Record<string, ActivitySet>> = {
  calm: CALM,
};

/** The loop a temperament plays while its player is busy with `kind`. */
export function activityClip(profileId: string, kind: Activity): EmoteDef {
  return (ACTIVITY_SETS[profileId] ?? CALM)[kind];
}

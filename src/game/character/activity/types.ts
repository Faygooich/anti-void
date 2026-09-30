import type { Activity } from '../../../types/character';
import type { EmoteDef } from '../CharacterAnimator';

/**
 * A temperament's four activity loops. Each is an EmoteDef that loops (`seconds` is one lap, for
 * the lab), eases in over `ease` and is faded out by the animator when the activity ends.
 */
export type ActivitySet = Record<Activity, EmoteDef>;

import type { CodeMotionStyleId, MotionStyleId } from '../../types/character';
import type { MotionStyle } from './CharacterAnimator';
import type { StyleClip } from './keyed/clip';
import { keyedStyle } from './keyed/evaluate';
import { KEYED_STYLES } from './keyed/registry';
import { MOTION_STYLES } from './motionStyles';

/**
 * The gaits the game plays: the code motion styles of motionStyles.ts plus the keyframed ones of
 * content/anim/styles. A keyframed style layers its keys over its `base` code style — with the
 * base's own id it reworks that style, with another id it is a new one.
 */
export type StyleTable = Record<MotionStyleId, MotionStyle>;

const isCode = (id: string | null): id is CodeMotionStyleId => !!id && id in MOTION_STYLES;

export function buildStyleTable(clips: readonly StyleClip[]): StyleTable {
  const table: Record<string, MotionStyle> = { ...MOTION_STYLES };
  for (const clip of clips) table[clip.id] = keyedStyle(clip, isCode(clip.base) ? MOTION_STYLES[clip.base] : null);
  return table as StyleTable;
}

export const GAME_STYLES = buildStyleTable(KEYED_STYLES);

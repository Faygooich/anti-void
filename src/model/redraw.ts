import { REDRAW } from '../config/character';
import type { CharacterData } from '../types/character';

/** The pen a Матия is drawn in with, her own settings over the defaults. */
export function redrawStyle(character: CharacterData): { color: string; width: number } {
  return { color: character.redraw?.color ?? REDRAW.defaultColor, width: character.redraw?.width ?? REDRAW.width.default };
}

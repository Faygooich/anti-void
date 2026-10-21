import type * as EngineModule from './engine';

/** The bundled game code (run.mjs builds it from the working copy or from a git revision). */
export type Engine = typeof EngineModule & {
  /** Exports of `--script <file.ts>`, bundled together with the engine (see ScriptModule). */
  script: ScriptModule | null;
};
import type { Pose } from './engine';
export type { Pose, CharacterFxEvent } from './engine';

/**
 * A layer over the finished pose (the home screen's gaze and pokes work this way). Declared here,
 * not taken from CharacterAnimator, so the lab also runs on revisions that don't have pose layers.
 */
export type PoseOverlay = (pose: Pose, dt: number, ctx: { F: number; rig: import('../../../src/game/character/rig').Rig }) => void;

/**
 * A `--script` module: anything the command line can't say. All exports are optional.
 *
 *   export const steps = 'stand 0.5, emote wave, walk 1';     // replaces the command's steps
 *   export const overlay: PoseOverlay = (pose, dt, ctx) => {…}  // a pose layer, like the home screen's
 *   export function onFrame(f: { t: number; step: string }, api: { playEmote(id: string): void; stopEmote(): void }) {…}
 */
export interface ScriptModule {
  steps?: string;
  overlay?: PoseOverlay;
  onFrame?: (f: { t: number; step: string }, api: { playEmote(id: string): void; stopEmote(): void }) => void;
  /** Changes to the default character (proportions, art facing…). */
  character?: (c: import('../../../src/types/character').CharacterData) => void;
}

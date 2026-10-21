/*
 * Everything the lab takes from the game, in one place. run.mjs bundles this file on its own —
 * from the working copy, and with `--vs <ref>` a second time from that git revision — so the lab
 * can play the same scenario on two versions of the animation code side by side.
 */
export { CharacterAnimator, emoteEnvelope } from '../../../src/game/character/CharacterAnimator';
export type { Pose, CharacterFxEvent, MotionInput } from '../../../src/game/character/CharacterAnimator';
export { GAME_EMOTES } from '../../../src/game/character/emoteTable';
export { GAME_STYLES } from '../../../src/game/character/styleTable';
export { KEYED_EMOTES, KEYED_STYLES } from '../../../src/game/character/keyed/registry';
export { ACTIVITY_SETS } from '../../../src/game/character/activity';
export { computeLayout } from '../../../src/game/character/layout';
export { computeRig, arcPoint, limbLength, LIMB_TIP } from '../../../src/game/character/rig';
// As a namespace, so a `--vs` revision from before the arms' draw-order rule still bundles.
export * as RigModule from '../../../src/game/character/rig';
export { face, temple, headTop, backOfHead, hip, chest, smallOfBack } from '../../../src/game/character/poseKit';
export { BUILTIN_PROFILES } from '../../../src/model/profiles';
export { createDefaultCharacter } from '../../../src/model/character';
export { BONE_ORDER } from '../../../src/model/skeleton';
export { MOVEMENT } from '../../../src/config/player';
export { Spring } from '../../../src/ui/motion/spring';
export { softSpring } from '../../../src/ui/motion/tokens';

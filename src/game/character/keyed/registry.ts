import type { EmoteClip, StyleClip } from './clip';

/** The keyframed emotes and gaits saved by the animation studio (content/anim/{emotes,styles}). */
const emoteFiles = import.meta.glob<EmoteClip>('../../../content/anim/emotes/*.json', { eager: true, import: 'default' });
const styleFiles = import.meta.glob<StyleClip>('../../../content/anim/styles/*.json', { eager: true, import: 'default' });

export const KEYED_EMOTES: readonly EmoteClip[] = Object.values(emoteFiles);
export const KEYED_STYLES: readonly StyleClip[] = Object.values(styleFiles);

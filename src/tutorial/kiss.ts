import type { StickerPlace } from '../model/stickers';

/**
 * Церетэл's kiss: at the end of the profile scene he sticks a sticker on the player's own profile,
 * a real one, from his real account. The server makes it (POST /api/tutorial/kiss) and only with
 * this picture, once while one of his hangs there.
 */

/** His account on the site (the Tab list's row in the tutorial opens it too). */
export const GUIDE_USERNAME = 'cereteel';

/** The picture (src/content/tutorial/kiss.png): its asset id, the sha256 of the file. */
export const KISS_DRAWING = '730c976331bd703cd8d3d6c045d6cc7a6100a16a3818c0dae0723d4888585695';

export const KISS_CAPTION = { ru: 'Сладких снов d:*', en: 'Sweet dreams d:*' } as const;

/** On the corner of the avatar (the one spot of the head no button or name reaches), a little tilted. */
export const KISS_PLACE: StickerPlace = { anchor: 'head', x: 0.16, y: 0.8, rot: 14, scale: 0.7 };

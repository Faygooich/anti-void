/** Content address of a binary asset: lowercase SHA-256 hex of its bytes. */
export type AssetId = string;

export type AssetKind = 'image' | 'audio' | 'font';

/** Metadata of a user file. The bytes live in IndexedDB / inside `.subspace`, never on a server. */
export interface SpriteAsset {
  id: AssetId;
  kind: AssetKind;
  mime: string;
  size: number;
  /** Pixel size for images, 0 for audio. */
  width: number;
  height: number;
  /** Original file name, only for display. */
  name: string;
}

/**
 * A horizontal sprite sheet: `frameCount` frames of `frameWidth × frameHeight` px side by side.
 * `assetId === null` means "no image yet" and the renderer draws the soft placeholder shape.
 */
export interface SpriteSheet {
  assetId: AssetId | null;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  fps: number;
  /** Nearest-neighbour filtering for pixel art. Off by default: artwork is painted, not pixelated. */
  pixelArt: boolean;
  /** Frames stacked top to bottom instead of side by side (absent in older files = side by side). */
  vertical?: boolean;
}

/** Audio types by file extension — for files the browser hands over without one (or as video/*). */
const AUDIO_BY_EXT: Record<string, string> = {
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  webm: 'audio/webm',
};

const FONT_BY_EXT: Record<string, string> = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };

const IMAGE_BY_EXT: Record<string, string> = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };

function ext(name: string): string {
  return /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
}

const starts = (b: Uint8Array, sig: readonly number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** Recognises common audio containers by their first bytes; null when it isn't one of them. */
export function sniffAudioMime(b: Uint8Array): string | null {
  if (starts(b, ascii('ID3'))) return 'audio/mpeg';
  if (b[0] === 0xff && b[1] !== undefined && (b[1] & 0xe0) === 0xe0) {
    // MPEG frame sync; 0xFFF1/0xFFF9 is ADTS AAC.
    return (b[1] & 0x06) === 0 ? 'audio/aac' : 'audio/mpeg';
  }
  if (starts(b, ascii('OggS'))) return 'audio/ogg';
  if (starts(b, ascii('RIFF')) && starts(b, ascii('WAVE'), 8)) return 'audio/wav';
  if (starts(b, ascii('fLaC'))) return 'audio/flac';
  if (starts(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'audio/webm';
  if (starts(b, ascii('ftyp'), 4)) return 'audio/mp4';
  return null;
}

/** Recognises font files by their first bytes; null when it isn't one. */
export function sniffFontMime(b: Uint8Array): string | null {
  if (starts(b, [0x00, 0x01, 0x00, 0x00]) || starts(b, ascii('true'))) return 'font/ttf';
  if (starts(b, ascii('OTTO'))) return 'font/otf';
  if (starts(b, ascii('wOFF'))) return 'font/woff';
  if (starts(b, ascii('wOF2'))) return 'font/woff2';
  return null;
}

/**
 * The MIME type to store an uploaded file under. Browsers give `.webm` as video/webm and often
 * nothing at all for `.opus`, `.flac` or `.m4a`; other players then couldn't tell it's audio.
 */
export function uploadMime(kind: 'image' | 'audio' | 'font', type: string, name: string, bytes: Uint8Array): string {
  if (kind === 'font') return sniffFontMime(bytes) ?? FONT_BY_EXT[ext(name)] ?? 'font/ttf';
  if (kind === 'audio') return type.startsWith('audio/') ? type : (sniffAudioMime(bytes) ?? AUDIO_BY_EXT[ext(name)] ?? 'audio/mpeg');
  return type.startsWith('image/') ? type : (IMAGE_BY_EXT[ext(name)] ?? (type || 'application/octet-stream'));
}

/** Types a browser only ever shows or plays, never runs: safe to hand out from the game's own address. */
const INERT_ASSET_MIME = /^(?:image\/(?:png|jpeg|webp|gif|avif|bmp|apng|x-icon|vnd\.microsoft\.icon)|audio\/[a-z0-9][a-z0-9.+-]*|font\/(?:ttf|otf|woff2?))$/;
/** A vector picture can carry a script: kept as a picture, but never opened as a page (see `assetIsInert`). */
const SVG_MIME = 'image/svg+xml';

/** Whether a stored file of this type may open in place (a picture, a sound, a font and nothing else). */
export const assetIsInert = (mime: string): boolean => INERT_ASSET_MIME.test(mime);

/**
 * The type an uploaded file is kept under. Whoever uploads names the type, so it is never trusted:
 * a picture, a sound or a font keeps its own, anything else (a page, a script) is kept as plain bytes.
 */
export function storedAssetMime(mime: string): string {
  const m = mime.split(';')[0]!.trim().toLowerCase();
  return assetIsInert(m) || m === SVG_MIME ? m : 'application/octet-stream';
}

import { z } from 'zod';

/** Bump when the container layout or JSON shapes change; add a migration in `migrations.ts`. */
export const FORMAT_VERSION = 1;
export const FORMAT_ID = 'anti-void.subspace';
export const FILE_EXTENSION = '.subspace';

export type BundleType = 'character' | 'subspace';

export interface ManifestAsset {
  id: string;
  path: string;
  mime: string;
  size: number;
}

export interface Manifest {
  format: typeof FORMAT_ID;
  formatVersion: number;
  /** Content revision: the subspace state version, or 1 for a lone Матия. */
  version: number;
  type: BundleType;
  createdAt: string;
  modifiedAt: string;
  applicationVersion: string;
  assets: ManifestAsset[];
}

export const PATHS = {
  manifest: 'manifest.json',
  character: 'character.json',
  subspace: 'subspace.json',
  objects: 'objects.json',
  animations: 'animations.json',
  characterAssets: 'assets/characters/',
  objectAssets: 'assets/objects/',
} as const;

/** Only the fields every format version shares; the rest is checked after migration. */
export const manifestHeadSchema = z.object({
  format: z.literal(FORMAT_ID),
  formatVersion: z.number().int().min(1),
});

export const manifestSchema: z.ZodType<Manifest> = z.object({
  format: z.literal(FORMAT_ID),
  formatVersion: z.number().int().min(1),
  version: z.number().int().min(0),
  type: z.enum(['character', 'subspace']),
  createdAt: z.string().max(40),
  modifiedAt: z.string().max(40),
  applicationVersion: z.string().max(40),
  assets: z
    .array(
      z.object({
        id: z.string().regex(/^[0-9a-f]{64}$/),
        path: z.string().regex(/^assets\/(characters|objects)\/[0-9a-f]{64}\.[a-z0-9]{1,5}$/),
        mime: z.string().max(80),
        size: z.number().int().min(0),
      }),
    )
    .max(2000),
});

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
};

export function extensionFor(mime: string): string {
  return EXT[mime] ?? 'bin';
}

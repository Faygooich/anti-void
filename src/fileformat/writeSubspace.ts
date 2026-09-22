import JSZip from 'jszip';
import { APP_VERSION } from '../config/app';
import { characterAssetIds } from '../model/character';
import { resolveProfile } from '../model/profiles';
import { subspaceAssetIds } from '../model/subspace';
import type { AssetRepository } from '../network/assetTransfer';
import type { CharacterData } from '../types/character';
import type { SubspaceData } from '../types/subspace';
import { nowIso } from '../utils/timing';
import { extensionFor, FORMAT_ID, FORMAT_VERSION, PATHS, type BundleType, type Manifest, type ManifestAsset } from './format';

export interface WriteInput {
  type: BundleType;
  character: CharacterData | null;
  subspace: SubspaceData | null;
  version: number;
  assets: AssetRepository;
}

/**
 * Packs a Матия (and optionally a whole subspace) into a `.subspace` ZIP container. Every image
 * and sound is physically inside the file — nothing refers to a server.
 */
export async function writeSubspace(input: WriteInput): Promise<Blob> {
  const zip = new JSZip();
  const manifestAssets: ManifestAsset[] = [];
  const added = new Set<string>();

  const addAssets = async (ids: string[], folder: string) => {
    for (const id of ids) {
      if (added.has(id)) continue;
      const asset = await input.assets.get(id);
      if (!asset) continue; // reported as missing on import; the file stays usable
      added.add(id);
      const path = `${folder}${id}.${extensionFor(asset.mime)}`;
      zip.file(path, asset.bytes, { binary: true, compression: 'STORE' });
      manifestAssets.push({ id, path, mime: asset.mime, size: asset.bytes.length });
    }
  };

  if (input.character) {
    zip.file(PATHS.character, JSON.stringify(input.character, null, 2));
    zip.file(PATHS.animations, JSON.stringify({ activeProfile: resolveProfile(input.character) }, null, 2));
    await addAssets(characterAssetIds(input.character), PATHS.characterAssets);
  }
  if (input.type === 'subspace' && input.subspace) {
    const { objects, ...room } = input.subspace;
    zip.file(PATHS.subspace, JSON.stringify(room, null, 2));
    zip.file(PATHS.objects, JSON.stringify(objects, null, 2));
    await addAssets(subspaceAssetIds(input.subspace), PATHS.objectAssets);
  }

  const now = nowIso();
  const manifest: Manifest = {
    format: FORMAT_ID,
    formatVersion: FORMAT_VERSION,
    version: input.version,
    type: input.type,
    createdAt: input.subspace?.createdAt ?? input.character?.createdAt ?? now,
    modifiedAt: now,
    applicationVersion: APP_VERSION,
    assets: manifestAssets,
  };
  zip.file(PATHS.manifest, JSON.stringify(manifest, null, 2));
  // Bytes first, then a Blob: works the same in browsers and in Node (tests).
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return new Blob([bytes.slice()], { type: 'application/zip' });
}

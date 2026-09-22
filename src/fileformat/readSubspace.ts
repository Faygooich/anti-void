import JSZip from 'jszip';
import { z } from 'zod';
import { MAX_ASSET_BYTES } from '../config/character';
import { animationProfileSchema, characterSchema, describeIssue, objectSchema, subspaceSchema } from '../model/schemas';
import { BUILTIN_PROFILES } from '../model/profiles';
import type { AssetRepository } from '../network/assetTransfer';
import type { CharacterData } from '../types/character';
import type { SubspaceData } from '../types/subspace';
import { sha256Hex } from '../utils/hash';
import { FORMAT_VERSION, manifestHeadSchema, manifestSchema, PATHS, type BundleType, type Manifest } from './format';
import { migrate, type RawBundle } from './migrations';

export type SubspaceFileErrorCode = 'corrupt' | 'newer' | 'invalid';

/** A calm, explainable failure — the UI maps `code` to a friendly message. */
export class SubspaceFileError extends Error {
  constructor(
    readonly code: SubspaceFileErrorCode,
    readonly detail: string,
  ) {
    super(`${code}: ${detail}`);
  }
}

export interface ReadResult {
  type: BundleType;
  manifest: Manifest;
  character: CharacterData | null;
  subspace: SubspaceData | null;
  /** Assets referenced but absent or damaged; their references were cleared to placeholders. */
  missingAssets: number;
}

const MAX_FILE_BYTES = 256 * 1024 * 1024;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const JSON_FILES = [PATHS.character, PATHS.subspace, PATHS.objects, PATHS.animations] as const;

async function readJson(zip: JSZip, path: string): Promise<unknown> {
  const entry = zip.file(path);
  if (!entry) return undefined;
  const text = await entry.async('string');
  if (text.length > MAX_JSON_BYTES) throw new SubspaceFileError('invalid', `${path} is too large`);
  try {
    return JSON.parse(text);
  } catch {
    throw new SubspaceFileError('corrupt', `${path} is not valid JSON`);
  }
}

function check<T>(schema: z.ZodType<T>, value: unknown, path: string): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new SubspaceFileError('invalid', `${path} → ${describeIssue(r.error)}`);
  return r.data;
}

/**
 * Opens a `.subspace` file: structure → format version → migrations → schema validation →
 * assets (checksummed, imported into `assets`). Throws SubspaceFileError, never crashes the UI.
 */
export async function readSubspace(file: Blob, assets: AssetRepository): Promise<ReadResult> {
  if (file.size > MAX_FILE_BYTES) throw new SubspaceFileError('invalid', 'file is too large');
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new SubspaceFileError('corrupt', 'not a ZIP container');
  }

  const rawManifest = await readJson(zip, PATHS.manifest);
  if (rawManifest === undefined) throw new SubspaceFileError('corrupt', 'manifest.json is missing');
  const head = manifestHeadSchema.safeParse(rawManifest);
  if (!head.success) throw new SubspaceFileError('corrupt', 'not an Anti-void file');
  if (head.data.formatVersion > FORMAT_VERSION) throw new SubspaceFileError('newer', String(head.data.formatVersion));

  const files: Record<string, unknown> = {};
  for (const path of JSON_FILES) files[path] = await readJson(zip, path);
  let bundle: RawBundle = { manifest: rawManifest as Record<string, unknown>, files };
  try {
    bundle = migrate(bundle, head.data.formatVersion);
  } catch (err) {
    throw new SubspaceFileError('invalid', (err as Error).message);
  }

  const manifest = check(manifestSchema, bundle.manifest, PATHS.manifest);
  let character: CharacterData | null = null;
  if (bundle.files[PATHS.character] !== undefined) {
    character = check(characterSchema, bundle.files[PATHS.character], PATHS.character);
    const anim = bundle.files[PATHS.animations];
    if (anim !== undefined) {
      const { activeProfile } = check(z.object({ activeProfile: animationProfileSchema }), anim, PATHS.animations);
      // A temperament this build doesn't know travels with the file as a custom profile.
      if (!BUILTIN_PROFILES.some((p) => p.id === activeProfile.id)) character = { ...character, customProfile: activeProfile, profileId: activeProfile.id };
    }
  }

  let subspace: SubspaceData | null = null;
  if (manifest.type === 'subspace') {
    const room = bundle.files[PATHS.subspace];
    const objects = bundle.files[PATHS.objects];
    if (room === undefined || objects === undefined) throw new SubspaceFileError('corrupt', 'subspace.json or objects.json is missing');
    check(z.array(z.unknown()), objects, PATHS.objects).forEach((o, i) => check(objectSchema, o, `${PATHS.objects}[${i}]`));
    subspace = check(subspaceSchema, { ...(room as object), objects }, PATHS.subspace);
  }
  if (!character && !subspace) throw new SubspaceFileError('invalid', 'the file holds neither a Matia nor a subspace');

  // Import assets, verifying each checksum; broken or absent ones become placeholders.
  const imported = new Set<string>();
  for (const entry of manifest.assets) {
    const zipped = zip.file(entry.path);
    if (!zipped || entry.size > MAX_ASSET_BYTES) continue;
    const bytes = await zipped.async('uint8array');
    if (bytes.length !== entry.size || (await sha256Hex(bytes)) !== entry.id) continue;
    await assets.put(entry.id, entry.mime, bytes);
    imported.add(entry.id);
  }
  const counter = { missing: new Set<string>() };
  const resolve = (id: string | null): string | null => {
    if (id === null || imported.has(id)) return id;
    counter.missing.add(id);
    return null;
  };
  const hasLocally = async (id: string) => imported.has(id) || (await assets.has(id));
  // Assets already on this device (same hash) are fine even if the file lacks them.
  for (const entry of collectIds(character, subspace)) if (await hasLocally(entry)) imported.add(entry);

  if (character) character = clearMissing(character, resolve);
  if (subspace) subspace = clearMissing(subspace, resolve);
  return { type: manifest.type, manifest, character, subspace, missingAssets: counter.missing.size };
}

function collectIds(...values: unknown[]): string[] {
  const text = JSON.stringify(values);
  return [...new Set(text.match(/[0-9a-f]{64}/g) ?? [])];
}

/** Deep-maps every `assetId` field through `resolve`. */
function clearMissing<T>(value: T, resolve: (id: string | null) => string | null): T {
  return JSON.parse(JSON.stringify(value), (key, v: unknown) => (key === 'assetId' && (typeof v === 'string' || v === null) ? resolve(v) : v)) as T;
}

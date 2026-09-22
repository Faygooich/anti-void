import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../model/character';
import { createEmptySubspace, createSpatialObject, createWallObject } from '../model/subspace';
import type { AssetRepository } from '../network/assetTransfer';
import { sha256Hex } from '../utils/hash';
import { FORMAT_VERSION, PATHS } from './format';
import { readSubspace, SubspaceFileError } from './readSubspace';
import { writeSubspace } from './writeSubspace';

class MemoryAssets implements AssetRepository {
  map = new Map<string, { mime: string; bytes: Uint8Array }>();
  async has(id: string) {
    return this.map.has(id);
  }
  async get(id: string) {
    return this.map.get(id) ?? null;
  }
  async put(id: string, mime: string, bytes: Uint8Array) {
    this.map.set(id, { mime, bytes });
  }
}

async function addAsset(repo: MemoryAssets, seed: number): Promise<string> {
  const bytes = new Uint8Array(3000).map((_, i) => (i * seed) % 256);
  const id = await sha256Hex(bytes);
  await repo.put(id, 'image/png', bytes);
  return id;
}

async function sample() {
  const assets = new MemoryAssets();
  const character = createDefaultCharacter('Облачко');
  character.parts.head.sprite.assetId = await addAsset(assets, 3);
  character.profileId = 'funny';
  const subspace = createEmptySubspace('Комната');
  const poster = createWallObject('Постер', 'north', 1, 2);
  poster.sprite.assetId = await addAsset(assets, 7);
  const lamp = createSpatialObject('Лампа', 2, -1);
  lamp.rules.push({ id: 'r1', enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'always' }], actions: [{ type: 'showText', text: 'Привет', seconds: 3 }], cooldown: 0 });
  subspace.objects.push(poster, lamp);
  subspace.variables.score = 3;
  return { assets, character, subspace };
}

describe('.subspace container', () => {
  it('round-trips a whole subspace with its images inside the file', async () => {
    const { assets, character, subspace } = await sample();
    const blob = await writeSubspace({ type: 'subspace', character, subspace, version: 5, assets });

    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    for (const p of [PATHS.manifest, PATHS.character, PATHS.subspace, PATHS.objects, PATHS.animations]) expect(zip.file(p)).not.toBeNull();
    expect(Object.keys(zip.files).filter((f) => f.startsWith('assets/characters/') && !f.endsWith('/'))).toHaveLength(1);
    expect(Object.keys(zip.files).filter((f) => f.startsWith('assets/objects/') && !f.endsWith('/'))).toHaveLength(1);

    const target = new MemoryAssets();
    const result = await readSubspace(blob, target);
    expect(result.type).toBe('subspace');
    expect(result.manifest.formatVersion).toBe(FORMAT_VERSION);
    expect(result.manifest.version).toBe(5);
    expect(result.missingAssets).toBe(0);
    expect(result.character).toEqual(character);
    expect(result.subspace).toEqual(subspace);
    expect(target.map.size).toBe(2);
  });

  it('exports a lone Матия as type "character"', async () => {
    const { assets, character } = await sample();
    const blob = await writeSubspace({ type: 'character', character, subspace: null, version: 1, assets });
    const result = await readSubspace(blob, new MemoryAssets());
    expect(result.type).toBe('character');
    expect(result.subspace).toBeNull();
    expect(result.character?.name).toBe('Облачко');
  });

  it('rejects a damaged file with a clear error instead of crashing', async () => {
    await expect(readSubspace(new Blob(['not a zip at all']), new MemoryAssets())).rejects.toMatchObject({ code: 'corrupt' });
  });

  it('refuses files from a newer format version', async () => {
    const zip = new JSZip();
    zip.file(PATHS.manifest, JSON.stringify({ format: 'anti-void.subspace', formatVersion: FORMAT_VERSION + 1 }));
    const blob = new Blob([(await zip.generateAsync({ type: 'uint8array' })).slice()]);
    const err = await readSubspace(blob, new MemoryAssets()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SubspaceFileError);
    expect((err as SubspaceFileError).code).toBe('newer');
  });

  it('turns missing or tampered images into placeholders and reports them', async () => {
    const { assets, character, subspace } = await sample();
    const blob = await writeSubspace({ type: 'subspace', character, subspace, version: 1, assets });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const posterPath = Object.keys(zip.files).find((f) => f.startsWith('assets/objects/') && !f.endsWith('/'))!;
    zip.file(posterPath, new Uint8Array([1, 2, 3])); // checksum no longer matches
    const tampered = new Blob([(await zip.generateAsync({ type: 'uint8array' })).slice()]);
    const result = await readSubspace(tampered, new MemoryAssets());
    expect(result.missingAssets).toBe(1);
    expect(result.subspace?.objects.find((o) => o.kind === 'wall')?.sprite.assetId).toBeNull();
  });

  it('rejects invalid object definitions', async () => {
    const { assets, character, subspace } = await sample();
    const blob = await writeSubspace({ type: 'subspace', character, subspace, version: 1, assets });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    zip.file(PATHS.objects, JSON.stringify([{ id: 'x', kind: 'teleporter' }]));
    const bad = new Blob([(await zip.generateAsync({ type: 'uint8array' })).slice()]);
    await expect(readSubspace(bad, new MemoryAssets())).rejects.toMatchObject({ code: 'invalid' });
  });
});

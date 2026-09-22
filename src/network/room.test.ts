import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../model/character';
import { createEmptySubspace, createSpatialObject } from '../model/subspace';
import { sha256Hex } from '../utils/hash';
import type { AssetRepository } from './assetTransfer';
import { RoomAuthority } from './authority/RoomAuthority';
import { createLoopbackPair } from './link';
import { RoomClient } from './RoomClient';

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

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const subspace = createEmptySubspace('test');
  const ownerAssets = new MemoryAssets();
  const authority = new RoomAuthority({ code: 'AV-TEST22', subspace, assets: ownerAssets });
  const [a1, c1] = createLoopbackPair();
  authority.addPeer(a1, { canEdit: true });
  const owner = new RoomClient(c1, ownerAssets, { playerId: 'p_owner', character: createDefaultCharacter('Хозяин'), code: null, ownerToken: null }, subspace);
  owner.join();

  const guestAssets = new MemoryAssets();
  const guestChar = createDefaultCharacter('Гость');
  const bytes = new Uint8Array(40_000).map((_, i) => i % 251);
  const assetId = await sha256Hex(bytes);
  await guestAssets.put(assetId, 'image/png', bytes);
  guestChar.parts.head.sprite.assetId = assetId;
  const [a2, c2] = createLoopbackPair();
  authority.addPeer(a2, { canEdit: false });
  const guest = new RoomClient(c2, guestAssets, { playerId: 'p_guest', character: guestChar, code: null, ownerToken: null }, createEmptySubspace('x'));
  guest.join();
  await tick();
  return { authority, owner, guest, ownerAssets, guestAssets, assetId };
}

describe('room authority over loopback links', () => {
  it('syncs objects, relays characters and moves assets in chunks with checksums', async () => {
    const { owner, guest, ownerAssets, assetId } = await setup();
    expect(guest.canEdit).toBe(false);
    expect(owner.canEdit).toBe(true);

    // The guest's head image travelled to the authority's repository (owner shares it here).
    await tick(80);
    expect(await ownerAssets.has(assetId)).toBe(true);

    const obj = createSpatialObject('Дверь', 1, 1);
    obj.rules.push({
      id: 'r1',
      enabled: true,
      trigger: { type: 'interact' },
      conditions: [{ type: 'always' }],
      actions: [
        { type: 'playAnimation', mode: 'toggle' },
        { type: 'setCollision', mode: 'toggle' },
        { type: 'showText', text: 'Открыто', seconds: 2 },
      ],
      cooldown: 0,
    });
    owner.createObject(obj);
    await tick();
    expect(guest.state.subspace.objects).toHaveLength(1);
    expect(guest.state.version).toBe(owner.state.version);

    const fx: string[] = [];
    owner.events.on('fx', (f) => fx.push(f.kind));
    guest.interact(obj.id, 'interact');
    await tick();
    const synced = guest.state.getObject(obj.id);
    expect(synced?.animation.playing).toBe(true);
    expect(synced?.kind === 'spatial' && synced.collision.enabled).toBe(false);
    expect(fx).toContain('text');
  });

  it('rejects world edits from guests', async () => {
    const { guest, owner } = await setup();
    const errors: string[] = [];
    guest.events.on('error', (e) => errors.push(e));
    guest.createObject(createSpatialObject('чужой', 0, 0));
    await tick();
    expect(errors).toEqual(['forbidden']);
    expect(owner.state.subspace.objects).toHaveLength(0);
  });

  it('asks for a resync on a version gap', async () => {
    const { guest, owner } = await setup();
    owner.createObject(createSpatialObject('a', 0, 0));
    await tick();
    // Simulate a lost delta: rewind the guest's version.
    guest.state.version -= 1;
    owner.createObject(createSpatialObject('b', 1, 0));
    await tick();
    expect(guest.state.subspace.objects).toHaveLength(2);
    expect(guest.state.version).toBe(owner.state.version);
  });
});

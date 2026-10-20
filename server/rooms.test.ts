import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../src/model/character';
import { createEmptySubspace } from '../src/model/subspace';
import { createLoopbackPair } from '../src/network/link';
import { RoomClient } from '../src/network/RoomClient';
import type { AssetRepository } from '../src/network/assetTransfer';
import { AppDatabase } from './db';
import { FsAssetRepository } from './fsAssets';
import { RoomRegistry } from './rooms';

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

const noAssets: AssetRepository = { has: async () => false, get: async () => null, put: async () => {} };

describe('one subspace per account', () => {
  it('entering another subspace (a Blinkie, another tab) shows the account out of the one it was in', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'anti-void-rooms-'));
    const db = new AppDatabase(':memory:');
    const rooms = new RoomRegistry(db, new FsAssetRepository(dir), 60_000, 60_000);
    try {
      const owner = (await db.createUser('owner', 'secret-pass'))!;
      const player = (await db.createUser('player', 'secret-pass'))!;
      const a = db.createSubspace(owner.id, 'room_a', createEmptySubspace('A'))!;
      const b = db.createSubspace(owner.id, 'room_b', createEmptySubspace('B'))!;
      const member = { id: player.id, username: player.username };
      const enter = (handle: string) => {
        const [server, link] = createLoopbackPair();
        expect(rooms.join(handle, server, member)).toBe(true);
        const client = new RoomClient(link, noAssets, { playerId: 'x', token: null, room: handle, password: null, character: createDefaultCharacter('P') }, createEmptySubspace('x'));
        const kicked: string[] = [];
        client.events.on('kicked', (k) => kicked.push(k));
        client.join();
        return { client, kicked };
      };

      const first = enter('room_a');
      await tick();
      expect(rooms.playerIdsIn(a.id)).toEqual([player.id]);

      // The old link is still open (the Blinkie closes it only after the next room is ready).
      const second = enter('room_b');
      await tick(80);
      expect(rooms.playerIdsIn(a.id)).toEqual([]);
      expect(rooms.playerIdsIn(b.id)).toEqual([player.id]);
      expect(rooms.online(a.id)).toBe(0);
      expect(rooms.whereIsEveryone().get(player.id)?.map((p) => p.handle)).toEqual(['room_b']);
      expect(rooms.playersOnline).toBe(1);
      expect(first.kicked).toEqual(['elsewhere']);
      expect(second.kicked).toEqual([]);
      second.client.close();
    } finally {
      for (const s of rooms.liveSubspaces()) rooms.remove(s.id);
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultCharacter } from '../src/model/character';
import { createEmptySubspace } from '../src/model/subspace';
import { createLoopbackPair } from '../src/network/link';
import { RoomClient } from '../src/network/RoomClient';
import type { AssetRepository } from '../src/network/assetTransfer';
import { badgeDataSchema } from '../src/model/badges';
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

describe('«alone» badges', () => {
  it('come after the hours alone on end; a guest restarts the count, a short drop does not', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'anti-void-alone-'));
    const db = new AppDatabase(':memory:');
    const rooms = new RoomRegistry(db, new FsAssetRepository(dir), 60_000, 60_000);
    try {
      const owner = (await db.createUser('owner', 'secret-pass'))!;
      const guest = (await db.createUser('guest', 'secret-pass'))!;
      db.createSubspace(owner.id, 'room_a', createEmptySubspace('A'));
      db.saveBadgeDef('alone-2', badgeDataSchema.parse({ rule: { kind: 'alone', hours: 2 } }));
      const has = () => db.badgeViews(owner.id).some((b) => b.id === 'alone-2');
      const enter = (u: { id: string; username: string }) => {
        const [server, link] = createLoopbackPair();
        expect(rooms.join('room_a', server, { id: u.id, username: u.username })).toBe(true);
        const client = new RoomClient(link, noAssets, { playerId: 'x', token: null, room: 'room_a', password: null, character: createDefaultCharacter('P') }, createEmptySubspace('x'));
        client.join();
        return client;
      };
      const H = 3_600_000;
      const t0 = Date.now();
      vi.useFakeTimers({ toFake: ['Date'] });
      const at = (h: number) => {
        vi.setSystemTime(t0 + h * H);
        rooms.checkAlone();
      };
      vi.setSystemTime(t0);
      const me = enter(owner);
      await tick();
      at(0);
      at(1.5);
      expect(has()).toBe(false);

      // A guest drops in at 1.5 h: the count starts again when they leave.
      const other = enter(guest);
      await tick();
      at(1.55);
      other.close();
      await tick();
      at(1.6);
      at(3.5);
      expect(has()).toBe(false);

      // A lost link for a minute goes on counting.
      me.close();
      await tick();
      at(3.51);
      vi.setSystemTime(t0 + 3.52 * H);
      const back = enter(owner);
      await tick();
      at(3.53);
      at(3.56);
      expect(has()).toBe(true);
      back.close();
    } finally {
      vi.useRealTimers();
      for (const s of rooms.liveSubspaces()) rooms.remove(s.id);
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

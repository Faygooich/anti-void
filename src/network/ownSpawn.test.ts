import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../config/net';
import { createDefaultCharacter } from '../model/character';
import { createEmptySubspace, createSpatialObject } from '../model/subspace';
import type { InteractionAction, VarValue } from '../types/interaction';
import type { RoomMember } from '../types/room';
import { defaultAccess } from './authority/access';
import { RoomAuthority } from './authority/RoomAuthority';
import type { AssetRepository } from './assetTransfer';
import { createLoopbackPair } from './link';
import type { ClientMessage, ServerMessage } from './protocol';

const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const OWNER: RoomMember = { id: 'u_owner', username: 'owner' };
const GUEST: RoomMember = { id: 'u_guest', username: 'guest' };

const assets: AssetRepository = { has: async () => false, get: async () => null, put: async () => {} };

/** Remembered rows, as the database keeps them (one map for every room of the test). */
const stored = new Map<string, Record<string, VarValue>>();
const playerVars = {
  load: async (id: string) => ({ ...(stored.get(id) ?? {}) }),
  save: (id: string, name: string, value: VarValue | null) => {
    const mine = { ...(stored.get(id) ?? {}) };
    if (value === null) delete mine[name];
    else mine[name] = value;
    stored.set(id, mine);
  },
  reset: () => {},
};

function peer(authority: RoomAuthority, member: RoomMember) {
  const [a, c] = createLoopbackPair();
  authority.addPeer(a, member);
  const received: ServerMessage[] = [];
  c.onMessage = (d) => {
    if (typeof d === 'string') received.push(JSON.parse(d) as ServerMessage);
  };
  const send = (msg: ClientMessage) => c.send(JSON.stringify(msg));
  send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: 'raw', token: null, room: 'test_room', password: null, character: createDefaultCharacter(member.username) });
  const mySpawn = () => received.filter((m): m is Extract<ServerMessage, { type: 'MY_SPAWN' }> => m.type === 'MY_SPAWN').at(-1)?.spawn;
  return { link: c, send, mySpawn };
}

function roomWith(actions: InteractionAction[]) {
  const subspace = createEmptySubspace('test');
  const flag = createSpatialObject('Флажок', 0, 0);
  flag.rules = [{ id: 'r', enabled: true, trigger: { type: 'click' }, conditions: [], actions, cooldown: 0 }];
  subspace.objects.push(flag);
  const authority = new RoomAuthority({
    room: { id: 's_test', handle: 'test_room', name: 'Test' },
    subspace,
    assets,
    access: defaultAccess(OWNER.id),
    hooks: { guestbook: { list: async () => [], get: async () => null, add: async () => {}, remove: async () => {}, lastPostAt: async () => null }, verifyPassword: async () => false, hashPassword: async (p) => p, resolveMembers: async () => [], claimHandle: async () => true, playerVars },
  });
  return { authority, flag };
}

describe('«Изменить точку спавна» in a room', () => {
  it('for whoever set it off: told to them, kept with the account, back on the next visit; «вернуть обычную» drops it', async () => {
    stored.clear();
    const { authority, flag } = roomWith([{ type: 'setSpawn', mode: 'player', x: 2, z: -3, y: 1 }]);
    const guest = peer(authority, GUEST);
    await tick();
    expect(guest.mySpawn()).toBeNull();
    guest.send({ type: 'INTERACTION', objectId: flag.id, trigger: 'click' });
    await tick();
    expect(guest.mySpawn()).toEqual({ x: 2, y: -3, h: 1 });
    // The room's own spawn stays as it was.
    expect(authority.state.subspace.spawn).toEqual(createEmptySubspace('test').spawn);
    // Never among the variables anyone sees.
    expect(JSON.stringify(authority.state.subspace.varDefs ?? [])).not.toContain('spawn');

    guest.link.close();
    await tick();
    const again = peer(authority, GUEST);
    await tick();
    expect(again.mySpawn()).toEqual({ x: 2, y: -3, h: 1 });
    authority.close();

    // Another room's rule: «вернуть обычную».
    const reset = roomWith([{ type: 'setSpawn', mode: 'reset', x: 0, z: 0 }]);
    const back = peer(reset.authority, GUEST);
    await tick();
    expect(back.mySpawn()).toEqual({ x: 2, y: -3, h: 1 });
    back.send({ type: 'INTERACTION', objectId: reset.flag.id, trigger: 'click' });
    await tick();
    expect(back.mySpawn()).toBeNull();
    expect(stored.get(GUEST.id)).toEqual({});
    reset.authority.close();
  });

  it('for everyone: the room\'s spawn itself moves, as an editor would move it', async () => {
    stored.clear();
    const { authority, flag } = roomWith([{ type: 'setSpawn', mode: 'room', x: -1.5, z: 2 }]);
    const guest = peer(authority, GUEST);
    await tick();
    guest.send({ type: 'INTERACTION', objectId: flag.id, trigger: 'click' });
    await tick();
    expect(authority.state.subspace.spawn).toEqual({ x: -1.5, y: 2 });
    expect(guest.mySpawn()).toBeNull();
    authority.close();
  });
});

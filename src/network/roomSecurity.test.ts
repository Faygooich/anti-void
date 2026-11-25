import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../config/net';
import { createDefaultCharacter } from '../model/character';
import { createEmptySubspace } from '../model/subspace';
import type { RoomMember } from '../types/room';
import { defaultAccess, type AccessRecord } from './authority/access';
import { RoomAuthority, type AuthorityHooks } from './authority/RoomAuthority';
import type { AssetRepository } from './assetTransfer';
import { createLoopbackPair } from './link';
import type { ClientMessage, ServerMessage } from './protocol';

export class MemoryAssets implements AssetRepository {
  map = new Map<string, { mime: string; bytes: Uint8Array }>();
  reads = 0;
  async has(id: string) {
    return this.map.has(id);
  }
  async get(id: string) {
    this.reads += 1;
    return this.map.get(id) ?? null;
  }
  async put(id: string, mime: string, bytes: Uint8Array) {
    this.map.set(id, { mime, bytes });
  }
}

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const OWNER: RoomMember = { id: 'u_owner', username: 'owner' };
const GUEST: RoomMember = { id: 'u_guest', username: 'guest' };

function room(access: AccessRecord, opts: { now?: () => number; verify?: () => void; assets?: MemoryAssets } = {}) {
  const hooks: AuthorityHooks = {
    verifyPassword: async (p, h) => {
      opts.verify?.();
      return h === `hash:${p}`;
    },
    hashPassword: async (p) => `hash:${p}`,
    resolveMembers: async () => [],
    claimHandle: async () => true,
  };
  const assets = opts.assets ?? new MemoryAssets();
  const authority = new RoomAuthority({ room: { id: 's_test', handle: 'test_room', name: 'Test' }, subspace: createEmptySubspace('test'), assets, access, hooks, now: opts.now });
  return { authority, assets };
}

function peer(authority: RoomAuthority, member: RoomMember) {
  const [a, c] = createLoopbackPair();
  authority.addPeer(a, member);
  const received: ServerMessage[] = [];
  let chunks = 0;
  c.onMessage = (d) => {
    if (typeof d === 'string') received.push(JSON.parse(d) as ServerMessage);
    else chunks += 1;
  };
  const send = (msg: ClientMessage) => c.send(JSON.stringify(msg));
  const hello = (password: string | null = null) =>
    send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: 'raw', token: null, room: 'test_room', password, character: createDefaultCharacter(member.username) });
  const errors = () => received.flatMap((m) => (m.type === 'ERROR' ? [m.code] : []));
  return { link: c, received, send, hello, errors, chunks: () => chunks };
}

describe('Security #7: guessing a room password', () => {
  it('after a few wrong passwords the account waits, and no more passwords are checked for it', async () => {
    let now = 1_000_000;
    let verified = 0;
    const { authority } = room({ ...defaultAccess(OWNER.id), passwordHash: 'hash:door' }, { now: () => now, verify: () => (verified += 1) });
    const guest = peer(authority, GUEST);
    for (let i = 0; i < 5; i++) {
      guest.hello(`guess-${i}`);
      await tick(10);
    }
    expect(guest.errors()).toEqual(['wrongPassword', 'wrongPassword', 'wrongPassword', 'wrongPassword', 'wrongPassword']);
    // The sixth, even from a new connection, is not looked at.
    const again = peer(authority, GUEST);
    again.hello('guess-6');
    await tick(10);
    expect(again.errors()).toEqual(['tooFast']);
    expect(verified).toBe(5);
    // Someone else is not held up by it.
    const other = peer(authority, { id: 'u_other', username: 'other' });
    other.hello('door');
    await tick(10);
    expect(other.received.some((m) => m.type === 'ROOM_STATE')).toBe(true);
    // A while later the first one may try again.
    now += 6 * 60_000;
    const later = peer(authority, GUEST);
    later.hello('door');
    await tick(10);
    expect(later.received.some((m) => m.type === 'ROOM_STATE')).toBe(true);
    authority.close();
  });
});

describe('Security #8: asking for many files at once', () => {
  it('a peer is served one file at a time, so its requests never hold many files in memory', async () => {
    let active = 0;
    let most = 0;
    const slow = new (class extends MemoryAssets {
      override async get(id: string) {
        active += 1;
        most = Math.max(most, active);
        await tick(5);
        active -= 1;
        return super.get(id);
      }
    })();
    const ids: string[] = [];
    for (let i = 0; i < 40; i++) {
      const id = i.toString(16).padStart(64, '0');
      ids.push(id);
      await slow.put(id, 'image/png', new Uint8Array(1000));
    }
    const { authority } = room(defaultAccess(OWNER.id), { assets: slow });
    const guest = peer(authority, GUEST);
    guest.hello();
    await tick(20);
    guest.send({ type: 'ASSET_REQUEST', ids });
    await tick(600);
    expect(most).toBe(1);
    // Everything asked for still arrives.
    expect(guest.chunks()).toBe(40);
    authority.close();
  });
});

describe('Security #14: a complaint about a chat line can be checked', () => {
  it('the room remembers for half an hour who said what, and nothing longer', async () => {
    let now = 5_000_000;
    const { authority } = room(defaultAccess(OWNER.id), { now: () => now });
    const guest = peer(authority, GUEST);
    guest.hello();
    await tick(20);
    guest.send({ type: 'CHAT', text: '  привет   всем ' });
    await tick(20);
    expect(authority.saidLately(GUEST.id, 'привет всем')).toBe(true);
    expect(authority.saidLately(GUEST.id, 'я такого не говорил')).toBe(false);
    expect(authority.saidLately(OWNER.id, 'привет всем')).toBe(false);
    now += 31 * 60_000;
    expect(authority.saidLately(GUEST.id, 'привет всем')).toBe(false);
    authority.close();
  });
});

describe('18+ subspaces', () => {
  const ADULT: RoomMember = { id: 'u_adult', username: 'adult', adult: true };
  const settings = (p: ReturnType<typeof peer>) => p.received.flatMap((m) => (m.type === 'SETTINGS_RESULT' ? [m] : []));

  it('lets in only those who said they are 18; the owner marks and unmarks it, and a younger guest inside is shown out', async () => {
    const { authority } = room(defaultAccess(OWNER.id));
    const owner = peer(authority, OWNER);
    owner.hello();
    const young = peer(authority, GUEST);
    young.hello();
    await tick(20);
    expect(young.received.some((m) => m.type === 'ROOM_STATE')).toBe(true);

    owner.send({ type: 'SETTINGS', patch: { adult: true } });
    await tick(30);
    expect(settings(owner).at(-1)?.ok).toBe(true);
    expect(young.received.some((m) => m.type === 'KICKED' && m.reason === 'access')).toBe(true);

    const again = peer(authority, GUEST);
    again.hello();
    const grown = peer(authority, ADULT);
    grown.hello();
    await tick(20);
    expect(again.errors()).toEqual(['adultOnly']);
    expect(grown.received.some((m) => m.type === 'ROOM_STATE')).toBe(true);

    owner.send({ type: 'SETTINGS', patch: { adult: false } });
    await tick(30);
    const back = peer(authority, GUEST);
    back.hello();
    await tick(20);
    expect(back.received.some((m) => m.type === 'ROOM_STATE')).toBe(true);
    authority.close();
  });

  it("the staff's 18+ mark is not the owner's to take off", async () => {
    const { authority } = room(defaultAccess(OWNER.id));
    const owner = peer(authority, OWNER);
    owner.hello();
    const staff = peer(authority, { id: 'u_staff', username: 'staff', staff: true, rank: 'moderator' });
    staff.hello();
    await tick(20);
    staff.send({ type: 'SETTINGS', patch: { adult: true } });
    await tick(30);
    expect(authority.accessRecord.adult && authority.accessRecord.adultByStaff).toBe(true);
    owner.send({ type: 'SETTINGS', patch: { adult: false } });
    await tick(30);
    expect(settings(owner).at(-1)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(authority.accessRecord.adult).toBe(true);
    staff.send({ type: 'SETTINGS', patch: { adult: false } });
    await tick(30);
    expect(authority.accessRecord.adult).toBe(false);
    authority.close();
  });
});

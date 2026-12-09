import { createMusic } from '../../model/subspace';
import type { PhotoCamera } from '../../model/groupPhoto';
import { cullToFrame } from './frameCull';
import { defaultAccess } from '../../network/authority/access';
import { RoomAuthority } from '../../network/authority/RoomAuthority';
import { createLoopbackPair } from '../../network/link';
import { joinOverLink, type NetworkSession } from '../../network/RoomManager';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import type { SubspaceData } from '../../types/subspace';

/** The one who "hosts" the copy in this tab; nobody else ever joins it. */
const PHOTO_HOST = 'photo-host';

/**
 * The photo's room, run in this tab like a Pages room: the same RoomAuthority and the same
 * GameSession draw it, so its light, fog and particles are the subspace's own, but nobody goes into
 * the live room (no visit counted, nobody appears there). Its rules and music are left out: the
 * photo is a still room, no menus or sounds come up over the frame.
 */
export async function hostPhotoRoom(copy: Readonly<SubspaceData>, assets: AssetStore, character: CharacterData, frame: PhotoCamera | null = null): Promise<NetworkSession> {
  // `frame`: only what the camera can show is loaded; null (the admin choosing a camera) = the whole room.
  const subspace = structuredClone(frame ? cullToFrame(copy as SubspaceData, frame) : copy) as SubspaceData;
  subspace.music = createMusic();
  for (const o of subspace.objects) if ('rules' in o) (o as { rules: unknown[] }).rules = [];
  const authority = new RoomAuthority({
    room: { id: subspace.id, handle: 'photo', name: subspace.name },
    subspace,
    assets,
    access: { ...defaultAccess(PHOTO_HOST), chatEnabled: false, guestbookEnabled: false },
    hooks: {
      verifyPassword: async () => true,
      hashPassword: async (p) => p,
      resolveMembers: async () => [],
      claimHandle: async () => false,
    },
  });
  const [authoritySide, clientSide] = createLoopbackPair();
  authority.addPeer(authoritySide, { id: PHOTO_HOST, username: '' });
  const session = await joinOverLink(clientSide, assets, { playerId: PHOTO_HOST, token: null, room: 'photo', password: null, character }, 'p2p', null);
  session.onClose(() => authority.close());
  return session;
}

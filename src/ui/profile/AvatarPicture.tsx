import type { ReactNode } from 'react';
import { useAssetUrl } from '../../editor/useAssetUrl';
import type { ProfileData } from '../../model/profile';
import type { AssetStore } from '../../storage/AssetStore';

/** How far a profile's frame sticks out of the avatar on every side, as a share of its size. */
export const frameExtra = (frame: ProfileData['frame']): number => (frame.asset ? (frame.scale - 1) / 2 : 0);

/**
 * What a `.pf-avatar` box shows: the player's own picture (zoomed and moved) or `fallback` (the
 * Матия's face), clipped to its shape, with the frame over it. The profile and guestbook entries
 * both draw the avatar with it.
 */
export function AvatarPicture(props: { avatar: ProfileData['avatar']; frame: ProfileData['frame']; assets: AssetStore; fallback: ReactNode }) {
  const { avatar, frame } = props;
  const url = useAssetUrl(props.assets, avatar.asset);
  const frameUrl = useAssetUrl(props.assets, frame.asset);
  const origin = `${50 + avatar.x * 50}% ${50 + avatar.y * 50}%`;
  return (
    <>
      <div className="pf-avatar-clip" data-picture={avatar.asset ? true : undefined}>
        {avatar.asset ? (
          url && <img src={url} alt="" draggable={false} data-pixelated={avatar.pixelated || undefined} style={{ objectPosition: origin, transformOrigin: origin, transform: `scale(${avatar.zoom})` }} />
        ) : (
          props.fallback
        )}
      </div>
      {frameUrl && <img className="pf-frame" src={frameUrl} alt="" draggable={false} data-pixelated={frame.pixelated || undefined} style={{ width: `${frame.scale * 100}%`, height: `${frame.scale * 100}%` }} />}
    </>
  );
}

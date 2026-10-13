import { useEffect, useRef, useState } from 'react';
import { fetchLooks } from '../../backend/ServerBackend';
import { spriteSourcePart } from '../../model/character';
import { LOOKS_MAX, type UserLook } from '../../model/profile';
import type { AssetStore } from '../../storage/AssetStore';
import { renderPortrait } from './portrait';

/** An author as their entries show them; `face` is their Матия's portrait (object URL), drawn once per author. */
export interface AuthorLook extends UserLook {
  face: string | null;
  pixelArt: boolean;
}

/**
 * The looks of a guestbook's authors (by account id), live from their profiles: asked for once
 * per author while the book is open. Missing from the map: not known yet; null: no look (no
 * server, a deleted account), the entry keeps the portrait it was written with.
 */
export function useAuthorLooks(serverUrl: string | null, authorIds: string[], assets: AssetStore): Map<string, AuthorLook | null> {
  const [looks, setLooks] = useState(() => new Map<string, AuthorLook | null>());
  const asked = useRef(new Set<string>());
  const faces = useRef<string[]>([]);
  const alive = useRef(true);
  const key = [...new Set(authorIds)].sort().join(',');

  useEffect(() => {
    const missing = key.split(',').filter((id) => id && !asked.current.has(id));
    if (!missing.length) return;
    for (const id of missing) asked.current.add(id);
    if (!serverUrl) return setLooks((prev) => new Map([...prev, ...missing.map((id) => [id, null] as const)]));
    for (let i = 0; i < missing.length; i += LOOKS_MAX) {
      const batch = missing.slice(i, i + LOOKS_MAX);
      void fetchLooks(serverUrl, batch)
        .catch(() => ({}) as Record<string, UserLook>)
        .then(async (got) => {
          const found = await Promise.all(
            batch.map(async (id): Promise<[string, AuthorLook | null]> => {
              const look = got[id];
              if (!look) return [id, null];
              // Without a picture of their own the avatar is their Матия's face, as on the profile.
              const blob = !look.avatar.asset && look.matia ? await renderPortrait(look.matia, assets).catch(() => null) : null;
              const face = blob && alive.current ? URL.createObjectURL(blob) : null;
              if (face) faces.current.push(face);
              return [id, { ...look, face, pixelArt: !!look.matia && spriteSourcePart(look.matia, 'head').sprite.pixelArt }];
            }),
          );
          setLooks((prev) => new Map([...prev, ...found]));
        });
    }
  }, [serverUrl, key, assets]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      faces.current.forEach((u) => URL.revokeObjectURL(u));
      faces.current = [];
    };
  }, []);
  return looks;
}

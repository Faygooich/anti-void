import { useEffect, useState } from 'react';
import type { AssetStore } from '../storage/AssetStore';

/**
 * blob: URL of a stored asset for <img>/<audio> previews (the store caches and owns the URL).
 * The asset may not be here yet — a guestbook entry arrives before its portrait does — so it is
 * asked for from the server (where there is one) and picked up the moment it lands. A new `id`
 * never keeps showing the previous picture meanwhile.
 */
export function useAssetUrl(assets: AssetStore, id: string | null): string | null {
  const [shown, setShown] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const load = () =>
      void assets.url(id).then((url) => {
        if (alive && url) setShown({ id, url });
      });
    const off = assets.events.on('added', (added) => {
      if (added === id) load();
    });
    void assets
      .ensure([id])
      .catch(() => undefined)
      .then(load);
    return () => {
      alive = false;
      off();
    };
  }, [assets, id]);
  return id && shown?.id === id ? shown.url : null;
}

import { useEffect, useState } from 'react';
import type { AssetStore } from '../storage/AssetStore';

/** blob: URL of a stored asset for <img>/<audio> previews (the store caches and owns the URL). */
export function useAssetUrl(assets: AssetStore, id: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!id) {
      setUrl(null);
      return;
    }
    void assets.url(id).then((u) => {
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [assets, id]);
  return url;
}

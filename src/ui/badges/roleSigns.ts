import { useEffect, useState } from 'react';
import type { BadgeView, RoleSign } from '../../model/badges';
import type { AssetStore } from '../../storage/AssetStore';

type Signs = Partial<Record<RoleSign, BadgeView>>;
type WithSigns = { badgeSigns?: () => Promise<Signs>; tabBadges?: (usernames: readonly string[]) => Promise<Record<string, BadgeView[]>> };

let loading: Promise<Signs> | null = null;
let loaded: Signs | null = null;

/** A 22 px pin shows the small picture: fetched ahead, so the list opens with its pins drawn. */
const fetchPictures = (assets: AssetStore | null, badges: readonly BadgeView[]) => {
  const ids = badges.flatMap((b) => [b.data.thumb ?? b.data.image].filter((x): x is string => !!x));
  if (assets && ids.length) void assets.ensure(ids).catch(() => undefined);
};

/**
 * The status signs' pins (the admin's and the moderator's badges, the room owner's and co-editor's
 * signs) for the Tab list: asked of the server once a page (the admin rarely changes them); null
 * until they come, or without a server.
 */
export function useRoleSigns(backend: unknown, assets: AssetStore | null): Signs | null {
  const [signs, setSigns] = useState(loaded);
  useEffect(() => {
    const ask = (backend as WithSigns | null)?.badgeSigns;
    if (!ask) return;
    if (loaded) return fetchPictures(assets, Object.values(loaded));
    loading ??= ask.call(backend).catch(() => ((loading = null), {}));
    let alive = true;
    void loading.then((s) => {
      loaded = s;
      fetchPictures(assets, Object.values(s));
      if (alive) setSigns(s);
    });
    return () => {
      alive = false;
    };
  }, [backend, assets]);
  return signs;
}

/** A player's choice is asked again when the list opens this long after (they may have changed it). */
const TAB_FRESH_MS = 20_000;
const chosen = new Map<string, { at: number; badges: BadgeView[] }>();

/**
 * The 1-3 badges each of the players in the room chose for the Tab list: asked of the server as they
 * come in (with their pictures), and again for the ones not asked lately when the list opens.
 * Returns a lookup by username.
 */
export function useTabBadges(backend: unknown, assets: AssetStore | null, usernames: readonly string[], open: boolean): (username: string) => BadgeView[] {
  const [, redraw] = useState(0);
  const key = usernames.map((n) => n.toLowerCase()).join(',');
  useEffect(() => {
    const ask = (backend as WithSigns | null)?.tabBadges;
    if (!ask || !key) return;
    const now = Date.now();
    const stale = key.split(',').filter((n) => now - (chosen.get(n)?.at ?? 0) > TAB_FRESH_MS);
    if (!stale.length) return;
    let alive = true;
    void ask
      .call(backend, stale)
      .then((found) => {
        const byName = new Map(Object.entries(found).map(([n, b]) => [n.toLowerCase(), b]));
        for (const n of stale) chosen.set(n, { at: Date.now(), badges: byName.get(n) ?? [] });
        fetchPictures(assets, [...byName.values()].flat());
        if (alive) redraw((v) => v + 1);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [backend, assets, key, open]);
  return (username) => chosen.get(username.toLowerCase())?.badges ?? [];
}

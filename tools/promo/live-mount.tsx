import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '../../src/i18n';
import type { AssetStore } from '../../src/storage/AssetStore';
import type { GuestbookEntry } from '../../src/types/room';
import { GuestbookView } from '../../src/ui/guestbook/GuestbookView';
import { Dialog } from '../../src/ui/primitives/Dialog';

// Real interface pieces for the promo's live shots, mounted into the running game page (the live
// vite server) with the game's own components, styles and asset store.

const PROMO = 'http://127.0.0.1:5195';

/** Puts pictures saved in the promo's .local into the game's asset store. */
export async function preload(assets: AssetStore, ids: readonly string[]): Promise<void> {
  for (const id of new Set(ids)) {
    if (await assets.has(id)) continue;
    const res = await fetch(`${PROMO}/local/assets/${id}`);
    if (!res.ok) continue;
    const mime = (await (await fetch(`${PROMO}/local/assets/${id}.mime`)).text()) || 'image/png';
    await assets.put(id, mime, new Uint8Array(await res.arrayBuffer()));
  }
}

let setShown: ((n: number) => void) | null = null;

/** The room guestbook window as players see it, with `entries`; `show(n)` reveals the first n. */
export async function mountGuestbook(assets: AssetStore, title: string, entries: GuestbookEntry[]): Promise<{ show(n: number): void }> {
  const looks = (await (await fetch(`${PROMO}/api/looks`)).json()) as unknown;
  await preload(assets, [...JSON.stringify(looks).matchAll(/[0-9a-f]{64}/g)].map((m) => m[0]).concat(entries.flatMap((e) => [e.portrait, e.drawing].filter((x): x is string => !!x))));
  function Book() {
    const [n, setN] = useState(0);
    useEffect(() => {
      setShown = setN;
    }, []);
    return (
      <Dialog open label={title} width={560}>
        <div className="stack scroll" style={{ maxHeight: '80vh' }}>
          <div className="row">
            <h2 className="h2 grow">{title}</h2>
          </div>
          <GuestbookView
            entries={entries.slice(0, n)}
            assets={assets}
            serverUrl={PROMO}
            selfId={null}
            canModerate={false}
            canWrite={false}
            character={null}
            myHandles={[]}
            onPost={async () => null}
            onDelete={() => {}}
            onVisit={() => {}}
          />
        </div>
      </Dialog>
    );
  }
  const host = document.createElement('div');
  document.body.append(host);
  createRoot(host).render(
    <I18nProvider>
      <Book />
    </I18nProvider>,
  );
  return { show: (n) => setShown?.(n) };
}

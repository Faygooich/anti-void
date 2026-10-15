import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { strFromU8, unzipSync } from 'fflate';
import type { CharacterData } from '../../src/types/character';
import { I18nProvider } from '../../src/i18n';
import type { AssetStore } from '../../src/storage/AssetStore';
import type { GuestbookEntry } from '../../src/types/room';
import { GuestbookView } from '../../src/ui/guestbook/GuestbookView';
import { Dialog } from '../../src/ui/primitives/Dialog';
import { DrawingEditor } from '../../src/ui/drawing/DrawingEditor';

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

/**
 * The game's drawing editor (as in a guestbook entry, 240×144) in a window, to be opened over the
 * whole screen; `put(url)` lays a picture under the drawing, as a dropped file would.
 */
let putPicture: ((f: File) => void) | null = null;
export function mountDrawing(width = 240, height = 144): { put(url: string): Promise<void> } {
  function Pad() {
    const [image, setImage] = useState<File | null>(null);
    useEffect(() => {
      putPicture = setImage;
    }, []);
    return (
      <Dialog open label="drawing" width={560}>
        <DrawingEditor width={width} height={height} image={image} />
      </Dialog>
    );
  }
  const host = document.createElement('div');
  document.body.append(host);
  createRoot(host).render(
    <I18nProvider>
      <Pad />
    </I18nProvider>,
  );
  return {
    async put(url) {
      const blob = await (await fetch(url)).blob();
      putPicture?.(new File([blob], url.split('/').pop() ?? 'picture', { type: blob.type || 'image/jpeg' }));
    },
  };
}

/** The Матия in a .subspace file (a room's, or a Матия alone: character.json and its pictures), its pictures put in the store. */
export async function readMatiaFile(url: string, assets: AssetStore): Promise<CharacterData> {
  const zip = unzipSync(new Uint8Array(await (await fetch(url)).arrayBuffer()));
  for (const [path, bytes] of Object.entries(zip)) {
    const id = /([0-9a-f]{64})\.(\w+)$/.exec(path);
    if (id && !(await assets.has(id[1]!))) await assets.put(id[1]!, id[2] === 'png' ? 'image/png' : `image/${id[2]}`, bytes);
  }
  return JSON.parse(strFromU8(zip['character.json']!)) as CharacterData;
}

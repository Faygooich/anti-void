import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import type { GuestbookEntry } from '../../types/room';
import { GuestbookView, type GuestbookViewHandle } from '../guestbook/GuestbookView';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';

/** Anti-void's own guestbook, linked from the main page (server edition). */
export function GuestbookScreen() {
  const app = useApp();
  const { t } = useI18n();
  const backend = useStore(app.backend);
  const character = useStore(app.character);
  const lists = useStore(app.subspaces);
  const [entries, setEntries] = useState<GuestbookEntry[] | null>(null);

  const load = () => void app.homeGuestbook(200).then(setEntries);
  useEffect(() => {
    load();
    if (!app.subspaces.get()) void app.refreshSubspaces();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const staff = backend?.account.role !== 'user';
  const view = useRef<GuestbookViewHandle>(null);
  const back = () => (view.current ? view.current.leave(() => app.home()) : app.home());
  return (
    <div className="screen">
      <div className="card stack worlds float-in" style={{ width: 'min(620px, 100%)', maxHeight: 'calc(100vh - 48px)' }}>
        <div className="row">
          <h2 className="h2 grow">{t('homeGuestbook')}</h2>
          <Button size="sm" variant="ghost" onClick={back}>
            {t('back')}
          </Button>
        </div>
        <span className="small muted">{t('homeGuestbookText')}</span>
        <div className="scroll" style={{ minHeight: 0 }}>
          {entries && (
            <GuestbookView
              ref={view}
              entries={entries}
              assets={app.persistence.assets}
              serverUrl={app.serverUrl.get()}
              selfId={backend?.account.id ?? null}
              canModerate={!!backend && staff}
              reportBook={backend ? 'home' : null}
              canWrite={!!backend}
              readOnlyNote="gbSignInToWrite"
              character={character}
              myHandles={(lists?.mine ?? []).map((s) => s.handle)}
              onPost={async (draft) => {
                const error = await app.postHomeGuestbook(draft);
                if (!error) load();
                return error;
              }}
              onDelete={(id) => void app.deleteHomeGuestbook(id).then(load)}
              onVisit={(handle) => app.visit(handle)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

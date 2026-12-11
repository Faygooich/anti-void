import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/App';
import type { GameSession } from '../../../game/GameSession';
import { useI18n, type MessageKey } from '../../../i18n';
import type { ErrorCode } from '../../../network/protocol';
import type { GuestbookEntry } from '../../../types/room';
import { GuestbookView, type GuestbookViewHandle } from '../../guestbook/GuestbookView';
import { useBusy, useStore } from '../../hooks';
import { Dialog } from '../../primitives/Dialog';
import { DrawingChat } from './DrawingChat';

const ERRORS: Partial<Record<ErrorCode, MessageKey>> = { tooFast: 'gbTooFast', guestbookOff: 'gbOff', invalid: 'gbEmpty' };

/** The subspace's guestbook — opened by walking up to its book object and pressing E. */
export function GuestbookDialog(props: { game: GameSession }) {
  const app = useApp();
  const { t } = useI18n();
  const client = props.game.session.client;
  const requests = props.game.stores.guestbookOpen;
  const character = useStore(app.character);
  const lists = useStore(app.subspaces);
  const [open, setOpen] = useState(false);
  const [book, setBook] = useState<{ entries: GuestbookEntry[]; enabled: boolean; canModerate: boolean } | null>(null);

  // Only a new request opens it: the count stays up after the book was used, and the dialog
  // mounting again (F1 hiding the interface) must not take an old one for a new one.
  useEffect(
    () =>
      requests.subscribe(() => {
        setOpen(true);
        client.openGuestbook();
        if (!app.subspaces.get()) void app.refreshSubspaces();
      }),
    [requests, client, app],
  );

  useEffect(() => client.events.on('guestbook', setBook), [client]);

  const post = (draft: Parameters<typeof client.postGuestbook>[0]) =>
    new Promise<MessageKey | null>((resolve) => {
      const off = client.events.on('guestbookResult', (r) => {
        off();
        resolve(r.ok ? null : (ERRORS[r.error ?? 'invalid'] ?? 'somethingWrong'));
      });
      client.postGuestbook(draft);
    });

  const view = useRef<GuestbookViewHandle>(null);
  // Esc or a click beside it asks first when a drawing or a text is unsent.
  const close = () => (view.current ? view.current.leave(() => setOpen(false)) : setOpen(false));
  // Meanwhile the Матия reads the book, or writes in it.
  const [composing, setComposing] = useState(false);
  useBusy(props.game, composing ? 'write' : 'read', open);

  const room = client.room.get();
  return (
    <Dialog open={open} onClose={close} label={t('guestbook')} width={560} phone="pin">
      <div className="stack scroll" style={{ maxHeight: '80vh' }}>
        <div className="row">
          <h2 className="h2 grow">{t('guestbookOf', { name: room.name })}</h2>
        </div>
        {book && (
          <GuestbookView
            ref={view}
            entries={book.entries}
            assets={app.persistence.assets}
            serverUrl={props.game.session.serverUrl}
            selfId={client.selfId}
            canModerate={book.canModerate}
            reportBook={props.game.session.serverUrl ? room.id : null}
            canWrite={book.enabled}
            readOnlyNote="gbOff"
            character={character}
            myHandles={(lists?.mine ?? []).map((s) => s.handle).filter((h) => h !== room.handle)}
            onPost={post}
            drawingExtra={<DrawingChat game={props.game} />}
            onComposing={setComposing}
            onDelete={(id) => client.deleteGuestbook(id)}
            onVisit={(handle) => {
              setOpen(false);
              app.visit(handle);
            }}
          />
        )}
      </div>
    </Dialog>
  );
}

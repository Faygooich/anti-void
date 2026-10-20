import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { useStore } from '../../ui/hooks';
import { Button, Toggle } from '../../ui/primitives/controls';
import { Dialog } from '../../ui/primitives/Dialog';
import { Store } from '../../utils/emitter';

const KEY = 'anti-void.confirmDelete';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Whether deleting objects in the editor asks first; turned off in the editor's settings card or the question itself. */
export const confirmDelete = new Store<boolean>(load());

export function setConfirmDelete(on: boolean): void {
  confirmDelete.set(on);
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** What is about to go: the question's subject (an object's or group's name in quotes, or «5 объектов»). */
interface PendingDelete {
  what: string;
  many: boolean;
  run(): void;
}

const pending = new Store<PendingDelete | null>(null);

/** Deletes at once when the player turned the question off, otherwise asks first (one question for all the objects). */
export function askDelete(what: string, many: boolean, run: () => void): void {
  if (!confirmDelete.get()) return run();
  pending.set({ what, many, run });
}

/** The question itself; mounted once by the editor panel. */
export function DeleteConfirm() {
  const { t } = useI18n();
  const ask = useStore(pending);
  // Kept while the dialog floats out, so its text doesn't blank mid-fade.
  const [shown, setShown] = useState<PendingDelete | null>(null);
  const [silence, setSilence] = useState(false);
  useEffect(() => {
    if (!ask) return;
    setShown(ask);
    setSilence(false);
  }, [ask]);
  const view = ask ?? shown;
  const close = () => pending.set(null);
  const confirm = () => {
    if (!ask) return;
    if (silence) setConfirmDelete(false);
    close();
    ask.run();
  };
  return (
    <Dialog open={!!ask} onClose={close} label={t('deleteConfirmTitle', { what: view?.what ?? '' })} width={380}>
      <div className="stack" data-delete-confirm>
        <h2 className="h2">{t('deleteConfirmTitle', { what: view?.what ?? '' })}</h2>
        <p className="muted" style={{ margin: 0 }}>
          {t(view?.many ? 'deleteConfirmUndoMany' : 'deleteConfirmUndo')}
        </p>
        <Toggle label={t('deleteConfirmSilence')} checked={silence} onChange={setSilence} />
        <div className="row-wrap">
          {/* Delete, then Enter: the button waits focused. */}
          <Button autoFocus className="btn-quiet-danger" onClick={confirm}>
            {t('deleteConfirmYes')}
          </Button>
          <Button variant="ghost" onClick={close}>
            {t('cancel')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

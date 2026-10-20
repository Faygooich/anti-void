import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { useStore } from '../hooks';
import { LoadingBar } from '../primitives/LoadingBar';

/** How long the paper takes to lift once the bar is full (the --dur-soft of the tutorial's paper). */
const LIFT_MS = 320;

/**
 * Entering a subspace from the list or an @id's card: the tutorial's paper over the screen and its
 * loading bar, «Загрузка @id», filling as the room lets you in and its pictures arrive; full, the
 * paper lifts off the room.
 */
export function EnterLoading() {
  const app = useApp();
  const { t } = useI18n();
  const entering = useStore(app.entering);
  const [lifting, setLifting] = useState(false);
  useEffect(() => {
    if (!entering) setLifting(false);
  }, [entering]);
  useEffect(() => {
    if (!lifting) return;
    const timer = setTimeout(() => app.enteringDone(), LIFT_MS);
    return () => clearTimeout(timer);
  }, [app, lifting]);
  if (!entering) return null;
  return (
    <>
      {createPortal(<div className="enter-paper" style={{ opacity: lifting ? 0 : 1 }} />, document.body)}
      {!lifting && <LoadingBar seed="enter-load" target={entering.target} caption={t('enterLoading', { handle: entering.caption })} onFull={() => setLifting(true)} />}
    </>
  );
}

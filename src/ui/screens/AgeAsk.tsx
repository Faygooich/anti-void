import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { ServerBackend } from '../../backend/ServerBackend';
import { useI18n } from '../../i18n';
import { useStore } from '../hooks';
import { Button, Note } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { tutorialRun } from '../../tutorial/startTutorial';
import { tutorialState } from '../../tutorial/tutorialState';
import { AgePick } from './AccountScreen';

/** Accounts that answered «Позже» in this tab: not asked again until the page is opened anew. */
const later = new Set<string>();

/**
 * «Сколько тебе лет?» on the home screen, for an account made before the age was asked at
 * registration. «Позже» leaves it unsaid (the game then takes the player for under 18), and
 * «Аккаунт» → «Общее» changes it any time. It waits its turn: never over «Показать туториал?» or
 * the tutorial itself. A page opened by the e2e scripts (`?e2e`) is not asked, unless it says
 * `askAge` too: the question would stand over every scenario.
 */
export function AgeAsk() {
  const app = useApp();
  const { t } = useI18n();
  const backend = useStore(app.backend);
  const busy = useStore(app.busy);
  const [age, setAge] = useState<14 | 18 | null>(null);
  const [closed, setClosed] = useState(false);
  const [failed, setFailed] = useState(false);
  // «Показать туториал?» is answered (in this browser) and no tutorial runs: looked at once a second, the answer lives outside React.
  const accountId = backend?.account.id ?? '';
  const [free, setFree] = useState(false);
  useEffect(() => {
    const look = () => setFree(!!accountId && tutorialState(accountId) !== null && !tutorialRun.get());
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [accountId]);
  if (!(backend instanceof ServerBackend)) return null;
  const params = new URLSearchParams(location.search);
  if (params.has('e2e') && !params.has('askAge')) return null;
  const id = backend.account.id;
  const open = free && backend.account.age == null && !closed && !later.has(id);
  const close = () => {
    later.add(id);
    setClosed(true);
  };
  const save = async () => {
    if (!age) return;
    const error = await app.setAge(age);
    setFailed(!!error);
    if (!error) setClosed(true);
  };
  return (
    <Dialog open={open} onClose={close} label={t('ageAskTitle')} width={420}>
      <div className="stack age-ask">
        <h2 className="h2">{t('ageAskTitle')}</h2>
        <p className="muted" style={{ margin: 0 }}>
          {t('ageNote')} {t('ageAskText')}
        </p>
        <AgePick age={age} onChange={setAge} />
        {failed && <Note tone="error">{t('somethingWrong')}</Note>}
        <div className="row-wrap">
          <Button variant="primary" disabled={busy || !age} onClick={() => void save()}>
            {t('save')}
          </Button>
          <Button variant="ghost" onClick={close}>
            {t('ageLater')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

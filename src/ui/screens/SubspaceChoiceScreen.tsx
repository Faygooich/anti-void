import { useApp } from '../../app/App';
import type { Hosting } from '../../app/AppController';
import { useI18n } from '../../i18n';
import { pickFile } from '../../utils/download';
import { useStore } from '../hooks';
import { Button, Segmented } from '../primitives/controls';
import { RoomCodeCard } from './RoomCode';
import { ServerField } from './ServerField';

/** After the Матия: load your subspace or start a new, completely empty one. */
export function SubspaceChoiceScreen() {
  const app = useApp();
  const { t } = useI18n();
  const code = useStore(app.pendingCode);
  const hosting = useStore(app.hosting);
  const serverUrl = useStore(app.serverUrl);
  const load = async () => {
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.loadSubspaceFile(file);
  };
  const onServer = hosting === 'server' && serverUrl;
  return (
    <div className="screen">
      <div className="card stack-lg center stagger" style={{ width: 'min(460px, 100%)' }}>
        {onServer ? (
          <span className="small muted">{t('serverAssignsCode', { url: serverUrl })}</span>
        ) : (
          code && <RoomCodeCard code={code} serverUrl={null} />
        )}
        <div className="stack-sm center">
          <h2 className="h2">{t('subspaceChoiceTitle')}</h2>
          <span className="muted small">{t('subspaceChoiceText')}</span>
        </div>
        <div className="stack-sm center">
          <Segmented<Hosting>
            value={hosting}
            onChange={(v) => app.setHosting(v)}
            options={[
              { value: 'p2p', label: t('hostHere') },
              { value: 'server', label: t('hostServer') },
            ]}
          />
          {hosting === 'server' && <ServerField />}
          <span className="tiny muted" style={{ maxWidth: 360 }}>
            {hosting === 'server' ? t('hostServerHint') : t('hostHereHint')}
          </span>
        </div>
        <div className="stack" style={{ width: 'min(320px, 100%)' }}>
          <Button variant="primary" size="big" disabled={hosting === 'server' && !serverUrl} onClick={() => app.createNewSubspace()}>
            {t('createNewSubspace')}
          </Button>
          <Button size="big" disabled={hosting === 'server' && !serverUrl} onClick={() => void load()}>
            {t('loadOwnSubspace')}
          </Button>
        </div>
        <button type="button" className="link-btn" onClick={() => app.home()}>
          {t('back')}
        </button>
      </div>
    </div>
  );
}

import { useApp } from '../../app/App';
import type { Intent } from '../../app/AppController';
import { useI18n } from '../../i18n';
import { pickFile } from '../../utils/download';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';
import { RoomCodeChip } from './RoomCode';

/** "Загрузить Матию или создать Матию" — the first step of every path without a Матия. */
export function MatiaChoiceScreen(props: { intent: Intent }) {
  const app = useApp();
  const { t } = useI18n();
  const code = useStore(app.pendingCode);
  const load = async () => {
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.loadMatiaFile(file, props.intent);
  };
  return (
    <div className="screen">
      <div className="card stack-lg center stagger" style={{ width: 'min(440px, 100%)' }}>
        {props.intent.kind === 'host' && code && <RoomCodeChip code={code} />}
        <div className="stack-sm center">
          <h2 className="h2">{t('matiaFirstTitle')}</h2>
          <span className="muted">{t('matiaFirstText')}</span>
        </div>
        <div className="stack" style={{ width: '100%' }}>
          <Button variant="primary" size="big" onClick={() => app.createMatia(props.intent)}>
            {t('createMatia')}
          </Button>
          <Button size="big" onClick={() => void load()}>
            {t('loadMatia')}
          </Button>
        </div>
        <button type="button" className="link-btn" onClick={() => app.home()}>
          {t('back')}
        </button>
      </div>
    </div>
  );
}

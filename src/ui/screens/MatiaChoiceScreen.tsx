import { useApp } from '../../app/App';
import type { Intent } from '../../app/AppController';
import { useI18n } from '../../i18n';
import { pickFile } from '../../utils/download';
import { DropOverlay, useWindowFileDrop } from '../dnd';
import { Button } from '../primitives/controls';

/** "Сначала — Матия": shown when you try to enter a subspace without one. */
export function MatiaChoiceScreen(props: { intent: Intent }) {
  const app = useApp();
  const { t } = useI18n();
  const load = async () => {
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.importMatiaFile(file, props.intent);
  };
  const dropping = useWindowFileDrop({ kinds: ['subspace'], onFiles: ([f]) => void app.importMatiaFile(f!, props.intent), onReject: () => app.notify('dropWrongKind', undefined, 'error') });
  return (
    <div className="screen">
      <DropOverlay active={dropping} hint={t('dropMatia')} />
      <div className="card stack-lg center stagger" style={{ width: 'min(440px, 100%)' }}>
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

import { useApp } from '../../app/App';
import { CharacterStage } from '../../editor/character/CharacterStage';
import { useI18n } from '../../i18n';
import { createDefaultCharacter } from '../../model/character';
import { pickFile } from '../../utils/download';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { useMemo } from 'react';

/** First screen: the empty white room waiting for a Матия. */
export function HomeScreen() {
  const app = useApp();
  const { t, lang, setLang, matias } = useI18n();
  const character = useStore(app.character);
  const dialog = useStore(app.dialog);
  const serverRooms = useStore(app.serverRooms);
  const serverUrl = useStore(app.serverUrl);
  const ghost = useMemo(() => createDefaultCharacter(t('defaultMatiaName')), [t]);

  const loadMatia = async () => {
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.loadMatiaFile(file, { kind: 'home' });
  };

  const ownRooms = serverRooms.filter((r) => r.serverUrl === serverUrl);

  return (
    <div className="screen">
      <div className="home stack-lg center stagger">
        {app.persistence && <CharacterStage className="home-stage" character={character ?? ghost} assets={app.persistence.assets} demo="idle" emote={null} />}
        <div className="stack-sm center">
          <h1 className="title">{t('appName')}</h1>
          <span className="muted">{t('tagline')}</span>
        </div>

        <div className="matia-chip">
          <span className="avatar" aria-hidden />
          <span className="muted">{t('yourMatia')}:</span>
          <strong style={{ fontWeight: 500 }}>{character ? character.name : t('noMatia')}</strong>
        </div>

        <div className="stack" style={{ width: 'min(320px, 100%)' }}>
          <Button variant="primary" size="big" onClick={() => app.startCreateSubspace()}>
            {t('createSubspace')}
          </Button>
          <Button size="big" onClick={() => app.startJoin()}>
            {t('joinByCode')}
          </Button>
        </div>

        <div className="row-wrap" style={{ justifyContent: 'center' }}>
          <button type="button" className="link-btn" onClick={() => app.createMatia({ kind: 'home' })}>
            {character ? t('editMatia') : t('createMatia')}
          </button>
          <span className="muted">·</span>
          <button type="button" className="link-btn" onClick={() => void loadMatia()}>
            {t('loadMatia')}
          </button>
          <span className="muted">·</span>
          <button type="button" className="link-btn" onClick={() => app.dialog.set({ kind: 'about' })}>
            {t('aboutMatia')}
          </button>
          <span className="muted">·</span>
          <button type="button" className="link-btn" onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}>
            {t('langSwitch')}
          </button>
        </div>

        {ownRooms.length > 0 && (
          <div className="card-plain stack-sm" style={{ width: 'min(360px, 100%)' }}>
            {ownRooms.slice(0, 4).map((r) => (
              <div key={r.code} className="row">
                <span className="grow small">{r.name}</span>
                <span className="mono tiny muted">{r.code}</span>
                <Button size="sm" onClick={() => app.rejoinServerRoom(r)}>
                  {t('open')}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <Dialog open={dialog?.kind === 'draft'} onClose={() => app.closeDialog()} label={t('draftFound')}>
        <div className="stack">
          <h2 className="h2">{t('draftFound')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {t('draftFoundText')}
          </p>
          <div className="row-wrap">
            <Button variant="primary" onClick={() => app.continueDraft()}>
              {t('continue')}
            </Button>
            <Button variant="ghost" onClick={() => void app.deleteDraft()}>
              {t('deleteDraft')}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'lastSubspace'} onClose={() => app.closeDialog()} label={t('lastSubspaceFound')}>
        {dialog?.kind === 'lastSubspace' && (
          <div className="stack">
            <h2 className="h2">{t('lastSubspaceFound')}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {t('lastSubspaceText', { name: dialog.subspace.name, count: t('objectsCount', { count: dialog.subspace.objects.length }) })}
            </p>
            <div className="row-wrap">
              <Button variant="primary" onClick={() => app.openLastSubspace()}>
                {t('open')}
              </Button>
              <Button variant="ghost" onClick={() => app.newInsteadOfLast()}>
                {t('createNew')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={dialog?.kind === 'about'} onClose={() => app.closeDialog()} label={t('aboutMatia')}>
        <div className="stack">
          <h2 className="h2">{t('aboutMatia')}</h2>
          <p style={{ margin: 0 }}>{t('aboutMatiaText')}</p>
          <p className="small muted" style={{ margin: 0 }}>
            {t('declensionLine')} — {matias(1)}, {matias(3)}, {matias(5)}
          </p>
          <div>
            <Button onClick={() => app.closeDialog()}>{t('close')}</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { CharacterStage } from '../../editor/character/CharacterStage';
import { useI18n } from '../../i18n';
import type { CharacterData } from '../../types/character';
import { pickFile } from '../../utils/download';
import { DropOverlay, useWindowFileDrop } from '../dnd';
import { useStore } from '../hooks';
import { MatiaAvatar } from '../MatiaAvatar';
import { Button } from '../primitives/controls';
import { InfoTip } from '../primitives/InfoTip';
import { Dialog } from '../primitives/Dialog';
import { EmptyDoodle } from '../sketch/EmptyDoodle';

function MatiaRow(props: { character: CharacterData; active: boolean; selected: boolean; onSelect(): void; onOpen(): void }) {
  const app = useApp();
  const { t } = useI18n();
  return (
    <button type="button" className="world-row" aria-pressed={props.selected} onClick={props.onSelect} onDoubleClick={props.onOpen}>
      <MatiaAvatar character={props.character} assets={app.persistence.assets} />
      <strong className="grow ellipsis matia-name" style={{ fontWeight: 600 }}>
        {props.character.name}
      </strong>
      {props.active && <span className="chip tiny">{t('activeMatia')}</span>}
    </button>
  );
}

/** "Мои Матии": the player's library — pick who you play as, edit, copy, export, import. */
export function MatiasScreen() {
  const app = useApp();
  const { t } = useI18n();
  const list = useStore(app.matias);
  const active = useStore(app.character);
  const [selected, setSelected] = useState<string | null>(active?.id ?? null);
  const [deleting, setDeleting] = useState<CharacterData | null>(null);
  const current = list.find((m) => m.id === selected) ?? null;

  useEffect(() => {
    if (!current && list[0]) setSelected(active?.id ?? list[0].id);
  }, [list, current, active]);

  const empty = list.length === 0;
  const importFile = async () => {
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.importMatiaFile(file);
  };
  const dropping = useWindowFileDrop({ kinds: ['subspace'], onFiles: ([f]) => void app.importMatiaFile(f!), onReject: () => app.notify('dropWrongKind', undefined, 'error') });

  return (
    <div className="screen">
      <DropOverlay active={dropping} hint={t('dropMatia')} />
      {/* No Матии yet: one column, a Матия drawn but not coloured in and the words in the middle of it. */}
      <div className={empty ? 'card worlds float-in' : 'card worlds float-in matias-layout'} style={{ width: empty ? 'min(460px, 100%)' : 'min(820px, 100%)' }}>
        <div className="stack" style={{ minWidth: 0 }}>
          <div className="row">
            <Button size="sm" variant="ghost" onClick={() => app.home()}>
              {t('back')}
            </Button>
            <h2 className="h2 grow field-label">
              {t('myMatias')}
              <InfoTip id="myMatias" title={t('myMatias')} />
            </h2>
          </div>
          {empty ? (
            <EmptyDoodle kind="matia">{t('noMatiasYet')}</EmptyDoodle>
          ) : (
            <div className="world-list scroll">
              {list.map((m) => (
                <MatiaRow key={m.id} character={m} active={m.id === active?.id} selected={m.id === selected} onSelect={() => setSelected(m.id)} onOpen={() => app.editMatia(m.id)} />
              ))}
            </div>
          )}
          <div className="row-wrap" style={{ justifyContent: 'center' }}>
            <Button variant="primary" onClick={() => app.createMatia()}>
              + {t('newMatia')}
            </Button>
            <Button variant="ghost" onClick={() => void importFile()}>
              {t('importMatia')}
            </Button>
          </div>
        </div>

        {current && !empty && (
          <div className="stack center" style={{ minWidth: 0 }}>
            <CharacterStage className="matia-preview" character={current} assets={app.persistence.assets} demo="walk" emote={null} />
            <strong className="matia-name">{current.name}</strong>
            <div className="row-wrap" style={{ justifyContent: 'center' }}>
              <Button variant="primary" disabled={current.id === active?.id} onClick={() => void app.chooseMatia(current.id)}>
                {current.id === active?.id ? t('activeMatia') : t('playAsMatia')}
              </Button>
              <Button title={t('editMatia')} onClick={() => app.editMatia(current.id)}>
                {t('editThisMatia')}
              </Button>
            </div>
            <div className="row-wrap" style={{ justifyContent: 'center' }}>
              <Button size="sm" variant="ghost" onClick={() => void app.duplicateMatia(current.id)}>
                {t('duplicate')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void app.downloadMatia(current)}>
                {t('exportMatia')}
              </Button>
              <Button size="sm" variant="ghost" className="btn-quiet-danger" onClick={() => setDeleting(current)}>
                {t('remove')}
              </Button>
            </div>
          </div>
        )}
      </div>

      <Dialog open={deleting !== null} onClose={() => setDeleting(null)} label={t('deleteMatiaTitle')}>
        {deleting && (
          <div className="stack">
            <h2 className="h2">{t('deleteMatiaTitle')}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {t('deleteMatiaText', { name: deleting.name })}
            </p>
            <div className="row-wrap">
              <Button
                className="btn-quiet-danger"
                onClick={() => {
                  void app.deleteMatia(deleting.id);
                  setDeleting(null);
                }}
              >
                {t('deleteForever')}
              </Button>
              <Button variant="ghost" onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

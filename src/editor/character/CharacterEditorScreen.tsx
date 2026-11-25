import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { Intent } from '../../app/AppController';
import { useI18n, type MessageKey } from '../../i18n';
import type { EditorState } from '../../storage/Persistence';
import type { BodyPartId, CharacterData, EmoteId } from '../../types/character';
import { BODY_PART_IDS } from '../../types/character';
import { useStore } from '../../ui/hooks';
import { Button, Note, Segmented } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { nowIso } from '../../utils/timing';
import { CharacterStage, type StageDemo } from './CharacterStage';
import { PartPanel, type CharacterUpdate } from './PartPanel';
import { KolpakPanel } from './KolpakPanel';
import { kolpakFitted } from '../../model/kolpak';
import { seasonStore } from '../../app/season';
import { ProfileStep } from './ProfileStep';
import { ProportionsPanel } from './ProportionsPanel';

const PART_ORDER: BodyPartId[] = ['head', 'hat', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'tail'];

/**
 * The Матия editor: body step (parts + proportions) and temperament step, around a live preview.
 * Every change autosaves the draft (debounced in Persistence) — the warning is only a courtesy.
 */
export function CharacterEditorScreen(props: { intent: Intent; initial: CharacterData; editorState: EditorState | null }) {
  const app = useApp();
  const { t } = useI18n();
  const busy = useStore(app.busy);
  const [character, setCharacter] = useState(props.initial);
  const [step, setStep] = useState<EditorState['step']>(props.editorState?.step ?? 'body');
  const [partId, setPartId] = useState<BodyPartId>(
    BODY_PART_IDS.includes(props.editorState?.selectedPart as BodyPartId) ? (props.editorState!.selectedPart as BodyPartId) : 'head',
  );
  const [demo, setDemo] = useState<StageDemo>('idle');
  const [emote, setEmote] = useState<{ id: EmoteId; nonce: number } | null>(null);
  /** «Проиграть» under «Контур при смене Матии»: a new number plays it again. */
  const [redraw, setRedraw] = useState(0);
  const [saved, setSaved] = useState(false);

  const update = useCallback<CharacterUpdate>((fn) => setCharacter((c) => ({ ...fn(c), modifiedAt: nowIso() })), []);

  useEffect(() => {
    app.saveDraft(character, { step, selectedPart: partId, intent: props.intent });
  }, [app, character, step, partId, props.intent]);

  useEffect(() => {
    app.persistence.onSaved = (what) => {
      if (what !== 'draft') return;
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    };
    return () => {
      app.persistence.onSaved = null;
    };
  }, [app]);

  const playEmote = (id: EmoteId) => setEmote({ id, nonce: Math.random() });
  // The New Year колпак (model/kolpak.ts): its own pill after the headwear, only on a Матия that has it and until 5.01.
  const season = useStore(seasonStore);
  const withKolpak = kolpakFitted(character) && season.photo;
  const parts = withKolpak ? PART_ORDER.flatMap((id) => (id === 'hat' ? [id, 'kolpak' as const] : [id])) : PART_ORDER;
  const shownPart = partId === 'kolpak' && !withKolpak ? 'head' : partId;

  return (
    <div className="editor-layout">
      <aside className="editor-panel editor-left card float-in">
        <div className="sk-scroll">
          {step === 'body' ? (
            <div className="stack-lg">
              <div className="stack-sm">
                <span className="h3 field-label">
                  {t('parts')}
                  <InfoTip id="matiaParts" title={t('parts')} />
                </span>
                <div className="part-list">
                  {parts.map((id) => (
                    <button key={id} type="button" className="part-pill" aria-pressed={id === shownPart} onClick={() => setPartId(id)}>
                      {t(`part_${id}` as MessageKey)}
                    </button>
                  ))}
                </div>
              </div>
              {shownPart === 'kolpak' ? (
                <KolpakPanel character={character} update={update} assets={app.persistence.assets} />
              ) : (
                <PartPanel key={shownPart} character={character} partId={shownPart} update={update} assets={app.persistence.assets} />
              )}
            </div>
          ) : (
            <ProfileStep character={character} update={update} onEmote={playEmote} onRedraw={() => setRedraw((n) => n + 1)} assets={app.persistence.assets} />
          )}
        </div>
      </aside>

      <main className="editor-stage">
        <div className="editor-top">
          <Note>
            <span>
              {t('editorWarning')} <span className="muted">{t('editorWarningNote')}</span>
            </span>
          </Note>
          <div className="row" style={{ justifyContent: 'center', minHeight: 24 }}>
            <span className={`tiny muted saved-hint ${saved ? 'on' : ''}`}>{t('draftSaved')}</span>
          </div>
        </div>
        <CharacterStage className="stage-canvas" character={character} assets={app.persistence.assets} demo={demo} emote={emote} redraw={redraw} showDirection scaleMarks zoomable pivotOf={step === 'body' ? shownPart : undefined} />
        <div className="editor-bottom stack center">
          <Segmented<StageDemo>
            value={demo}
            onChange={setDemo}
            options={[
              { value: 'idle', label: t('state_idle') },
              { value: 'walk', label: t('state_walk') },
              { value: 'run', label: t('state_run') },
            ]}
          />
          {step === 'body' ? (
            <div className="row">
              <Button variant="ghost" onClick={() => app.cancelMatiaEditor(props.intent)}>
                {t('cancel')}
              </Button>
              <Button variant="primary" size="big" onClick={() => setStep('character')}>
                {t('nextCharacter')}
              </Button>
            </div>
          ) : (
            <div className="stack-sm center">
              <div className="row">
                <Button variant="ghost" onClick={() => setStep('body')}>
                  {t('back')}
                </Button>
                <Button variant="primary" size="big" disabled={busy || !character.name.trim()} onClick={() => void app.finishMatia({ ...character, name: character.name.trim() }, props.intent)}>
                  {t('saveMatia')}
                </Button>
              </div>
              <span className="tiny muted">{t('saveMatiaHint')}</span>
              <button type="button" className="link-btn tiny" onClick={() => void app.downloadMatia({ ...character, name: character.name.trim() || character.name })}>
                {t('downloadMatia')}
              </button>
            </div>
          )}
        </div>
      </main>

      <aside className="editor-panel editor-right card float-in">
        <div className="sk-scroll">
          <ProportionsPanel character={character} update={update} />
        </div>
      </aside>
    </div>
  );
}

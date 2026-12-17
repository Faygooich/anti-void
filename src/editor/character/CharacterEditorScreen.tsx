import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { Intent } from '../../app/AppController';
import { NAME_MAX_LENGTH } from '../../config/character';
import { useI18n, type MessageKey } from '../../i18n';
import type { EditorState } from '../../storage/Persistence';
import type { BodyPartId, CharacterData, EmoteId } from '../../types/character';
import { BODY_PART_IDS } from '../../types/character';
import { useStore } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { Button, Segmented } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { nowIso } from '../../utils/timing';
import { CharacterStage, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, type StageDemo } from './CharacterStage';
import { PartPanel, type CharacterUpdate } from './PartPanel';
import { KolpakPanel } from './KolpakPanel';
import { kolpakFitted } from '../../model/kolpak';
import { resolveProfile } from '../../model/profiles';
import { seasonStore } from '../../app/season';
import { locked } from './ProportionsPanel';
import { LayerList, type EditorPick } from './LayerList';
import { WholePanel, type WholeTab } from './WholePanel';
import { PartMotion } from './PartMotion';

/** A little Матия drawn in lines: the row of the whole Матия in the list. */
function WholeGlyph() {
  return (
    <svg viewBox="0 0 24 32" width="22" height="30" fill="#fff" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
      <rect x="4.2" y="14" width="2.4" height="9" rx="1.2" transform="rotate(12 5.4 14)" />
      <rect x="17.4" y="14" width="2.4" height="9" rx="1.2" transform="rotate(-12 18.6 14)" />
      <rect x="9" y="22.5" width="2.6" height="8.5" rx="1.3" />
      <rect x="12.4" y="22.5" width="2.6" height="8.5" rx="1.3" />
      <rect x="7.6" y="12.5" width="8.8" height="12" rx="3.6" />
      <ellipse cx="12" cy="7.2" rx="5.6" ry="5.4" />
    </svg>
  );
}

const pickOf = (saved: string | undefined): EditorPick => (saved === 'whole' || BODY_PART_IDS.includes(saved as BodyPartId) ? (saved as EditorPick) : 'head');

/**
 * The Матия editor: the parts as a list of layers on the left (and «Матия Целиком» over them), the
 * live Матия in the middle, the card of what is picked on the right. Every change autosaves the
 * draft (debounced in Persistence).
 */
export function CharacterEditorScreen(props: { intent: Intent; initial: CharacterData; editorState: EditorState | null }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const busy = useStore(app.busy);
  const [character, setCharacter] = useState(props.initial);
  const [pick, setPick] = useState<EditorPick>(pickOf(props.editorState?.selectedPart));
  const [partTab, setPartTab] = useState<'picture' | 'motion'>('picture');
  const [tab, setTab] = useState<WholeTab>(props.editorState?.step === 'character' ? 'character' : 'proportions');
  const [demo, setDemo] = useState<StageDemo>('idle');
  const [emote, setEmote] = useState<{ id: EmoteId; nonce: number } | null>(null);
  /** «Проиграть» under «Контур»: a new number plays it again. */
  const [redraw, setRedraw] = useState(0);
  const [saved, setSaved] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [zoomTo, setZoomTo] = useState<{ z: number; n: number } | undefined>(undefined);

  const update = useCallback<CharacterUpdate>((fn) => setCharacter((c) => ({ ...fn(c), modifiedAt: nowIso() })), []);

  useEffect(() => {
    app.saveDraft(character, { step: pick === 'whole' && tab === 'character' ? 'character' : 'body', selectedPart: pick, intent: props.intent });
  }, [app, character, pick, tab, props.intent]);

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
  // The New Year колпак (model/kolpak.ts): its own row over the head, only on a Матия that has it and until 5.01.
  const season = useStore(seasonStore);
  const withKolpak = kolpakFitted(character) && season.photo;
  const shown: EditorPick = pick === 'kolpak' && !withKolpak ? 'head' : pick;
  const part = shown === 'whole' ? null : shown;
  const open = !!character.unlocked;
  const zoomBy = (f: number) => setZoomTo({ z: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * f)), n: Math.random() });
  const name = character.name.trim();

  return (
    <div className="med">
      <header className="med-top">
        <Button variant="ghost" onClick={() => app.cancelMatiaEditor(props.intent)}>
          <Icon name="left" />
          {t('myMatias')}
        </Button>
        <input
          className="input med-name"
          aria-label={t('name')}
          value={character.name}
          maxLength={NAME_MAX_LENGTH}
          placeholder={t('namePlaceholder')}
          onChange={(e) => {
            const v = e.target.value;
            update((c) => ({ ...c, name: v }));
          }}
        />
        <div className="row med-top-end">
          <span className={`tiny muted saved-hint ${saved ? 'on' : ''}`}>{t('draftSaved')}</span>
          <Button size="sm" variant="ghost" title={t('downloadMatia')} aria-label={t('downloadMatia')} onClick={() => void app.downloadMatia({ ...character, name: name || character.name })}>
            <Icon name="down" />
          </Button>
          <Button variant="primary" disabled={busy || !name} onClick={() => void app.finishMatia({ ...character, name }, props.intent)}>
            {t('saveMatia')}
          </Button>
          <InfoTip id="medSave" title={t('saveMatia')} />
        </div>
      </header>

      <aside className="med-left card float-in">
        <div className="sk-scroll">
          <LayerList character={character} update={update} assets={app.persistence.assets} pick={shown} onPick={setPick} kolpak={withKolpak} whole={<WholeGlyph />} />
        </div>
      </aside>

      <main className="med-center">
        <div className="row med-charbar">
          <span className="muted">{t('med_character')}</span>
          <button
            type="button"
            className="part-pill"
            aria-pressed="true"
            onClick={() => {
              setPick('whole');
              setTab('character');
            }}
          >
            {resolveProfile(character).name[lang]} ▾
          </button>
          <span className="grow" />
          <Button size="sm" aria-pressed={open} title={open ? t('lockLimits') : t('unlockLimits')} onClick={() => update((c) => (c.unlocked ? locked(c) : { ...c, unlocked: true }))}>
            <Icon name={open ? 'unlock' : 'lock'} />
            {open ? t('med_noLimits') : t('med_limits')}
          </Button>
        </div>
        <div className="med-stage">
          <CharacterStage
            className="stage-canvas"
            character={character}
            assets={app.persistence.assets}
            demo={demo}
            emote={emote}
            redraw={redraw}
            showDirection
            scaleMarks
            zoomable
            zoomTo={zoomTo}
            onZoom={setZoom}
            focusOf={part ?? undefined}
            pivotOf={part ?? undefined}
          />
          <div className="row med-zoom">
            <InfoTip id="medStage" title={t('med_stage')} />
            <Button size="sm" aria-label={t('med_zoomOut')} title={t('med_zoomOut')} disabled={zoom <= ZOOM_MIN + 0.001} onClick={() => zoomBy(1 / ZOOM_STEP)}>
              −
            </Button>
            <span className="tiny med-zoom-pct">{Math.round(zoom * 100)}%</span>
            <Button size="sm" aria-label={t('med_zoomIn')} title={t('med_zoomIn')} disabled={zoom >= ZOOM_MAX - 0.001} onClick={() => zoomBy(ZOOM_STEP)}>
              +
            </Button>
          </div>
          <div className="med-drive">
            <Segmented<StageDemo>
              value={demo}
              onChange={setDemo}
              options={[
                { value: 'idle', label: t('med_stand') },
                { value: 'walk', label: t('med_walk') },
                { value: 'run', label: t('med_run') },
                { value: 'jump', label: t('med_jump') },
              ]}
            />
          </div>
        </div>
      </main>

      <aside className="med-right card float-in">
        <div className="sk-scroll">
          {shown === 'whole' ? (
            <WholePanel character={character} update={update} assets={app.persistence.assets} tab={tab} onTab={setTab} onEmote={playEmote} onRedraw={() => setRedraw((n) => n + 1)} />
          ) : shown === 'kolpak' ? (
            <div className="stack">
              <h2 className="h2">{t('part_kolpak')}</h2>
              <KolpakPanel character={character} update={update} assets={app.persistence.assets} />
            </div>
          ) : (
            <div className="stack">
              <h2 className="h2">{t(`part_${shown}` as MessageKey)}</h2>
              <div className="row med-part-tabs">
                <Segmented<'picture' | 'motion'>
                  value={partTab}
                  onChange={setPartTab}
                  options={[
                    { value: 'picture', label: t('med_picture') },
                    { value: 'motion', label: t('med_motion') },
                  ]}
                />
                {partTab === 'motion' && <InfoTip id="medMotion" title={t('med_motion')} />}
              </div>
              {partTab === 'picture' ? (
                <PartPanel key={shown} character={character} partId={shown} update={update} assets={app.persistence.assets} />
              ) : (
                <PartMotion key={shown} character={character} partId={shown} update={update} />
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

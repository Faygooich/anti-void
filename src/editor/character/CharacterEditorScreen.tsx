import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { Intent } from '../../app/AppController';
import { NAME_MAX_LENGTH } from '../../config/character';
import { useI18n, type MessageKey } from '../../i18n';
import type { EditorState } from '../../storage/Persistence';
import type { BodyPartId, CharacterData, EmoteId } from '../../types/character';
import { BODY_PART_IDS, EXTRA_NAME_MAX } from '../../types/character';
import { usePhonePortrait, useStore } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { Button, Segmented, TextField } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { nowIso } from '../../utils/timing';
import { CharacterStage, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, type StageDemo } from './CharacterStage';
import { PartPanel, type CharacterUpdate } from './PartPanel';
import { KolpakPanel } from './KolpakPanel';
import { kolpakFitted } from '../../model/kolpak';
import { seasonStore } from '../../app/season';
import { locked } from './ProportionsPanel';
import { LayerList, PartChips, type EditorPick } from './LayerList';
import { shownMotionPart, tabIn, WholePanel, type WholeGroup, type WholeTab } from './WholePanel';
import { TemperPage } from './TemperPage';
import { extraOf, isExtraKey, type PartKey } from './extraParts';

const pickOf = (saved: string | undefined): EditorPick => (saved === 'whole' || saved === 'anim' || BODY_PART_IDS.includes(saved as BodyPartId) || (saved && isExtraKey(saved)) ? (saved as EditorPick) : 'head');

/**
 * The Матия editor: the parts as a list of layers on the left (and «Настройки Матии» over them), the
 * live Матия in the middle, the card of what is picked on the right. Every change autosaves the
 * draft (debounced in Persistence).
 */
export function CharacterEditorScreen(props: { intent: Intent; initial: CharacterData; editorState: EditorState | null }) {
  const app = useApp();
  const { t } = useI18n();
  const busy = useStore(app.busy);
  const [character, setCharacter] = useState(props.initial);
  // A draft left on the temperament (step «character») opens on «Анимации».
  const [pick, setPick] = useState<EditorPick>(() => {
    const p = pickOf(props.editorState?.selectedPart);
    return p === 'whole' && props.editorState?.step === 'character' ? 'anim' : p;
  });
  // A phone standing up (board F1): the stage on top, a strip of chips, the card as a sheet under it.
  const phone = usePhonePortrait();
  const [allParts, setAllParts] = useState(false);
  const [sheetUp, setSheetUp] = useState(false);
  /** The part picked in «Анимации» → «Части». */
  const [motionPart, setMotionPart] = useState<PartKey>('head');
  /** The tab last picked in «Настройки Матии» and in «Анимации». */
  const [tabs, setTabs] = useState<Record<WholeGroup, WholeTab>>({ whole: 'proportions', anim: 'character' });
  const [demo, setDemo] = useState<StageDemo>('idle');
  const [emote, setEmote] = useState<{ id: EmoteId; nonce: number } | null>(null);
  /** «Проиграть» under «Контур»: a new number plays it again. */
  const [redraw, setRedraw] = useState(0);
  const [saved, setSaved] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [zoomTo, setZoomTo] = useState<{ z: number; n: number } | undefined>(undefined);
  /** «Темпераменты» open over the editor, on this temperament ('new': with a new one); null = closed. */
  const [tempers, setTempers] = useState<string | null>(null);

  const update = useCallback<CharacterUpdate>((fn) => setCharacter((c) => ({ ...fn(c), modifiedAt: nowIso() })), []);

  useEffect(() => {
    app.saveDraft(character, { step: pick === 'anim' ? 'character' : 'body', selectedPart: pick, intent: props.intent });
  }, [app, character, pick, props.intent]);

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
  // A deleted own part, or the колпак out of season: the head instead.
  const shown: EditorPick = (pick === 'kolpak' && !withKolpak) || (isExtraKey(pick) && !extraOf(character, pick)) ? 'head' : pick;
  const extra = isExtraKey(shown) ? extraOf(character, shown) : undefined;
  const [sureDelete, setSureDelete] = useState(false);
  useEffect(() => setSureDelete(false), [shown]);
  const deleteExtra = (id: string) => {
    update((c) => ({ ...c, extras: c.extras?.filter((x) => x.id !== id) }));
    setPick('whole');
  };
  const part = shown === 'whole' || shown === 'anim' ? null : shown;
  // On «Анимации» → «Части» the stage marks the part whose motion is shown.
  const stagePart = part ?? (shown === 'anim' && tabIn('anim', tabs.anim) === 'parts' ? shownMotionPart(character, motionPart) : undefined);
  const open = !!character.unlocked;
  const zoomBy = (f: number) => setZoomTo({ z: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * f)), n: Math.random() });
  const name = character.name.trim();

  if (tempers !== null)
    return (
      <TemperPage
        character={character}
        first={tempers}
        onBack={() => setTempers(null)}
        onWear={(profileId, own) => {
          update((c) => ({ ...c, profileId, customProfile: own ?? c.customProfile }));
          setTempers(null);
        }}
      />
    );

  return (
    <div className={`med${phone ? ' med-phone' : ''}${phone && sheetUp ? ' sheet-up' : ''}`}>
      <header className="med-top">
        {phone ? (
          <Button size="sm" className="btn-icon med-round" title={t('myMatias')} aria-label={t('myMatias')} onClick={() => app.cancelMatiaEditor(props.intent)}>
            <Icon name="left" size={18} />
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => app.cancelMatiaEditor(props.intent)}>
            <Icon name="left" />
            {t('myMatias')}
          </Button>
        )}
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
          {phone ? (
            <Button size="sm" variant="primary" className="btn-icon med-round" title={t('saveMatia')} aria-label={t('saveMatia')} disabled={busy || !name} onClick={() => void app.finishMatia({ ...character, name }, props.intent)}>
              <Icon name="check" size={18} />
            </Button>
          ) : (
            <>
              <Button variant="primary" disabled={busy || !name} onClick={() => void app.finishMatia({ ...character, name }, props.intent)}>
                {t('saveMatia')}
              </Button>
              <InfoTip id="medSave" title={t('saveMatia')} />
            </>
          )}
        </div>
      </header>

      {!phone && (
        <aside className="med-left card float-in">
          <div className="sk-scroll">
            <LayerList character={character} update={update} assets={app.persistence.assets} pick={shown} onPick={setPick} kolpak={withKolpak} />
          </div>
        </aside>
      )}

      <main className="med-center">
        <div className="row med-charbar">
          <span className="grow" />
          <InfoTip id="medLimits" title={open ? t('med_noLimits') : t('med_limits')} />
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
            focusOf={stagePart}
            pivotOf={stagePart}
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

      {phone && <PartChips character={character} assets={app.persistence.assets} pick={shown} onPick={setPick} kolpak={withKolpak} onAll={() => setAllParts(true)} />}

      <aside className="med-right card float-in">
        {phone && (
          <button type="button" className="med-handle" aria-expanded={sheetUp} aria-label={sheetUp ? t('med_sheetDown') : t('med_sheetUp')} title={sheetUp ? t('med_sheetDown') : t('med_sheetUp')} onClick={() => setSheetUp((v) => !v)}>
            <span />
          </button>
        )}
        <div className="sk-scroll">
          {shown === 'whole' || shown === 'anim' ? (
            <WholePanel group={shown} character={character} update={update} assets={app.persistence.assets} tab={tabs[shown]} onTab={(k) => setTabs((x) => ({ ...x, [shown]: k }))} onEmote={playEmote} onRedraw={() => setRedraw((n) => n + 1)} onTempers={setTempers} motionPart={motionPart} onMotionPart={setMotionPart} onState={setDemo} />
          ) : shown === 'kolpak' ? (
            <div className="stack">
              <h2 className="h2">{t('part_kolpak')}</h2>
              <KolpakPanel character={character} update={update} assets={app.persistence.assets} />
            </div>
          ) : (
            <div className="stack">
              {extra ? (
                <>
                  <div className="row">
                    <h2 className="h2 grow med-part-title">{extra.name || t('med_ownPart')}</h2>
                    {!sureDelete && (
                      <Button size="sm" variant="ghost" onClick={() => setSureDelete(true)}>
                        <Icon name="trash" size={14} />
                        {t('med_deletePart')}
                      </Button>
                    )}
                  </div>
                  {sureDelete && (
                    <div className="row-wrap med-sure">
                      <span className="small grow">{t('med_deleteSure', { name: extra.name || t('med_ownPart') })}</span>
                      <Button size="sm" variant="primary" onClick={() => deleteExtra(extra.id)}>
                        {t('med_deleteYes')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setSureDelete(false)}>
                        {t('cancel')}
                      </Button>
                    </div>
                  )}
                  <TextField
                    label={t('med_partName')}
                    value={extra.name}
                    maxLength={EXTRA_NAME_MAX}
                    placeholder={t('med_ownPart')}
                    onChange={(v) => update((c) => ({ ...c, extras: c.extras?.map((x) => (x.id === extra.id ? { ...x, name: v } : x)) }))}
                  />
                </>
              ) : (
                <h2 className="h2">{t(`part_${shown}` as MessageKey)}</h2>
              )}
              <PartPanel key={shown} character={character} partId={shown} update={update} assets={app.persistence.assets} />
            </div>
          )}
        </div>
      </aside>
      {phone && allParts && (
        <div className="med-sheet-backdrop" onClick={() => setAllParts(false)}>
          <div className="med-all card float-in" role="dialog" aria-label={t('med_parts')} onClick={(e) => e.stopPropagation()}>
            <button type="button" className="med-handle" aria-label={t('close')} title={t('close')} onClick={() => setAllParts(false)}>
              <span />
            </button>
            <div className="sk-scroll">
              <LayerList
                partsOnly
                character={character}
                update={update}
                assets={app.persistence.assets}
                pick={shown}
                onPick={(p) => {
                  setPick(p);
                  setAllParts(false);
                }}
                kolpak={withKolpak}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

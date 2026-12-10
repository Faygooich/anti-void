import { phoneLand } from '../../game/input/touch';
import { useContext, useEffect, useState } from 'react';
import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { plainWindowLook, WINDOW_FONT_FIELDS, type WindowFontField, type WindowLook } from '../../model/look';
import type { PromptView } from '../../network/protocol';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import type { MenuButton } from '../../types/interaction';
import { useStore } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { ColorField, ColorsControls, FontList, PanelControls } from '../../ui/looks/LookControls';
import { Button, Segmented, Toggle } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { Dialog } from '../../ui/primitives/Dialog';
import { PromptPreview } from '../../ui/screens/game/PromptPanel';
import { AchievementCardView } from '../../ui/screens/game/RoomCards';
import type { Achievement } from '../../types/subspace';
import { Store } from '../../utils/emitter';
import { useLookEditing } from '../useLookEditing';
import { EditorGameContext } from './VarsUI';

/**
 * Whose look the window sets: the room's, one step's own (shown with that step's own words), or one
 * achievement's own card (none: it wears the room's).
 */
type Target =
  | { kind: 'room' }
  | { kind: 'step'; look: WindowLook; sample: PromptView; onSave(look: WindowLook): void }
  | { kind: 'achievement'; achievement: Achievement; onSave(look: WindowLook | undefined): void };

/** The «Вид окон» window is open, for this. */
export const windowLookDialog = new Store<Target | null>(null);

// No «Фон»: a window is one of the look's panels, as a profile's block is, not its background.
const TABS = ['colors', 'panels', 'fonts'] as const;
type Tab = (typeof TABS)[number];

/** The room's window look, kept up to date. */
export function useRoomWindowLook(game: GameSession): WindowLook | null {
  const state = game.session.client.state;
  const [look, setLook] = useState(() => state.subspace.windowLook ?? null);
  useEffect(() => {
    const sync = () => setLook(state.subspace.windowLook ?? null);
    const a = state.events.on('op', sync);
    const b = state.events.on('reset', sync);
    return () => {
      a();
      b();
    };
  }, [state]);
  return look;
}

/**
 * How the rules' windows look in this room («Показать меню», «Спросить игрока»), set up like a
 * profile: a live window on top, the background, colours, panels and fonts under it. A step with
 * its own look opens the same window for just that step.
 */
export function WindowLookDialog(props: { game: GameSession; assets: AssetStore; character: CharacterData }) {
  const { t } = useI18n();
  const phone = useStore(phoneLand);
  const target = useStore(windowLookDialog);
  const room = useRoomWindowLook(props.game);
  const editing = useLookEditing(props.assets);
  const [draft, setDraft] = useState<WindowLook | null>(null);
  const [tab, setTab] = useState<Tab>('colors');
  const [fontField, setFontField] = useState<WindowFontField>('title');
  useEffect(() => {
    const roomLook = props.game.session.client.state.subspace.windowLook ?? null;
    setDraft(target?.kind === 'step' ? target.look : target?.kind === 'achievement' ? (target.achievement.look ?? null) : roomLook);
    setTab('colors');
  }, [target, props.game]);
  const close = () => windowLookDialog.set(null);
  const save = () => {
    if (target?.kind === 'step') {
      if (draft) target.onSave(draft);
    } else if (target?.kind === 'achievement') target.onSave(draft ?? undefined);
    else props.game.session.client.setWindowLook(draft);
    close();
  };
  const sample: PromptView = target?.kind === 'step' ? target.sample : sampleMenu(t);
  const achievement: Achievement = target?.kind === 'achievement' ? target.achievement : { id: 'preview', name: t('wlSampleAch'), description: t('wlSampleAchText'), image: null };
  const words = { profileFontUploadHint: t('signFontUploadHint') };
  const dirty = target?.kind === 'step' ? draft !== target.look : target?.kind === 'achievement' ? draft !== (target.achievement.look ?? null) : draft !== room;
  // What the card shows: an achievement without its own look wears the room's.
  const cardLook = target?.kind === 'achievement' ? (draft ?? room) : draft;
  // The answer's colour where a question can wear this look: the room's windows, or a «Спросить игрока» step.
  const asks = target?.kind === 'room' || (target?.kind === 'step' && target.sample.kind === 'ask');
  return (
    <Dialog open={!!target} onClose={close} label={t('wlWindow')} width={640} phone="tall">
      <div className={phone ? 'stack scroll wl-dialog' : 'stack wl-dialog'}>
        <div className="row">
          <h2 className="h2 grow field-label">
            {target?.kind === 'step' ? t('wlStepWindow') : target?.kind === 'achievement' ? t('wlAchWindow') : t('wlWindow')}
            <InfoTip id="windowLook" />
          </h2>
          <Button variant="ghost" className="btn-icon" aria-label={t('close')} onClick={close}>
            <Icon name="close" />
          </Button>
        </div>
        {target?.kind === 'room' && <span className="small muted ph-hint">{t('wlHint')}</span>}
        <div className="wl-stage">
          {target?.kind !== 'achievement' && <PromptPreview prompt={{ ...sample, ...(draft ? { look: draft } : {}) }} assets={props.assets} character={props.character} />}
          {target?.kind !== 'step' && <AchievementCardView achievement={{ ...achievement, ...(cardLook ? { look: cardLook } : { look: undefined }) }} assets={props.assets} still />}
        </div>
        {target?.kind === 'achievement' && (
          <Toggle label={t('wlAchOwn')} checked={!!draft} onChange={(on) => setDraft(on ? structuredClone(room ?? plainWindowLook()) : null)} />
        )}
        {target?.kind === 'achievement' && !draft ? (
          <span className="small muted">{t('wlAchRoomLook')}</span>
        ) : !draft ? (
          <div className="row">
            <span className="small muted grow">{t('wlGameLook')}</span>
            <Button size="sm" variant="primary" onClick={() => setDraft(plainWindowLook())}>
              {t('wlCustomize')}
            </Button>
          </div>
        ) : (
          <>
            <Segmented<Tab> value={tab} onChange={setTab} options={TABS.map((value) => ({ value, label: t(`wlTab_${value}`) }))} />
            <div className="wl-controls scroll">
              {tab === 'colors' && (
                <div className="stack-sm">
                  <ColorsControls bare look={draft} onChange={(l: WindowLook) => setDraft(l)} editing={editing} />
                  {asks && (
                    <div className="row-wrap">
                      <ColorField label={t('wlAnswerColor')} value={draft.answerColor} fallback={draft.colors.text ?? '#2c2a27'} onChange={(v) => setDraft({ ...draft, answerColor: v })} />
                    </div>
                  )}
                </div>
              )}
              {tab === 'panels' && <PanelControls bare look={draft} onChange={(l: WindowLook) => setDraft(l)} editing={editing} />}
              {tab === 'fonts' && (
                <div className="stack-sm">
                  <Segmented<WindowFontField> value={fontField} onChange={setFontField} options={WINDOW_FONT_FIELDS.map((value) => ({ value, label: t(`wlFont_${value}`) }))} />
                  <FontList
                    value={draft.fonts[fontField]}
                    defaultLabel={t(fontField === 'title' ? 'wlFontDefaultTitle' : 'wlFontDefault')}
                    defaultStack={fontField === 'title' ? 'var(--font-heading)' : undefined}
                    uploadHint={words.profileFontUploadHint}
                    editing={editing}
                    onChange={(ref) => setDraft({ ...draft, fonts: { ...draft.fonts, [fontField]: ref } })}
                  />
                </div>
              )}
            </div>
          </>
        )}
        <div className="row">
          {target?.kind === 'room' && draft && (
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t('wlReset')}
            </Button>
          )}
          <span className="grow" />
          <Button size="sm" variant="ghost" onClick={close}>
            {t('cancel')}
          </Button>
          <Button size="sm" variant="primary" disabled={!dirty} onClick={save}>
            {t('save')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function sampleMenu(t: ReturnType<typeof useI18n>['t']): Extract<PromptView, { kind: 'menu' }> {
  return {
    id: 'preview',
    kind: 'menu',
    title: t('wlSampleTitle'),
    text: t('wlSampleText'),
    buttons: [
      { label: t('wlSampleA'), price: '3', image: null },
      { label: t('wlSampleB'), price: '2', image: null },
      { label: t('wlSampleC'), price: '', image: null },
    ],
  };
}

/** A step's window as the window-look preview shows it: its own words, or the sample's where it has none. */
function stepSample(value: { title?: string; text?: string; buttons?: MenuButton[] }, t: ReturnType<typeof useI18n>['t']): PromptView {
  if (!value.buttons) return { id: 'preview', kind: 'ask', text: value.text || t('wlSampleAsk') };
  const base = sampleMenu(t);
  return {
    ...base,
    title: value.title || base.title,
    text: value.text || base.text,
    buttons: value.buttons.some((b) => b.label) ? value.buttons.map((b) => ({ label: b.label, price: b.price, image: b.image })) : base.buttons,
  };
}

/**
 * «Свой вид окна» of a step: off, the room's look; on, the step's own, set up in the same window as
 * the room's (it starts as a copy of the room's).
 */
export function WindowLookField(props: { label: string; value: WindowLook | undefined; step: { title?: string; text?: string; buttons?: MenuButton[] }; onChange(look: WindowLook | undefined): void }) {
  const { t } = useI18n();
  const game = useContext(EditorGameContext);
  const open = (look: WindowLook) => windowLookDialog.set({ kind: 'step', look, sample: stepSample(props.step, t), onSave: props.onChange });
  return (
    <div className="stack-sm">
      <Toggle
        label={props.label}
        checked={!!props.value}
        onChange={(on) => {
          if (!on) return props.onChange(undefined);
          const look = structuredClone(game?.session.client.state.subspace.windowLook ?? plainWindowLook());
          props.onChange(look);
          open(look);
        }}
      />
      {props.value && (
        <div>
          <Button size="sm" onClick={() => open(props.value!)}>
            <Icon name="palette" /> {t('wlConfigure')}
          </Button>
        </div>
      )}
    </div>
  );
}

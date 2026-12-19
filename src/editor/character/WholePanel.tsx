import { useEffect } from 'react';
import { useApp } from '../../app/App';
import { TEMPER_LIBRARY_MAX } from '../../config/character';
import { Icon } from '../../ui/icons';
import { pressKeys } from '../../ui/screens/menuKit';
import { useI18n, type MessageKey } from '../../i18n';
import { ExtraMotion } from './ExtraMotion';
import { extraOf, isExtraKey, partOf, type PartKey } from './extraParts';
import { allPartKeys, layerOrder } from './LayerList';
import { PartMotion } from './PartMotion';
import { EMOTE_NAMES } from '../../model/emotes';
import { pickableProfiles, resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData, EmoteId, MotionPart } from '../../types/character';
import { useStore } from '../../ui/hooks';
import { Button } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { ParticleSlots } from './ParticleSlots';
import type { CharacterUpdate } from './PartPanel';
import { ProportionsPanel } from './ProportionsPanel';
import { RedrawSettings } from './RedrawSettings';

export const WHOLE_TABS = ['proportions', 'contour', 'character', 'particles', 'parts'] as const;
export type WholeTab = (typeof WHOLE_TABS)[number];

/**
 * The two cards over the parts: «Настройки Матии» (how she looks as a whole) and «Анимации» (how she
 * moves: the temperament with its emotes, the particles), a step of its own, so it is not missed.
 */
export type WholeGroup = 'whole' | 'anim';
export const GROUP_TABS: Record<WholeGroup, readonly WholeTab[]> = { whole: ['proportions', 'contour'], anim: ['character', 'particles', 'parts'] };
/** The parts whose motion «Анимации» → «Части» lists: the shown ones, front first as in the list. */
export const motionKeys = (c: CharacterData): PartKey[] => layerOrder(c, allPartKeys(c)).filter((k) => !!partOf(c, k)?.enabled);
/** The part «Части» shows: the one picked, or the first shown one when it is hidden or gone. */
export const shownMotionPart = (c: CharacterData, k: PartKey): PartKey | undefined => {
  const keys = motionKeys(c);
  return keys.includes(k) ? k : keys[0];
};

/** The tab shown in a group: the one picked last when it is of this group, else the group's first. */
export const tabIn = (group: WholeGroup, tab: WholeTab): WholeTab => (GROUP_TABS[group].includes(tab) ? tab : GROUP_TABS[group][0]!);

/**
 * The card of «Настройки Матии» or «Анимации»: what is not about one part. Its sections are pills on
 * top, one shown at a time.
 */
export function WholePanel(props: {
  group: WholeGroup;
  character: CharacterData;
  update: CharacterUpdate;
  assets: AssetStore;
  tab: WholeTab;
  onTab(t: WholeTab): void;
  onEmote(id: EmoteId): void;
  onRedraw(): void;
  /** Opens «Темпераменты» on this one ('new': with a new one made). */
  onTempers(first: string): void;
  /** The part whose motion «Части» shows (one that may be hidden or gone: the first shown one instead). */
  motionPart: PartKey;
  onMotionPart(k: PartKey): void;
  /** A state of «Части» opened or turned: the stage does it (stands, walks, runs, jumps). */
  onState?(state: MotionPart): void;
}) {
  const { t, lang } = useI18n();
  const app = useApp();
  const backend = useStore(app.backend);
  const library = useStore(app.tempers);
  const shownTab = tabIn(props.group, props.tab);
  useEffect(() => {
    if (!library && shownTab === 'character') void app.loadTempers();
  }, [app, library, shownTab]);
  const { character, update } = props;
  const tab = shownTab;
  const label: Record<WholeTab, string> = {
    proportions: t('proportions'),
    character: t('med_character'),
    particles: t('particles'),
    contour: t('med_contour'),
    parts: t('med_animParts'),
  };
  const moving = motionKeys(character);
  const mp = shownMotionPart(character, props.motionPart);
  // Admin-only temperaments are listed for admins only (rooms enforce it too).
  const profiles = pickableProfiles(backend?.account.role === 'admin');
  const active = resolveProfile(character);
  // Her own temperament is hers even before she is saved into the library.
  const worn = character.customProfile && character.customProfile.id === character.profileId ? character.customProfile : null;
  const own = worn ? [worn, ...(library ?? []).filter((p) => p.id !== worn.id)] : (library ?? []);
  // The picked temperament's emotes, right under its card: they come with it, no tab of their own.
  const keys = (
    <div className="med-keys med-card-keys" aria-label={t('emotes')}>
      <span className="tiny muted med-card-keys-head">
        {t('emotes')}
        <InfoTip id="emotes" title={t('emotes')} />
      </span>
      {active.emotes.map((e, i) => (
        <Button key={e} size="sm" onClick={() => props.onEmote(e)}>
          <span className="kbd">{(i + 1) % 10}</span>
          {EMOTE_NAMES[e][lang]}
        </Button>
      ))}
      {!active.emotes.length && <span className="small muted">{t('tp_noEmotes')}</span>}
    </div>
  );
  return (
    <div className="stack">
      {props.group === 'anim' ? (
        <div className="stack-sm">
          <h2 className="h2">{t('med_anim')}</h2>
          <span className="small med-anim-hint">{t('med_animHint')}</span>
        </div>
      ) : (
        <h2 className="h2">{t('med_whole')}</h2>
      )}
      <div className="part-list" role="tablist">
        {GROUP_TABS[props.group].map((k) => (
          <button key={k} type="button" role="tab" className="part-pill" aria-pressed={tab === k} aria-selected={tab === k} onClick={() => props.onTab(k)}>
            {label[k]}
          </button>
        ))}
        {tab === 'character' && <InfoTip id={['characterHint']} title={t('med_character')} />}
        {tab === 'parts' && <InfoTip id="medMotion" title={t('med_motion')} />}
      </div>
      {tab === 'proportions' && <ProportionsPanel character={character} update={update} />}
      {tab === 'character' && (
        <div className="stack-sm stagger">
          <span className="h3">{t('tp_mine')}</span>
          {own.map((p) => (
            <div key={p.id} className="stack-sm">
              <div className="row med-own-temper">
                <button type="button" className="profile-card grow" aria-pressed={p.id === active.id} onClick={() => update((c) => ({ ...c, profileId: p.id, customProfile: p }))}>
                  <strong>{p.name[lang] || t('tp_noName')}</strong>
                </button>
                <Button size="sm" variant="ghost" className="btn-icon" title={t('tp_edit', { name: p.name[lang] || t('tp_noName') })} aria-label={t('tp_edit', { name: p.name[lang] || t('tp_noName') })} onClick={() => props.onTempers(p.id)}>
                  <Icon name="edit" size={16} />
                </Button>
              </div>
              {p.id === active.id && keys}
            </div>
          ))}
          {own.length < TEMPER_LIBRARY_MAX ? (
            <div className="world-row sub-row sub-new" role="button" tabIndex={0} onClick={() => props.onTempers('new')} onKeyDown={pressKeys(() => props.onTempers('new'))}>
              <span className="world-icon sub-row-sign">
                <Icon name="plus" size={18} />
              </span>
              <strong className="grow">{t('tp_newName')}</strong>
              <span className="tiny muted">{t('tp_count', { n: own.length, max: TEMPER_LIBRARY_MAX })}</span>
            </div>
          ) : (
            <span className="tiny muted">{t('tp_full', { max: TEMPER_LIBRARY_MAX })}</span>
          )}
          <span className="h3 tp-presets-head">{t('tp_presets')}</span>
          {profiles.map((p) => (
            <div key={p.id} className="stack-sm">
              <button type="button" className="profile-card" aria-pressed={p.id === active.id} onClick={() => update((c) => ({ ...c, profileId: p.id }))}>
                <strong>{p.name[lang]}</strong>
                <span className="small muted">{p.description[lang]}</span>
              </button>
              {p.id === active.id && keys}
            </div>
          ))}
        </div>
      )}
      {tab === 'particles' && <ParticleSlots character={character} update={update} assets={props.assets} />}
      {tab === 'contour' && <RedrawSettings character={character} update={update} onPlay={props.onRedraw} />}
      {tab === 'parts' && (
        <div className="stack">
          <div className="part-list med-motion-parts" role="group" aria-label={t('med_animParts')}>
            {moving.map((k) => (
              <button key={k} type="button" className="part-pill" aria-pressed={k === mp} onClick={() => props.onMotionPart(k)}>
                {isExtraKey(k) ? extraOf(character, k)?.name || t('med_ownPart') : t(`part_${k}` as MessageKey)}
              </button>
            ))}
          </div>
          {mp && (isExtraKey(mp) ? <ExtraMotion key={mp} character={character} id={mp} update={update} /> : <PartMotion key={mp} character={character} partId={mp} update={update} onState={props.onState} />)}
        </div>
      )}
    </div>
  );
}

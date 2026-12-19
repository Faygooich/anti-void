import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { TEMPER_LIBRARY_MAX, TEMPER_NAME_MAX } from '../../config/character';
import { useI18n, type MessageKey } from '../../i18n';
import { EMOTE_NAMES } from '../../model/emotes';
import { isLoopEmote } from '../../game/character/emoteTable';
import { LoopTag } from '../../ui/primitives/LoopTag';
import { builtinProfile } from '../../model/profileParts';
import { pickableProfiles } from '../../model/profiles';
import type { AnimationProfile, BusyKind, CharacterData, EmoteId, ProfileParts } from '../../types/character';
import { BUSY_KINDS } from '../../types/character';
import { usePhonePortrait, useStore } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { Dropdown } from '../../ui/primitives/Dropdown';
import { Button, Segmented, TextField, Toggle } from '../../ui/primitives/controls';
import { pressKeys } from '../../ui/screens/menuKit';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { newId } from '../../utils/random';
import { CharacterStage, type StageDemo } from './CharacterStage';
import { EMOTE_SLOTS, TemperEmotes } from './TemperEmotes';

/** The rows of a temperament: which built-in each part of it comes from. «Занятия» are one row each. */
const MOVES = ['idle', 'walk', 'run', 'jump'] as const;
export const ROWS = [...MOVES, ...BUSY_KINDS, 'home'] as const;
type Row = (typeof ROWS)[number];
const isBusy = (row: Row): row is BusyKind => (BUSY_KINDS as readonly string[]).includes(row);

/** «Неусидчивость»: how often she makes a small gesture by herself while standing (a chance per second). */
const GESTURES = [
  { key: 'never', chance: 0 },
  { key: 'rare', chance: 0.03 },
  { key: 'sometimes', chance: 0.06 },
  { key: 'often', chance: 0.12 },
] as const;
type Gestures = (typeof GESTURES)[number]['key'];
const gesturesOf = (chance: number): Gestures => GESTURES.reduce((a, b) => (Math.abs(b.chance - chance) < Math.abs(a.chance - chance) ? b : a)).key;

/** Which built-in a row of an own temperament comes from (a missing part: the standing one's, then Спокойный). */
export function rowSource(p: AnimationProfile, row: Row): string {
  const own = p.parts?.[row]?.from;
  if (own && builtinProfile(own)) return own;
  // One of «Занятия» not set apart: all of them as the temperament had them before («activity»).
  const all = isBusy(row) ? p.parts?.activity?.from : undefined;
  if (all && builtinProfile(all)) return all;
  return builtinProfile(p.parts?.idle?.from)?.id ?? (builtinProfile(p.id)?.id ?? 'calm');
}

/** A new own temperament: everything as in `base` (Спокойный for «Новый»), every row taken from it. */
export function temperFrom(base: AnimationProfile, name: string): AnimationProfile {
  const from = { from: base.id };
  const parts: ProfileParts = { idle: from, walk: from, run: from, jump: from, activity: from, build: from, write: from, read: from, type: from, carry: from, home: from };
  return { ...base, id: newId('own_'), name: { ru: name, en: name }, description: { ru: '', en: '' }, parts, emotes: [...base.emotes], emoteSpeed: undefined };
}

/** «Новый темперамент», «Новый темперамент 2»...: a name no own one has yet. */
function freeName(base: string, taken: readonly AnimationProfile[]): string {
  const names = new Set(taken.map((t) => t.name.ru));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

/**
 * «Темпераменты» (board Н5): the player's own temperaments over the built-in ones on the left, the
 * picked one on the right, worn by the Матия from the editor on the big stage. An own one is changed
 * here (its rows, «Левша», gestures, emotes) and kept in the account's library as it changes;
 * «Надеть на ...» puts the picked one on her and goes back to the editor.
 */
export function TemperPage(props: { character: CharacterData; first: string | null; onWear(profileId: string, own: AnimationProfile | null): void; onBack(): void }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const backend = useStore(app.backend);
  const library = useStore(app.tempers);
  const matias = useStore(app.matias);
  const presets = pickableProfiles(backend?.account.role === 'admin');
  const { character } = props;
  // The Матия's own temperament counts as hers even before she is saved (the library may not have it).
  const worn = character.customProfile && character.customProfile.id === character.profileId ? character.customProfile : null;
  const own = useMemo(() => {
    const list = library ?? [];
    if (!worn) return list;
    return list.some((p) => p.id === worn.id) ? list.map((p) => (p.id === worn.id ? worn : p)) : [worn, ...list];
  }, [library, worn]);
  const [sel, setSelRaw] = useState<string>(props.first && props.first !== 'new' ? props.first : character.profileId);
  const [draft, setDraft] = useState<AnimationProfile | null>(null);
  const [demo, setDemoRaw] = useState<StageDemo>('walk');
  /** One of «Занятия» being tried on the stage (she stands for it). */
  const [busy, setBusy] = useState<BusyKind | null>(null);
  const setDemo = (d: StageDemo) => {
    setDemoRaw(d);
    setBusy(null);
  };
  const tryBusy = (k: BusyKind) => {
    if (busy === k) return setBusy(null);
    setDemoRaw('idle');
    setBusy(k);
  };
  const [emote, setEmote] = useState<{ id: EmoteId; nonce: number } | null>(null);
  const [emotesOpen, setEmotesOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const saveTimer = useRef(0);

  useEffect(() => {
    if (!library) void app.loadTempers();
  }, [app, library]);
  useEffect(() => {
    setSure(false);
    setEmotesOpen(false);
  }, [sel]);

  const mine = draft?.id === sel ? draft : own.find((p) => p.id === sel);
  const preset = mine ? undefined : (presets.find((p) => p.id === sel) ?? presets[0]!);
  const picked: AnimationProfile = mine ?? preset!;
  const preview: CharacterData = mine ? { ...character, profileId: mine.id, customProfile: mine } : { ...character, profileId: picked.id };
  const full = own.length >= TEMPER_LIBRARY_MAX;

  // Changes are kept a moment after they stop (a name typed letter by letter is one save).
  const flush = useRef<AnimationProfile | null>(null);
  const change = (fn: (p: AnimationProfile) => AnimationProfile) => {
    if (!mine) return;
    const next = fn(mine);
    setDraft(next);
    flush.current = next;
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      if (flush.current) void app.saveTemper(flush.current);
      flush.current = null;
    }, 500);
  };
  const save = () => {
    clearTimeout(saveTimer.current);
    if (flush.current) void app.saveTemper(flush.current);
    flush.current = null;
  };
  useEffect(
    () => () => {
      clearTimeout(saveTimer.current);
      if (flush.current) void app.saveTemper(flush.current);
    },
    [app],
  );
  // A phone standing up (board F3): the list is a page of its own, a pick opens the temperament.
  const phone = usePhonePortrait();
  const [view, setView] = useState<'list' | 'one'>(props.first ? 'one' : 'list');
  /** Another one picked: the changes to this one are kept at once. */
  const setSel = (id: string) => {
    save();
    setSelRaw(id);
    setView('one');
  };

  const create = (base: AnimationProfile) => {
    if (full) return;
    const name = mine || !preset || base.id === 'calm' ? freeName(t('tp_newName'), own) : freeName(`${base.name[lang]} (${t('tp_ownMark')})`, own);
    const fresh = temperFrom(base, name);
    void app.saveTemper(fresh);
    setDraft(fresh);
    setSel(fresh.id);
  };
  const remove = (id: string) => {
    void app.deleteTemper(id);
    setDraft(null);
    setSel(character.customProfile?.id === id ? 'calm' : character.profileId);
    setView('list');
  };
  // Opened by «+ Новый»: a new one is made as soon as the library is known (for the count).
  const made = useRef(false);
  useEffect(() => {
    if (props.first !== 'new' || made.current || !library) return;
    made.current = true;
    create(builtinProfile('calm')!);
  });
  const back = () => {
    save();
    // A temperament she wears that was changed here: she takes the change with her.
    if (worn && draft && draft.id === worn.id) props.onWear(draft.id, draft);
    else props.onBack();
  };

  const setRow = (row: Row, from: string) =>
    change((p) => {
      const src = builtinProfile(from);
      const parts: ProfileParts = { ...p.parts, [row]: { from } };
      // The standing part brings its small gestures along.
      return row === 'idle' ? { ...p, parts, idleGags: src?.idleGags } : { ...p, parts };
    });

  /** A row: its name, ▶ to try it (for «Занятия»), and the built-in it comes from. */
  const rowOf = (row: Row) => {
    const name = t(`tp_row_${row}` as MessageKey);
    return (
      <div key={row} className="tp-row">
        {isBusy(row) && (
          <Button size="sm" variant="ghost" className="btn-icon tp-try" aria-pressed={busy === row} title={t('tp_try', { name })} aria-label={t('tp_try', { name })} onClick={() => tryBusy(row)}>
            <Icon name="play" size={14} />
          </Button>
        )}
        <span className="tp-row-name">{name}</span>
        {mine ? <Dropdown<string> value={rowSource(mine, row)} options={options} aria-label={name} onChange={(v) => setRow(row, v)} /> : <strong>{picked.name[lang]}</strong>}
      </div>
    );
  };

  const wearers = (id: string): string[] => {
    const names = matias.filter((m) => m.id !== character.id && m.profileId === id).map((m) => m.name);
    if (character.profileId === id) names.unshift(character.name.trim() || t('tp_thisMatia'));
    return names;
  };
  const sub = (id: string) => {
    const w = wearers(id);
    return w.length ? t('tp_on', { names: w.join(', ') }) : t('tp_onNobody');
  };
  const options = presets.map((p) => ({ value: p.id, label: p.name[lang] }));
  const herName = character.name.trim() || t('tp_thisMatia');
  const play = (id: EmoteId) => setEmote({ id, nonce: Math.random() });

  return (
    <div className={`med tp${phone ? ' tp-phone' : ''}`} data-view={phone ? view : undefined}>
      {phone && view === 'one' && (
        <div className="row tp-phone-head">
          <Button size="sm" className="btn-icon med-round" title={t('tp_mine')} aria-label={t('tp_mine')} onClick={() => setView('list')}>
            <Icon name="left" size={18} />
          </Button>
          <h2 className="h2 grow tp-phone-title">{t('tp_mine')}</h2>
        </div>
      )}
      <aside className="med-left card float-in">
        <div className="sk-scroll">
          <div className="stack">
            <Button variant="ghost" className="tp-back" onClick={back}>
              <Icon name="left" />
              {t('tp_back')}
            </Button>
            <div className="row">
              <h2 className="h2 grow">{t('tp_mine')}</h2>
              <span className="tiny muted">{t('tp_count', { n: own.length, max: TEMPER_LIBRARY_MAX })}</span>
            </div>
            {/* The same rows as «Мои Матии» and the subspaces as a list, «+» row last. */}
            <div className="tp-list">
              {own.map((p) => (
                <div key={p.id} className="world-row sub-row tp-own" role="button" tabIndex={0} aria-pressed={sel === p.id} onClick={() => setSel(p.id)} onKeyDown={pressKeys(() => setSel(p.id))}>
                  <span className="stack-sm grow tp-own-text">
                    <strong className="ellipsis">{(draft?.id === p.id ? draft : p).name[lang] || t('tp_noName')}</strong>
                    <span className="tiny muted ellipsis">{sub(p.id)}</span>
                  </span>
                </div>
              ))}
              {!full ? (
                <div className="world-row sub-row sub-new" role="button" tabIndex={0} onClick={() => create(builtinProfile('calm')!)} onKeyDown={pressKeys(() => create(builtinProfile('calm')!))}>
                  <span className="world-icon sub-row-sign">
                    <Icon name="plus" size={18} />
                  </span>
                  <strong className="grow">{t('tp_newName')}</strong>
                </div>
              ) : (
                <span className="tiny muted">{t('tp_full', { max: TEMPER_LIBRARY_MAX })}</span>
              )}
            </div>
            <div className="row tp-presets-head">
              <h3 className="h3">{t('tp_presets')}</h3>
              <InfoTip id="tpPresets" title={t('tp_presets')} />
            </div>
            <div className="tp-presets">
              {presets.map((p) => (
                <button key={p.id} type="button" className="part-pill" aria-pressed={sel === p.id} onClick={() => setSel(p.id)}>
                  {p.name[lang]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* The same stage as in the editor, in the middle. */}
      <main className="med-center">
        <div className="med-stage">
          <CharacterStage className="stage-canvas" character={preview} assets={app.persistence.assets} demo={demo} emote={emote} busy={busy} showDirection scaleMarks />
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

      <aside className="med-right card float-in tp-right">
          <div className="sk-scroll">
            {mine && emotesOpen ? (
              <TemperEmotes temper={mine} change={change} onPlay={play} onDone={() => setEmotesOpen(false)} />
            ) : (
              <div className="stack">
                {mine ? (
                  <TextField
                    label={t('med_partName')}
                    value={mine.name[lang]}
                    maxLength={TEMPER_NAME_MAX}
                    placeholder={t('tp_noName')}
                    onChange={(v) => change((p) => ({ ...p, name: { ru: v, en: v } }))}
                  />
                ) : (
                  <div className="stack-sm">
                    <h2 className="h2 tp-name-fixed">{picked.name[lang]}</h2>
                    <span className="small muted">{picked.description[lang]}</span>
                  </div>
                )}

                {/* The emotes on their own plate: what the player presses most, so it stands apart, right under the name. */}
                <section className="tp-emote-box" aria-label={t('emotes')}>
                  <div className="row tp-emote-head">
                    <h3 className="h2 grow">{t('emotes')}</h3>
                    <span className="tiny muted">{t('tp_keysCount', { n: picked.emotes.length, max: EMOTE_SLOTS })}</span>
                    {mine && (
                      <Button size="sm" variant="ghost" className="btn-icon" title={t('tp_editEmotes')} aria-label={t('tp_editEmotes')} onClick={() => setEmotesOpen(true)}>
                        <Icon name="edit" size={16} />
                      </Button>
                    )}
                  </div>
                  <div className="tp-rows">
                    {picked.emotes.map((e, i) => (
                      <div key={e} className="tp-row tp-emote-row">
                        <Button size="sm" variant="ghost" className="btn-icon tp-try" title={t('tp_try', { name: EMOTE_NAMES[e][lang] })} aria-label={t('tp_try', { name: EMOTE_NAMES[e][lang] })} onClick={() => play(e)}>
                          <Icon name="play" size={14} />
                        </Button>
                        <span className="tp-row-name">{EMOTE_NAMES[e][lang]}</span>
                        {isLoopEmote(e) && <LoopTag />}
                        <span className="kbd" title={t('tp_keyHint', { n: (i + 1) % 10 })}>
                          {(i + 1) % 10}
                        </span>
                      </div>
                    ))}
                    {!picked.emotes.length && <span className="small muted">{t('tp_noEmotes')}</span>}
                  </div>
                </section>

                <div className="tp-rows">{MOVES.map(rowOf)}</div>
                <div className="stack-sm">
                  <span className="h3 field-label">
                    {t('tp_busy')}
                    <InfoTip id="tpBusy" title={t('tp_busy')} />
                  </span>
                  <div className="tp-rows">{BUSY_KINDS.map(rowOf)}</div>
                </div>
                <div className="tp-rows">{rowOf('home')}</div>

                {mine && (
                  <div className="row-wrap tp-extras">
                    <Toggle label={t('med_leftHanded')} checked={!!mine.leftHanded} onChange={(v) => change((p) => ({ ...p, leftHanded: v || undefined }))} />
                    <div className="row tp-gestures">
                      <span>{t('tp_gestures')}</span>
                      <InfoTip id="restless" title={t('tp_gestures')} />
                      <Dropdown<Gestures>
                        value={gesturesOf(mine.idleEmoteChance)}
                        aria-label={t('tp_gestures')}
                        options={GESTURES.map((g) => ({ value: g.key, label: t(`tp_g_${g.key}` as MessageKey) }))}
                        onChange={(v) => change((p) => ({ ...p, idleEmoteChance: GESTURES.find((g) => g.key === v)!.chance }))}
                      />
                    </div>
                  </div>
                )}

                {sure && mine && (
                  <div className="row-wrap med-sure">
                    <span className="small grow">{t('tp_deleteSure', { name: mine.name[lang] || t('tp_noName') })}</span>
                    <Button size="sm" variant="primary" onClick={() => remove(mine.id)}>
                      {t('med_deleteYes')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setSure(false)}>
                      {t('cancel')}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
          {!emotesOpen && (
            <div className="row tp-foot">
              {mine ? (
                !sure && (
                  <Button variant="ghost" onClick={() => setSure(true)}>
                    {t('tp_delete')}
                  </Button>
                )
              ) : (
                <Button variant="ghost" disabled={full} title={full ? t('tp_full', { max: TEMPER_LIBRARY_MAX }) : undefined} onClick={() => create(picked)}>
                  {t('tp_makeOwn')}
                </Button>
              )}
              <span className="grow" />
              <Button
                variant="primary"
                onClick={() => {
                  save();
                  props.onWear(picked.id, mine ?? null);
                }}
              >
                {t('tp_wear', { name: herName })}
              </Button>
            </div>
          )}
      </aside>
    </div>
  );
}

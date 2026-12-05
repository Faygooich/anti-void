import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { normalizeUsername } from '../../model/handle';
import { BADGE_EVENTS, BADGE_FINISHES, BADGE_LIMITS, BADGE_NOTE_MAX, BADGE_PLATE_SIZE, BADGE_SCENES, BADGE_STATS, badgeDataSchema, badgeName, type BadgeData, type BadgeDef, type BadgeEvent, type BadgeRule } from '../../model/badges';
import { pickFile } from '../../utils/download';
import { previewAward } from '../badges/awards';
import { Pin } from '../badges/Pin';
import { DrawButton } from '../drawing/DrawDialog';
import { AtLink } from '../links/AtLink';
import { Button, Note, NumberField, Segmented, Select, TextField, Toggle } from '../primitives/controls';
import { SupportWaiting } from '../support/SupportWaiting';

/** The ways a badge can come that the admin picks from (a role sign's own rule is not one of them). */
const RULE_KINDS = ['manual', 'role', 'stat', 'age', 'firstCreators', 'event', 'alone'] as const;
type RuleKind = (typeof RULE_KINDS)[number];
const RULE_DEFAULTS: Record<RuleKind, BadgeRule> = {
  manual: { kind: 'manual' },
  role: { kind: 'role', role: 'admin' },
  stat: { kind: 'stat', stat: 'rooms', min: 10 },
  age: { kind: 'age', days: 365 },
  firstCreators: { kind: 'firstCreators', n: 100 },
  event: { kind: 'event', event: 'cereteelCatch' },
  alone: { kind: 'alone', hours: 3 },
};
/** How many owners are named under a badge before «и ещё N». */
const OWNERS_SHOWN = 40;
const ID_RE = /^[a-z0-9-]{1,40}$/;

const newId = () => 'b' + Date.now().toString(36).slice(-6);
const isDonation = (b: BadgeDef) => b.data.rule.kind === 'donation';
const same = (a: BadgeDef, b: BadgeDef | undefined) => !!b && a.archived === b.archived && JSON.stringify(a.data) === JSON.stringify(b.data);

/**
 * «Значки» (admin): every badge as a grid of pins (badges, role signs, the archive), and under it
 * the picked one's editor: its picture and back, texts, finish, how it comes and where its award
 * scene plays, who has it (give or take by @name), and «Вручить себе» to see the scene. Edits are
 * kept per badge until saved, so another one can be looked at meanwhile.
 */
export function AdminBadges() {
  const app = useApp();
  const { t } = useI18n();
  const api = app.adminApi();
  const assets = app.persistence?.assets ?? null;
  const [list, setList] = useState<BadgeDef[]>([]);
  const [owners, setOwners] = useState<Record<string, number>>({});
  const [drafts, setDrafts] = useState<Record<string, BadgeDef>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: 'calm' | 'error'; text: string } | null>(null);
  /** «Значки» or «За донаты»: the donation badges (one look, each owner with their own thanks) apart from the rest. */
  const [section, setSection] = useState<'badges' | 'donations'>(() => {
    // Opened from «#?!» for those waiting for «Благодарность»: straight to «За донаты».
    const at = app.adminLanding.get();
    app.adminLanding.set(null);
    return at === 'donations' ? 'donations' : 'badges';
  });
  const load = () =>
    void api?.adminBadges().then((r) => {
      setList(r.badges);
      setOwners(r.owners);
    });
  useEffect(load, [api]);
  if (!api) return null;

  // Drafts are kept by the tile's key: a saved badge's id, or «new:…» for one not saved yet (its id
  // is typed in its editor and may change meanwhile).
  const saved = (key: string) => list.find((b) => b.id === key);
  const edit = picked ? (drafts[picked] ?? saved(picked) ?? null) : null;
  const isNew = !!picked && !saved(picked);
  const dirty = !!edit && !!picked && !same(edit, saved(picked));
  const change = (next: BadgeDef) => picked && setDrafts((d) => ({ ...d, [picked]: next }));
  const set = (patch: Partial<BadgeData>) => edit && change({ ...edit, data: { ...edit.data, ...patch } });
  const pick = (id: string) => {
    setPicked(id);
    setNote(null);
  };

  /** A picture cut to a circle from its middle, at 512 and 256 px. */
  const picture = async (file: File) => {
    if (!assets || !edit) return;
    const img = await createImageBitmap(file);
    const cut = async (side: number) => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = side;
      const c = cv.getContext('2d')!;
      const s = Math.min(img.width, img.height);
      c.beginPath();
      c.arc(side / 2, side / 2, side / 2, 0, Math.PI * 2);
      c.clip();
      c.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, side, side);
      const blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), 'image/png'));
      return (await assets.importFile(new File([blob], `badge${side}.png`, { type: 'image/png' }), `badge${side}.png`, 'image')).id;
    };
    set({ image: await cut(512), thumb: await cut(256) });
  };
  const back = async (file: File) => {
    if (assets) set({ backImage: (await assets.importFile(file, file.name, 'image')).id });
  };
  const save = async () => {
    if (!edit || !picked) return;
    if (!ID_RE.test(edit.id) || (isNew && saved(edit.id))) return setNote({ tone: 'error', text: t('adminBadgeIdBad') });
    const artist = edit.data.artist.trim().replace(/^@+/, '');
    if (artist && !normalizeUsername(artist)) return setNote({ tone: 'error', text: t('adminBadgeArtistBad', { who: artist }) });
    try {
      await api.adminSaveBadge(edit.id, edit.data, edit.archived);
      const key = picked;
      setDrafts(({ [key]: _, ...rest }) => rest);
      setPicked(edit.id);
      setNote({ tone: 'calm', text: t('adminBadgeSaved') });
      load();
    } catch {
      // The server says no to an artist without an account (pictures are checked before that).
      setNote({ tone: 'error', text: artist ? `${t('adminBadgeSaveFailed')} ${t('adminBadgeArtistBad', { who: artist })}` : t('adminBadgeSaveFailed') });
    }
  };
  /** A new badge starts plain: a gloss pin with a star stand-in until its picture is uploaded. */
  const donations = section === 'donations';
  const create = () => {
    const id = newId();
    const key = `new:${id}`;
    setDrafts((d) => ({ ...d, [key]: { id, sort: list.length, archived: false, data: badgeDataSchema.parse({ name: { ru: t(donations ? 'adminBadgeNewDonationName' : 'adminBadgeNewName'), en: '' }, ...(donations ? { rule: { kind: 'donation' } } : {}) }) } }));
    pick(key);
  };

  const groups: [MessageKey, BadgeDef[]][] = donations
    ? [
        ['adminBadgeGroupDonations', list.filter((b) => !b.archived && isDonation(b))],
        ['adminBadgeGroupArchive', list.filter((b) => b.archived && isDonation(b))],
      ]
    : [
        ['adminBadgeGroupBadges', list.filter((b) => !b.archived && b.data.rule.kind !== 'roleSign' && !isDonation(b))],
        ['adminBadgeGroupSigns', list.filter((b) => !b.archived && b.data.rule.kind === 'roleSign')],
        ['adminBadgeGroupArchive', list.filter((b) => b.archived && !isDonation(b))],
      ];
  const newOnes = Object.entries(drafts).filter(([key, b]) => key.startsWith('new:') && isDonation(b) === donations);
  const switchTo = (s: 'badges' | 'donations') => {
    setSection(s);
    setPicked(null);
    setNote(null);
  };
  const tile = (key: string, b: BadgeDef) => {
    const shown = drafts[key] ?? b;
    const unsaved = !!drafts[key] && !same(drafts[key]!, saved(key));
    return (
      <button key={key} type="button" className="profile-card bshelf-tile" aria-pressed={picked === key} onClick={() => pick(key)}>
        <Pin data={shown.data} assets={assets} size={56} still />
        <span className="bshelf-name">
          {badgeName(shown.data, 'ru') || t('adminBadgeNoName')}
          {unsaved && <span title={t('adminBadgeUnsaved')}> •</span>}
        </span>
        {saved(key) && b.data.rule.kind !== 'roleSign' && <span className="tiny muted">{t('adminBadgeOwnersShort', { n: owners[b.id] ?? 0 })}</span>}
      </button>
    );
  };

  return (
    <div className="stack abadges">
      <Segmented value={section} onChange={switchTo} options={[{ value: 'badges', label: t('adminBadgeTabBadges') }, { value: 'donations', label: t('adminBadgeTabDonations') }]} className="segmented-fit" />
      {donations && <span className="tiny muted">{t('adminBadgeDonationsHint')}</span>}
      {donations && <SupportWaiting badges={list.filter((b) => !b.archived && isDonation(b))} assets={assets} onGiven={load} />}
      {groups.map(([title, items], i) =>
        items.length || i === 0 ? (
          <section key={title} className="stack-sm">
            <span className="tiny muted">{t(title)}</span>
            <div className="bshelf abadges-grid">
              {items.map((b) => tile(b.id, b))}
              {i === 0 && newOnes.map(([key, b]) => tile(key, b))}
              {i === 0 && (
                <button type="button" className="profile-card bshelf-tile abadges-new" onClick={create}>
                  <span className="abadges-plus" aria-hidden>
                    +
                  </span>
                  <span className="bshelf-name">{t(donations ? 'adminBadgeNewDonation' : 'adminBadgeNew')}</span>
                </button>
              )}
            </div>
          </section>
        ) : null,
      )}
      {edit && (
        <BadgeEditor
          key={picked}
          edit={edit}
          isNew={isNew}
          dirty={dirty}
          owners={owners[edit.id] ?? 0}
          note={note}
          onChange={change}
          set={set}
          onPicture={(f) => void picture(f)}
          onBack={(f) => void back(f)}
          onSave={() => void save()}
          onGranted={load}
        />
      )}
    </div>
  );
}

function BadgeEditor(props: {
  edit: BadgeDef;
  isNew: boolean;
  dirty: boolean;
  owners: number;
  note: { tone: 'calm' | 'error'; text: string } | null;
  onChange(b: BadgeDef): void;
  set(patch: Partial<BadgeData>): void;
  onPicture(f: File): void;
  onBack(f: File): void;
  onSave(): void;
  onGranted(): void;
}) {
  const app = useApp();
  const { t } = useI18n();
  const api = app.adminApi()!;
  const assets = app.persistence?.assets ?? null;
  const { edit, set } = props;
  const d = edit.data;
  const sign = d.rule.kind === 'roleSign';
  const donation = d.rule.kind === 'donation';
  const [names, setNames] = useState<string[] | null>(null);
  /** A donation badge's owners with their thanks: as saved, and as being edited. */
  const [donors, setDonors] = useState<{ username: string; note: string }[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [thanks, setThanks] = useState('');
  const [nick, setNick] = useState('');
  const [given, setGiven] = useState<{ tone: 'calm' | 'error'; text: string } | null>(null);
  const loadOwners = () =>
    void api.adminBadgeOwners(edit.id).then(
      (o) => {
        setNames(o.map((x) => x.username));
        setDonors(o.map(({ username, note }) => ({ username, note })));
      },
      () => setNames([]),
    );
  useEffect(() => {
    if (!props.isNew && !sign) loadOwners();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per badge (the editor is keyed by it)
  }, []);
  const give = async (on: boolean) => {
    const who = nick.trim().replace(/^@+/, '');
    if (!who) return;
    const changed = await api.adminGrantBadge(edit.id, who, on, donation && on ? thanks : undefined).catch(() => null);
    setGiven(changed === null ? { tone: 'error', text: t('adminBadgeNoPlayer', { who }) } : { tone: 'calm', text: t(changed ? (on ? 'adminBadgeGiven' : 'adminBadgeTaken') : 'adminBadgeSame', { who }) });
    if (changed) {
      if (on && donation) {
        setThanks('');
        setNick('');
      }
      loadOwners();
      props.onGranted();
    }
  };
  const saveNote = async (username: string) => {
    const text = notes[username] ?? '';
    const ok = await api.adminBadgeNote(edit.id, username, text).then(() => true, () => false);
    setGiven(ok ? { tone: 'calm', text: t('adminBadgeThanksSaved', { who: username }) } : { tone: 'error', text: t('adminBadgeNoPlayer', { who: username }) });
    if (!ok) return;
    setDonors((list) => list.map((x) => (x.username === username ? { ...x, note: text.trim() } : x)));
    setNotes(({ [username]: _, ...rest }) => rest);
  };
  const rule = d.rule;
  const ruleKind = rule.kind === 'roleSign' || rule.kind === 'donation' ? null : rule.kind;
  const setRule = (r: BadgeRule) => set({ rule: r });
  const pickPicture = async () => {
    const f = await pickFile('image/*');
    if (f) props.onPicture(f);
  };
  const pickBack = async () => {
    const f = await pickFile('image/*');
    if (f) props.onBack(f);
  };

  return (
    <div className="abadges-editor">
      <div className="abadges-look">
        <Pin data={d} assets={assets} size={150} big />
        <div className="row-wrap abadges-buttons">
          <Button size="sm" onClick={() => void pickPicture()}>
            {t('adminBadgePicture')}
          </Button>
          <DrawButton fixed={{ w: 512, h: 512 }} lockAspect onFile={props.onPicture} />
        </div>
        <div className="row-wrap abadges-buttons">
          <Button size="sm" onClick={() => void pickBack()}>
            {t('adminBadgeBack')}
          </Button>
          {d.backImage && (
            <Button size="sm" variant="ghost" onClick={() => set({ backImage: null })}>
              {t('adminBadgeBackOff')}
            </Button>
          )}
        </div>
        <span className="tiny muted">{t('adminBadgeLookHint')}</span>
        <Button size="sm" onClick={() => previewAward({ id: edit.id, data: d, gotAt: new Date().toISOString(), owners: props.owners })}>
          {t('adminBadgePlay')}
        </Button>
      </div>

      <div className="stack abadges-fields">
        <div className="abadges-pair">
          <TextField label={t('adminBadgeName')} value={d.name.ru} maxLength={BADGE_LIMITS.name} onChange={(ru) => set({ name: { ...d.name, ru } })} />
          <TextField label={t('adminBadgeNameEn')} value={d.name.en} maxLength={BADGE_LIMITS.name} onChange={(en) => set({ name: { ...d.name, en } })} />
        </div>
        <div className="abadges-pair">
          <TextField label={t('adminBadgeDesc')} value={d.desc.ru} maxLength={BADGE_LIMITS.desc} multiline onChange={(ru) => set({ desc: { ...d.desc, ru } })} />
          <TextField label={t('adminBadgeDescEn')} value={d.desc.en} maxLength={BADGE_LIMITS.desc} multiline onChange={(en) => set({ desc: { ...d.desc, en } })} />
        </div>
        <TextField label={t('adminBadgeArtist')} value={d.artist} placeholder="@nick" maxLength={40} onChange={(artist) => set({ artist })} />
        <div className="field">
          <span>{t('adminBadgeFinish')}</span>
          <Segmented value={d.finish} onChange={(finish) => set({ finish })} options={BADGE_FINISHES.map((f) => ({ value: f, label: t(`adminBadgeFinish_${f}` as MessageKey) }))} className="segmented-fit" />
        </div>
        <NumberField label={t('adminBadgePlateSize')} value={d.plateSize} min={BADGE_PLATE_SIZE.min} max={BADGE_PLATE_SIZE.max} step={0.1} onChange={(v) => set({ plateSize: Math.min(BADGE_PLATE_SIZE.max, Math.max(BADGE_PLATE_SIZE.min, Math.round(v * 10) / 10)) })} />
        <span className="tiny muted">{t('adminBadgePlateSizeHint')}</span>
        {donation ? (
          <span className="small muted">{t('adminBadgeRuleHint_donation')}</span>
        ) : sign ? (
          <span className="small muted">{t('adminBadgeSignRule', { sign: t(`adminBadgeSign_${rule.kind === 'roleSign' ? rule.sign : 'owner'}` as MessageKey) })}</span>
        ) : (
          <div className="abadges-rule">
            <Select<RuleKind> label={t('adminBadgeRule')} value={ruleKind ?? 'manual'} onChange={(k) => setRule(RULE_DEFAULTS[k])} options={RULE_KINDS.map((k) => ({ value: k, label: t(`adminBadgeRule_${k}` as MessageKey) }))} />
            {rule.kind === 'role' && (
              <Select<'admin' | 'moderator'> label={t('adminBadgeRuleRole')} value={rule.role} onChange={(role) => setRule({ ...rule, role })} options={(['admin', 'moderator'] as const).map((r) => ({ value: r, label: t(`adminBadgeSign_${r}` as MessageKey) }))} />
            )}
            {rule.kind === 'stat' && (
              <>
                <Select label={t('adminBadgeRuleStat')} value={rule.stat} onChange={(stat) => setRule({ ...rule, stat })} options={BADGE_STATS.map((s) => ({ value: s, label: t(`stat_${s}` as MessageKey) }))} />
                <NumberField label={t('adminBadgeRuleMin')} value={rule.min} min={1} max={1_000_000} step={1} onChange={(min) => setRule({ ...rule, min: Math.max(1, Math.round(min)) })} />
              </>
            )}
            {rule.kind === 'age' && <NumberField label={t('adminBadgeRuleDays')} value={rule.days} min={1} max={36500} step={1} onChange={(days) => setRule({ ...rule, days: Math.max(1, Math.round(days)) })} />}
            {rule.kind === 'firstCreators' && <NumberField label={t('adminBadgeRuleFirst')} value={rule.n} min={1} max={100_000} step={1} onChange={(n) => setRule({ ...rule, n: Math.max(1, Math.round(n)) })} />}
            {rule.kind === 'alone' && <NumberField label={t('adminBadgeRuleHours')} value={rule.hours} min={0.1} max={1000} step={0.5} onChange={(hours) => setRule({ ...rule, hours: Math.min(1000, Math.max(0.1, Math.round(hours * 10) / 10)) })} />}
            {rule.kind === 'event' && <Select<BadgeEvent> label={t('adminBadgeRuleEvent')} value={rule.event} onChange={(event) => setRule({ ...rule, event })} options={BADGE_EVENTS.map((e) => ({ value: e, label: t(`adminBadgeEvent_${e}`) }))} />}
            <span className="tiny muted">{t(`adminBadgeRuleHint_${rule.kind}` as MessageKey)}</span>
          </div>
        )}
        {!sign && (
          <div className="field">
            <span>{t('adminBadgeScene')}</span>
            <Segmented value={d.scene} onChange={(scene) => set({ scene })} options={BADGE_SCENES.map((s) => ({ value: s, label: t(`adminBadgeScene_${s}` as MessageKey) }))} />
          </div>
        )}
        <Toggle label={t('adminBadgeArchived')} checked={edit.archived} onChange={(archived) => props.onChange({ ...edit, archived })} />
        {props.isNew && <TextField label={t('adminBadgeId')} value={edit.id} maxLength={40} onChange={(id) => props.onChange({ ...edit, id: id.toLowerCase() })} />}
        {!props.isNew && <span className="tiny muted mono">{t('adminBadgeIdShown', { id: edit.id })}</span>}
        <div className="row-wrap">
          <Button variant="primary" disabled={!props.dirty} onClick={props.onSave}>
            {t('adminBadgeSave')}
          </Button>
          {props.dirty && <span className="tiny muted">{t('adminBadgeUnsaved')}</span>}
        </div>
        {props.note && <Note tone={props.note.tone}>{props.note.text}</Note>}

        {!props.isNew && donation && (
          <div className="stack-sm abadges-owners">
            <strong className="small">{t('adminBadgeDonors', { n: props.owners })}</strong>
            {donors.map((x) => {
              const value = notes[x.username] ?? x.note;
              return (
                <div key={x.username} className="abadges-donor">
                  <AtLink name={x.username} user />
                  <TextField label={t('adminBadgeThanks')} value={value} maxLength={BADGE_NOTE_MAX} multiline onChange={(v) => setNotes((n) => ({ ...n, [x.username]: v }))} />
                  {value.trim() !== x.note && (
                    <Button size="sm" onClick={() => void saveNote(x.username)}>
                      {t('adminBadgeSave')}
                    </Button>
                  )}
                </div>
              );
            })}
            <div className="abadges-donor abadges-donor-new">
              <input className="input" value={nick} placeholder={t('adminBadgeNick')} aria-label={t('adminBadgeNick')} onChange={(e) => setNick(e.target.value)} />
              <TextField label={t('adminBadgeThanks')} value={thanks} placeholder={t('adminBadgeThanksPlaceholder')} maxLength={BADGE_NOTE_MAX} multiline onChange={setThanks} />
              <div className="row-wrap">
                <Button size="sm" onClick={() => void give(true)}>
                  {t('adminBadgeGive')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void give(false)}>
                  {t('adminBadgeTake')}
                </Button>
              </div>
            </div>
            {given && <span className={`tiny ${given.tone === 'error' ? 'field-issue' : 'muted'}`}>{given.text}</span>}
          </div>
        )}
        {!props.isNew && !sign && !donation && (
          <div className="stack-sm abadges-owners">
            <strong className="small">{t('adminBadgeOwners', { n: props.owners })}</strong>
            {names && names.length > 0 && (
              <span className="row-wrap abadges-names">
                {names.slice(0, OWNERS_SHOWN).map((n) => (
                  <AtLink key={n} name={n} user />
                ))}
                {names.length > OWNERS_SHOWN && <span className="tiny muted">{t('adminBadgeOwnersMore', { n: names.length - OWNERS_SHOWN })}</span>}
              </span>
            )}
            <div className="row-wrap">
              <input className="input grow" value={nick} placeholder={t('adminBadgeNick')} aria-label={t('adminBadgeNick')} onChange={(e) => setNick(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void give(true)} style={{ minWidth: 140 }} />
              <Button size="sm" onClick={() => void give(true)}>
                {t('adminBadgeGive')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void give(false)}>
                {t('adminBadgeTake')}
              </Button>
            </div>
            {given && <span className={`tiny ${given.tone === 'error' ? 'field-issue' : 'muted'}`}>{given.text}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

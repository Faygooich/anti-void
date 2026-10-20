import { useEffect, useState } from 'react';
import type { GameSession } from '../../game/GameSession';
import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE } from '../../config/character';
import { useI18n } from '../../i18n';
import { LIMITS } from '../../model/schemas';
import { PIXEL_ART_MAX_SIDE } from '../../model/profile';
import type { AssetStore } from '../../storage/AssetStore';
import type { Achievement } from '../../types/subspace';
import { DropZone } from '../../ui/dnd';
import { DrawButton } from '../../ui/drawing/DrawDialog';
import { Dialog } from '../../ui/primitives/Dialog';
import { useStore } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { Button, Select } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { pickFile } from '../../utils/download';
import { newId } from '../../utils/random';
import { Store } from '../../utils/emitter';
import { inspectImage } from '../imageValidation';
import { useAssetUrl } from '../useAssetUrl';
import { windowLookDialog } from './WindowLookUI';

/** The window with the room's achievements is open. */
export const achievementsDialogOpen = new Store(false);

/** The room's achievements, kept up to date. */
export function useAchievements(game: GameSession): readonly Achievement[] {
  const state = game.session.client.state;
  const [list, setList] = useState(() => state.subspace.achievements ?? []);
  useEffect(() => {
    const sync = () => setList(state.subspace.achievements ?? []);
    const a = state.events.on('op', sync);
    const b = state.events.on('reset', sync);
    return () => {
      a();
      b();
    };
  }, [state]);
  return list;
}

/** An achievement's badge: its picture, or the first letter of its name. */
export function AchievementBadge(props: { assets: AssetStore; achievement: Pick<Achievement, 'image' | 'name' | 'pixelated'>; size?: number }) {
  const url = useAssetUrl(props.assets, props.achievement.image);
  const size = props.size ?? 40;
  return (
    <span className="ach-badge" style={{ width: size, height: size, fontSize: size * 0.5 }} aria-hidden>
      {url ? <img src={url} alt="" draggable={false} data-pixelated={props.achievement.pixelated || undefined} /> : (props.achievement.name.trim().slice(0, 1) || '?').toUpperCase()}
    </span>
  );
}

/** One achievement in the list: its badge (a click or a dropped file sets it), name, text, a cross. */
function AchievementRow(props: { achievement: Achievement; assets: AssetStore; onChange(a: Achievement): void; onRemove(): void }) {
  const { t } = useI18n();
  const { achievement: a } = props;
  const [error, setError] = useState<string | null>(null);
  const take = async (file: File) => {
    const info = await inspectImage(file);
    if (!info.ok) return setError(info.reason === 'tooBig' ? t('fileTooBig', { mb: MAX_IMAGE_BYTES / 1024 / 1024 }) : info.reason === 'tooLarge' ? t('imageTooLarge', { max: MAX_IMAGE_SIDE }) : t('imageUnreadable'));
    setError(null);
    const meta = await props.assets.importFile(file, file.name, 'image');
    props.onChange({ ...a, image: meta.id, pixelated: Math.max(info.width, info.height) <= PIXEL_ART_MAX_SIDE });
  };
  const choose = async () => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (file) await take(file);
  };
  return (
    <div className="ach-row">
      <DropZone className="ach-row-badge" kinds={['image']} hint={t('dropImage')} onFiles={([f]) => void take(f!)}>
        <button type="button" className="ach-badge-btn" title={t('achPickImage')} aria-label={t('achPickImage')} onClick={() => void choose()}>
          <AchievementBadge assets={props.assets} achievement={a} size={48} />
        </button>
        <DrawButton base={{ assets: props.assets, assetId: a.image }} onFile={(f) => void take(f)} />
      </DropZone>
      <div className="ach-row-text">
        <input
          className="input input-compact ach-name"
          value={a.name}
          maxLength={LIMITS.maxAchievementName}
          placeholder={t('achNamePlaceholder')}
          aria-label={t('achName')}
          onChange={(e) => props.onChange({ ...a, name: e.target.value })}
        />
        <textarea
          className="input input-compact ach-desc"
          value={a.description}
          maxLength={LIMITS.maxAchievementText}
          rows={2}
          placeholder={t('achDescPlaceholder')}
          aria-label={t('achDesc')}
          onChange={(e) => props.onChange({ ...a, description: e.target.value })}
        />
        {error && <span className="tiny ach-error">{error}</span>}
      </div>
      <div className="ach-row-tools">
        <Button
          size="sm"
          variant="ghost"
          className="btn-icon"
          aria-pressed={!!a.look}
          title={a.look ? t('achLookOwn') : t('achLook')}
          aria-label={t('achLook')}
          onClick={() =>
            windowLookDialog.set({
              kind: 'achievement',
              achievement: a,
              onSave: (look) => {
                const next = { ...a, look };
                if (!look) delete next.look;
                props.onChange(next);
              },
            })
          }
        >
          <Icon name="palette" />
        </Button>
        {a.image && (
          <Button size="sm" variant="ghost" className="btn-icon" title={t('achDropImage')} aria-label={t('achDropImage')} onClick={() => props.onChange({ ...a, image: null })}>
            <Icon name="image" />
          </Button>
        )}
        <Button size="sm" variant="ghost" className="btn-icon btn-quiet-danger" title={t('remove')} aria-label={t('remove')} onClick={props.onRemove}>
          <Icon name="trash" />
        </Button>
      </div>
    </div>
  );
}

/**
 * The room's achievements: what a rule can give a player ("Выдать достижение"). Each has a badge,
 * a name and a line about it; players keep what they earn in their profiles.
 */
export function AchievementsDialog(props: { game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const open = useStore(achievementsDialogOpen);
  const client = props.game.session.client;
  const list = useAchievements(props.game);
  // Typed names are kept here and sent a moment later, so a fast typist isn't fighting the echo.
  const [draft, setDraft] = useState<Achievement[] | null>(null);
  const shown = draft ?? list;
  useEffect(() => {
    if (!draft) return;
    const timer = setTimeout(() => {
      // A name can't be empty: an emptied one goes back to what it was.
      client.setAchievements(draft.map((a) => (a.name.trim() ? a : { ...a, name: list.find((o) => o.id === a.id)?.name || t('achNew') })));
      setDraft(null);
    }, 400);
    return () => clearTimeout(timer);
  }, [draft, client, list, t]);
  const save = (next: Achievement[]) => setDraft(next);
  const close = () => achievementsDialogOpen.set(false);
  return (
    <Dialog open={open} onClose={close} label={t('achWindow')} width={560}>
      <div className="stack">
        <div className="row">
          <h2 className="h2 grow field-label">
            {t('achWindow')}
            <InfoTip id="achievements" />
          </h2>
          <Button variant="ghost" className="btn-icon" aria-label={t('close')} onClick={close}>
            <Icon name="close" />
          </Button>
        </div>
        <span className="small muted">{t('achWindowHint')}</span>
        <div className="stack-sm ach-list scroll">
          {shown.length === 0 && <span className="small muted">{t('achNone')}</span>}
          {shown.map((a) => (
            <AchievementRow key={a.id} achievement={a} assets={props.assets} onChange={(next) => save(shown.map((x) => (x.id === a.id ? next : x)))} onRemove={() => save(shown.filter((x) => x.id !== a.id))} />
          ))}
        </div>
        {shown.length < LIMITS.maxAchievements && (
          <div>
            <Button size="sm" onClick={() => save([...shown, { id: newId('a_'), name: t('achNew'), description: '', image: null }])}>
              + {t('achAdd')}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** "Достижение" of a step: one of the room's, from a list; or a way to make the first. */
export function AchievementField(props: { label: string; value: string; game: GameSession; onChange(id: string): void }) {
  const { t } = useI18n();
  const list = useAchievements(props.game);
  if (!list.length) {
    return (
      <div className="field">
        <span>{props.label}</span>
        <Button size="sm" onClick={() => achievementsDialogOpen.set(true)}>
          + {t('achAdd')}
        </Button>
      </div>
    );
  }
  const known = list.some((a) => a.id === props.value);
  return (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <div className="grow">
        <Select<string>
          label={props.label}
          value={known ? props.value : ''}
          options={[...(known ? [] : [{ value: '', label: t('achPick') }]), ...list.map((a) => ({ value: a.id, label: a.name }))]}
          onChange={(id) => id && props.onChange(id)}
        />
      </div>
      <Button variant="ghost" className="btn-icon" title={t('achWindow')} aria-label={t('achWindow')} onClick={() => achievementsDialogOpen.set(true)}>
        <Icon name="crown" />
      </Button>
    </div>
  );
}

import { useContext, useState } from 'react';
import { LIMITS } from '../../model/schemas';
import { collectHuds } from '../../model/varUsage';
import { ObjectRefField, SignalsContext, SuggestField, useRoomObjects } from './LogicPickers';
import type { GameSession } from '../../game/GameSession';
import { EditorGameContext, MenuButtonsField, VarNameField, VarRefField } from './VarsUI';
import { useI18n } from '../../i18n';
import type { FieldSpec } from '../../interaction/fields';
import type { AssetStore } from '../../storage/AssetStore';
import type { FloorPoint, MenuButton, VarRef, VarScope, VarValue } from '../../types/interaction';
import { EmoteField, RouteField } from './LifeFields';
import { AchievementField } from './AchievementsUI';
import { WindowLookField } from './WindowLookUI';
import type { WindowLook } from '../../model/look';
import { DropZone } from '../../ui/dnd';
import { DrawButton } from '../../ui/drawing/DrawDialog';
import { Button, ExprNumberField, NumberField, Segmented, Select, TextField, Toggle } from '../../ui/primitives/controls';
import { pickFile } from '../../utils/download';
import { useAssetUrl } from '../useAssetUrl';
import { inspectImage } from '../imageValidation';
import { PIXEL_ART_MAX_SIDE } from '../../model/profile';
import { Icon } from '../../ui/icons';
import { evalNumber } from '../../utils/mathExpr';
import { FontList } from '../../ui/looks/LookControls';
import { FONT_GROUPS, fontStack, useFonts } from '../../ui/profile/fonts';
import { useLookEditing } from '../useLookEditing';
import type { RoomCamera } from '../../types/subspace';
// A cycle (it takes ColorField from here), fine: each only renders the other.
import { CameraEditor } from './RoomAmbienceForm';

type VarKind = 'number' | 'text' | 'bool';

function varKind(v: VarValue): VarKind {
  return typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? 'number' : 'text';
}

/** The same value as another type: "1"/"да"/"true" become true, a non-number becomes 0. */
function convertVar(v: VarValue, to: VarKind): VarValue {
  if (to === 'text') return String(v);
  if (to === 'number') return typeof v === 'boolean' ? Number(v) : Number.isFinite(Number(v)) && String(v).trim() !== '' ? Number(v) : 0;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return ['true', 'да', 'yes', '1'].includes(v.trim().toLowerCase());
}

/** A sound for an object (its ambient loop): pick a file or drop one. */
export function AudioPickField(props: { label: string; value: string | null; assets: AssetStore; onChange(id: string | null): void }) {
  return <AssetField label={props.label} value={props.value} accept="audio" assets={props.assets} onChange={props.onChange} />;
}

/** A picture for a step (a menu button's): pick a file or drop one. */
export function ImagePickField(props: { label: string; value: string | null; assets: AssetStore; onChange(id: string | null): void }) {
  return <AssetField label={props.label} value={props.value} accept="image" assets={props.assets} onChange={props.onChange} />;
}

/** `onPixelArt`: told on upload whether the picture is small enough to be pixel art. */
function AssetField(props: { label: string; value: string | null; accept: 'image' | 'audio'; assets: AssetStore; onChange(id: string | null): void; onPixelArt?(pixel: boolean, id: string): void }) {
  const { t } = useI18n();
  const url = useAssetUrl(props.assets, props.accept === 'image' ? props.value : null);
  const choose = async () => {
    const file = await pickFile(props.accept === 'image' ? 'image/png,image/webp,image/jpeg,image/gif' : 'audio/*');
    if (file) await take(file);
  };
  const take = async (file: File) => {
    const info = props.onPixelArt ? await inspectImage(file) : null;
    const meta = await props.assets.importFile(file, file.name, props.accept);
    if (info?.ok) props.onPixelArt!(Math.max(info.width, info.height) <= PIXEL_ART_MAX_SIDE, meta.id);
    else props.onChange(meta.id);
  };
  return (
    <div className="field">
      <span>{props.label}</span>
      <DropZone className="row" kinds={[props.accept]} hint={t(props.accept === 'image' ? 'dropImage' : 'dropSound')} onFiles={([f]) => void take(f!)}>
        {props.accept === 'image' && props.value && url && <img src={url} alt="" style={{ width: 28, height: 28, objectFit: 'contain', borderRadius: 6 }} />}
        <span className="small grow muted">{props.value ? props.value.slice(0, 8) : props.accept === 'audio' ? t('defaultSound') : '-'}</span>
        <Button size="sm" onClick={() => void choose()}>
          {t('chooseFile')}
        </Button>
        {props.accept === 'image' && <DrawButton smallAs={props.onPixelArt ? 'file' : 'upscale'} base={{ assets: props.assets, assetId: props.value }} onFile={(f) => void take(f)} />}
        {props.value && (
          <Button size="sm" variant="ghost" onClick={() => props.onChange(null)}>
            <Icon name="close" />
          </Button>
        )}
      </DropZone>
    </div>
  );
}

/** A variable's value with its type chosen explicitly: a number, text, or yes/no (a switch). */
export function VarValueField(props: { label: string; value: VarValue; onChange(v: VarValue): void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const kind = varKind(props.value);
  const commit = () => {
    if (draft === null) return;
    if (kind === 'number') {
      props.onChange(evalNumber(draft) ?? 0);
    } else props.onChange(draft);
    setDraft(null);
  };
  return (
    <div className="field">
      <span>{props.label}</span>
      <div className="stack-sm">
        <Segmented<VarKind>
          value={kind}
          onChange={(k) => {
            setDraft(null);
            props.onChange(convertVar(props.value, k));
          }}
          options={[
            { value: 'number', label: t('varType_number') },
            { value: 'text', label: t('varType_text') },
            { value: 'bool', label: t('varType_bool') },
          ]}
        />
        {kind === 'bool' ? (
          <Toggle label={props.value ? t('varTrue') : t('varFalse')} checked={props.value === true} onChange={props.onChange} />
        ) : (
          <input
            className="input"
            aria-label={props.label}
            inputMode={kind === 'number' ? 'decimal' : undefined}
            value={draft ?? String(props.value)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && commit()}
          />
        )}
      </div>
    </div>
  );
}

/** A colour; with `auto`, a switch hands the choice back to the default (null). */
export function ColorField(props: { label: string; value: string | null; auto?: string; onChange(v: string | null): void }) {
  const { label, value, auto } = props;
  return (
    <div className="field">
      <span>{label}</span>
      <div className="row">
        {auto && <Toggle label={auto} checked={value === null} onChange={(on) => props.onChange(on ? null : '#ffffff')} />}
        {(value !== null || !auto) && (
          <input type="color" className="color-input" aria-label={label} value={value ?? '#ffffff'} onChange={(e) => props.onChange(e.target.value)} />
        )}
      </div>
    </div>
  );
}

/** A font as a profile picks it: a button showing the current one in itself, the full list under it. */
function FontPickField(props: { label: string; value: string; assets: AssetStore; onChange(ref: string): void }) {
  const { t } = useI18n();
  const editing = useLookEditing(props.assets);
  const [open, setOpen] = useState(false);
  useFonts([props.value], props.assets);
  const name = props.value === 'default' ? t('wlFontDefault') : props.value.startsWith('f:') ? t('profileFontOwn') : (FONT_GROUPS.flatMap((g) => g.fonts).find((f) => `p:${f.id}` === props.value)?.family ?? t('wlFontDefault'));
  return (
    <div className="field">
      <span>{props.label}</span>
      <div className="stack-sm">
        <Button size="sm" aria-expanded={open} style={{ fontFamily: fontStack(props.value) ?? undefined }} onClick={() => setOpen(!open)}>
          {name}
        </Button>
        {open && <FontList value={props.value} defaultLabel={t('wlFontDefault')} editing={editing} onChange={(ref) => props.onChange(ref)} />}
      </div>
    </div>
  );
}

/**
 * Renders one declarative FieldSpec of a trigger/condition/action. Values are read and written
 * by key, so every registry entry gets an editor for free.
 */
export function FieldEditor<T extends object>(props: { spec: FieldSpec<T>; value: T; onChange(next: T): void; assets: AssetStore; /** A number may be a sum in braces (a step's, not a condition's or trigger's). */ expr?: boolean }) {
  const { t } = useI18n();
  const { spec, value } = props;
  const current = (value as Record<string, unknown>)[spec.key];
  const set = (v: unknown) => props.onChange({ ...value, [spec.key]: v });
  const label = t(spec.label);
  switch (spec.kind) {
    case 'text':
      return <TextField label={label} value={String(current ?? '')} maxLength={spec.maxLength} multiline={spec.multiline} onChange={set} />;
    case 'number':
      // A step's number may be a sum in braces kept as typed (the engine works it out when the step runs).
      if (props.expr) return <ExprNumberField label={label} value={typeof current === 'string' ? current : Number(current ?? 0)} min={spec.min} max={spec.max} step={spec.step} wide onChange={set} />;
      return <NumberField label={label} value={Number(current ?? 0)} min={spec.min} max={spec.max} step={spec.step} wide onChange={set} />;
    case 'select':
      return (
        <Select
          label={label}
          value={String(current ?? spec.options[0]?.value)}
          options={spec.options.map((o) => ({ value: o.value, label: 'label' in o ? t(o.label) : o.text }))}
          // A number stays a number («Лицом» 1 / -1): saved as text the step failed the format and fell back
          onChange={(v) => set(typeof current === 'number' ? Number(v) : v)}
        />
      );
    case 'boolean':
      return <Toggle label={label} checked={current === undefined ? Boolean(spec.on) : Boolean(current)} onChange={set} />;
    case 'asset':
      return (
        <AssetField
          label={label}
          value={(current as string | null) ?? null}
          accept={spec.accept}
          assets={props.assets}
          onChange={set}
          onPixelArt={spec.pixelKey && ((pixel, id) => props.onChange({ ...value, [spec.key]: id, [spec.pixelKey!]: pixel }))}
        />
      );
    case 'varValue':
      return <VarValueField label={label} value={current as VarValue} onChange={set} />;
    case 'color':
      return <ColorField label={label} value={(current as string | null) ?? null} auto={spec.auto ? t(spec.auto) : undefined} onChange={set} />;
    case 'font':
      return <FontPickField label={label} value={String(current ?? 'default')} assets={props.assets} onChange={set} />;
    case 'signal':
      return <SignalField label={label} value={String(current ?? '')} onChange={set} />;
    case 'varName':
      return <VarNameField label={label} scope={(value as Record<string, unknown>)[spec.scopeKey] as VarScope} value={String(current ?? '')} onChange={set} />;
    case 'varRef':
      return <VarRefField label={label} value={current as VarRef | undefined} onChange={set} />;
    case 'route':
      return <RouteFieldIn label={label} value={(current as FloorPoint[] | undefined) ?? []} loop={!!(value as Record<string, unknown>).loop} onChange={set} />;
    case 'emote':
      return <EmoteField label={label} value={String(current ?? '')} onChange={set} />;
    case 'dialogue':
      return <DialogueFieldIn label={label} value={String(current ?? '')} onChange={set} />;
    case 'npcState':
      return <NpcStateFieldIn label={label} value={String(current ?? '')} onChange={set} />;
    case 'objectRef':
      return <ObjectRefFieldIn label={label} value={String(current ?? '')} onChange={set} />;
    case 'menuButtons':
      return <MenuButtonsField label={label} value={(current as MenuButton[] | undefined) ?? []} onChange={set} assets={props.assets} />;
    case 'achievement':
      return <AchievementFieldIn label={label} value={String(current ?? '')} onChange={set} />;
    case 'windowLook':
      return <WindowLookField label={label} value={current as WindowLook | undefined} step={value as { title?: string; text?: string; buttons?: MenuButton[] }} onChange={set} />;
    case 'hudPick':
      return <HudPickField label={label} value={String(current ?? '*')} onChange={set} />;
    case 'camera':
      return <CameraFieldIn label={label} value={(current as RoomCamera | null | undefined) ?? null} onChange={set} />;
    case 'cut':
      return (
        <div className="field">
          <span>{label}</span>
          <Segmented<'glide' | 'cut'>
            value={current ? 'cut' : 'glide'}
            onChange={(v) => set(v === 'cut')}
            options={[
              { value: 'glide', label: t('cameraGlide') },
              { value: 'cut', label: t('cameraCutNow') },
            ]}
          />
        </div>
      );
  }
}

/** «Сменить камеру»'s camera: the same fields as «Атмосфера → Камера», «камера комнаты» first. */
function CameraFieldIn(props: { label: string; value: RoomCamera | null; onChange(camera: RoomCamera | null): void }) {
  const game = useContext(EditorGameContext);
  return game ? <CameraEditor game={game} camera={props.value} roomOption label={props.label} onChange={props.onChange} /> : null;
}

/** One of the room's indicators, by its words and object («Кофе» - Стойка), or all of them. */
function HudPickField(props: { label: string; value: string; onChange(key: string): void }) {
  const { t } = useI18n();
  const objects = useRoomObjects(useContext(EditorGameContext)!);
  const huds = collectHuds(objects);
  const name = (id: string) => objects.find((o) => o.id === id)?.name ?? '?';
  const options = [
    ...huds.map((h) => ({ value: h.key, label: `«${h.caption || '?'}» - ${name(h.objectId)}` })),
    ...(props.value !== '*' && !huds.some((h) => h.key === props.value) ? [{ value: props.value, label: `«${props.value}»` }] : []),
    { value: '*', label: t('hud_all') },
  ];
  return <Select<string> label={props.label} value={props.value} options={options} onChange={props.onChange} />;
}

/** One of the room's NPCs' dialogues, named with its NPC ("Бариста · Привет"). */
function NpcStateFieldIn(props: { label: string; value: string; onChange(id: string): void }) {
  const game = useContext(EditorGameContext);
  return game ? <NpcStateField {...props} game={game} /> : null;
}

/** One of the room's NPCs' states, «Бариста · Варит кофе». */
function NpcStateField(props: { label: string; value: string; onChange(id: string): void; game: GameSession }) {
  const { t } = useI18n();
  const objects = useRoomObjects(props.game);
  const options = objects.flatMap((o) => (o.kind === 'npc' ? o.npc.brain.states.map((s) => ({ value: s.id, label: `${o.name} · ${s.name}` })) : []));
  if (!options.length) return <span className="tiny muted">{t('noNpcs')}</span>;
  const value = options.some((o) => o.value === props.value) ? props.value : '';
  return <Select label={props.label} value={value} options={[...(value ? [] : [{ value: '', label: '...' }]), ...options]} onChange={props.onChange} />;
}

function DialogueFieldIn(props: { label: string; value: string; onChange(id: string): void }) {
  const game = useContext(EditorGameContext);
  return game ? <DialogueField {...props} game={game} /> : null;
}

function DialogueField(props: { label: string; value: string; onChange(id: string): void; game: GameSession }) {
  const { t } = useI18n();
  const objects = useRoomObjects(props.game);
  const options = objects.flatMap((o) => (o.kind === 'npc' ? o.npc.brain.dialogues.map((d) => ({ value: d.id, label: `${o.name} · ${d.name}` })) : []));
  if (!options.length) return <span className="tiny muted">{t('noDialogues')}</span>;
  const value = options.some((o) => o.value === props.value) ? props.value : '';
  return <Select label={props.label} value={value} options={[...(value ? [] : [{ value: '', label: '...' }]), ...options]} onChange={props.onChange} />;
}

function AchievementFieldIn(props: { label: string; value: string; onChange(id: string): void }) {
  const game = useContext(EditorGameContext);
  return game ? <AchievementField {...props} game={game} /> : null;
}

function RouteFieldIn(props: { label: string; value: FloorPoint[]; loop: boolean; onChange(v: FloorPoint[]): void }) {
  const game = useContext(EditorGameContext);
  return game ? <RouteField {...props} game={game} /> : null;
}

/** The rule builder's game reaches the object picker through the context it provides. */
function ObjectRefFieldIn(props: { label: string; value: string; onChange(id: string): void }) {
  const game = useContext(EditorGameContext);
  return game ? <ObjectRefField {...props} game={game} /> : null;
}

function SignalField(props: { label: string; value: string; onChange(v: string): void }) {
  const { t } = useI18n();
  const signals = useContext(SignalsContext);
  // Spaces would make "кофе готов" and "кофе  готов" two signals: the name keeps to one word.
  return <SuggestField label={props.label} value={props.value} suggestions={signals} maxLength={LIMITS.maxSignalName} placeholder={t('signalPlaceholder')} onChange={(v) => props.onChange(v.replace(/\s+/g, '_'))} />;
}

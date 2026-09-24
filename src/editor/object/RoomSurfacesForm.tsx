import { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_IMAGE_BYTES } from '../../config/character';
import { SURFACE } from '../../config/render';
import type { GameSession } from '../../game/GameSession';
import { useI18n, type MessageKey } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import type { RoomSurfaces, SurfaceLook, WallId } from '../../types/subspace';
import { WALL_IDS } from '../../types/subspace';
import { DropZone } from '../../ui/dnd';
import { Button, Note, Section, Slider, Toggle } from '../../ui/primitives/controls';
import { pickFile } from '../../utils/download';
import { debounce } from '../../utils/timing';
import { inspectImage } from '../imageValidation';
import { useAssetUrl } from '../useAssetUrl';

/** Same pacing as object edits: sliders stream, remote echoes of our own edits don't jump back. */
const SEND_DEBOUNCE_MS = 90;
const LOCAL_EDIT_GRACE_MS = 600;

/** The picker needs some colour to start from; the default tone is near-white anyway. */
const PICKER_START = '#ffffff';

/** One surface: a colour, a tiled picture, or both (the colour tints the picture). */
function LookEditor(props: { look: SurfaceLook; onChange(look: SurfaceLook): void; assets: AssetStore; repeatHint: MessageKey }) {
  const { t } = useI18n();
  const { look, onChange, assets } = props;
  const url = useAssetUrl(assets, look.texture);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const uploadFile = async (file: File) => {
    setBusy(true);
    try {
      const info = await inspectImage(file);
      if (!info.ok) return setProblem(info.reason === 'tooBig' ? t('fileTooBig', { mb: Math.round(MAX_IMAGE_BYTES / 1048576) }) : t('imageUnreadable'));
      const meta = await assets.importFile(file, file.name, 'image');
      setProblem(null);
      onChange({ ...look, texture: meta.id });
    } catch {
      setProblem(t('imageUnreadable'));
    } finally {
      setBusy(false);
    }
  };

  const upload = async () => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (file) await uploadFile(file);
  };

  return (
    <div className="stack-sm">
      <div className="row">
        <span className="small grow">{t('surfaceColor')}</span>
        <input
          type="color"
          className="color-input"
          aria-label={t('surfaceColor')}
          value={look.color ?? PICKER_START}
          onChange={(e) => onChange({ ...look, color: e.target.value })}
        />
        <Button size="sm" variant="ghost" disabled={!look.color} onClick={() => onChange({ ...look, color: null })}>
          {t('surfaceColorReset')}
        </Button>
      </div>
      <DropZone className="row" kinds={['image']} disabled={busy} hint={t('dropImage')} onFiles={([f]) => void uploadFile(f!)} onReject={() => setProblem(t('imageUnreadable'))}>
        <div className="thumb">{url ? <img src={url} alt="" /> : <span />}</div>
        <div className="stack-sm grow">
          <span className="small">{look.texture ? t('surfaceTexture') : t('surfaceNoTexture')}</span>
          <div className="row-wrap">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void upload()}>
              {busy ? t('imageProcessing') : look.texture ? t('replaceImage') : t('uploadImage')}
            </Button>
            {look.texture && !busy && (
              <Button size="sm" variant="ghost" onClick={() => onChange({ ...look, texture: null })}>
                {t('removeImage')}
              </Button>
            )}
          </div>
          <span className="tiny muted">{t('orDragHere')}</span>
        </div>
      </DropZone>
      {look.texture && (
        <>
          <Slider label={t('surfaceRepeat')} value={look.repeat} min={SURFACE.minRepeat} max={SURFACE.maxRepeat} step={1} format={(v) => `×${v}`} onChange={(repeat) => onChange({ ...look, repeat })} />
          <span className="tiny muted">{t(props.repeatHint)}</span>
          <Toggle label={t('pixelArt')} checked={look.pixelArt} onChange={(pixelArt) => onChange({ ...look, pixelArt })} />
          {look.color && <span className="tiny muted">{t('surfaceTintHint')}</span>}
        </>
      )}
      {problem && <Note tone="error">{problem}</Note>}
    </div>
  );
}

/**
 * The room itself: floor, walls and ceiling — each a colour or a picture laid in tiles. The walls
 * share one look; any wall can be given its own.
 */
export function RoomSurfacesForm(props: { game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const client = props.game.session.client;
  const [draft, setDraft] = useState<RoomSurfaces>(() => client.state.subspace.surfaces);
  const lastLocalEdit = useRef(0);
  const send = useMemo(() => debounce((s: RoomSurfaces) => client.setSurfaces(s), SEND_DEBOUNCE_MS), [client]);

  useEffect(() => {
    const sync = () => {
      if (Date.now() - lastLocalEdit.current < LOCAL_EDIT_GRACE_MS) return;
      setDraft(client.state.subspace.surfaces);
    };
    const a = client.state.events.on('op', ({ op }) => op.op === 'surfacesSet' && sync());
    const b = client.state.events.on('reset', sync);
    return () => {
      a();
      b();
      send.flush();
    };
  }, [client, send]);

  const set = (next: RoomSurfaces) => {
    lastLocalEdit.current = Date.now();
    setDraft(next);
    send(next);
  };

  const setWall = (id: WallId, look: SurfaceLook | null) => {
    const wallOverrides = { ...draft.wallOverrides };
    if (look) wallOverrides[id] = look;
    else delete wallOverrides[id];
    set({ ...draft, wallOverrides });
  };

  return (
    <div className="stack-sm">
      <span className="tiny muted">{t('surfacesHint')}</span>
      <Section title={t('surface_floor')} defaultOpen>
        <LookEditor look={draft.floor} onChange={(floor) => set({ ...draft, floor })} assets={props.assets} repeatHint="surfaceRepeatHint" />
      </Section>
      <Section title={t('surface_walls')}>
        <LookEditor look={draft.walls} onChange={(walls) => set({ ...draft, walls })} assets={props.assets} repeatHint="surfaceRepeatHint" />
        <hr className="divider" />
        <span className="tiny muted">{t('surfaceOwnWallHint')}</span>
        {WALL_IDS.map((id) => {
          const own = draft.wallOverrides[id];
          return (
            <div key={id} className="stack-sm">
              <Toggle label={t('surfaceOwnWall', { wall: t(`wall_${id}` as MessageKey) })} checked={!!own} onChange={(on) => setWall(id, on ? { ...draft.walls } : null)} />
              {own && <LookEditor look={own} onChange={(look) => setWall(id, look)} assets={props.assets} repeatHint="surfaceRepeatHintWall" />}
            </div>
          );
        })}
      </Section>
      <Section title={t('surface_ceiling')}>
        <LookEditor look={draft.ceiling} onChange={(ceiling) => set({ ...draft, ceiling })} assets={props.assets} repeatHint="surfaceRepeatHint" />
      </Section>
    </div>
  );
}

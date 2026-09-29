import { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_SHEET_FRAMES } from '../../config/character';
import { SURFACE } from '../../config/render';
import type { GameSession } from '../../game/GameSession';
import { useI18n, type MessageKey } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import type { RemovableSurface, RoomSurfaces, SkyFace, SkyLook, SurfaceLook, WallId } from '../../types/subspace';
import { WALL_IDS } from '../../types/subspace';
import { Button, NumberField, Section, Segmented, Slider, Toggle } from '../../ui/primitives/controls';
import { debounce } from '../../utils/timing';
import { isAnimatedGif } from './hitboxCompute';
import { ImagePicker } from './ImagePicker';

/** Same pacing as object edits: sliders stream, remote echoes of our own edits don't jump back. */
const SEND_DEBOUNCE_MS = 90;
const LOCAL_EDIT_GRACE_MS = 600;

/** The picker needs some colour to start from; the default tone is near-white anyway. */
const PICKER_START = '#ffffff';

/** A colour with a way back to the default near-white. */
function ColorRow(props: { color: string | null; onChange(color: string | null): void }) {
  const { t } = useI18n();
  return (
    <div className="row">
      <span className="small grow">{t('surfaceColor')}</span>
      <input type="color" className="color-input" aria-label={t('surfaceColor')} value={props.color ?? PICKER_START} onChange={(e) => props.onChange(e.target.value)} />
      <Button size="sm" variant="ghost" disabled={!props.color} onClick={() => props.onChange(null)}>
        {t('surfaceColorReset')}
      </Button>
    </div>
  );
}

/** One surface: a colour, a tiled picture, or both (the colour tints the picture). */
function LookEditor(props: { look: SurfaceLook; onChange(look: SurfaceLook): void; assets: AssetStore; repeatHint: MessageKey }) {
  const { t } = useI18n();
  const { look, onChange } = props;

  return (
    <div className="stack-sm">
      <ColorRow color={look.color} onChange={(color) => onChange({ ...look, color })} />
      <ImagePicker assetId={look.texture} onChange={(texture) => onChange({ ...look, texture })} assets={props.assets} label={t('surfaceTexture')} emptyLabel={t('surfaceNoTexture')} />
      {look.texture && (
        <>
          <Slider label={t('surfaceRepeat')} value={look.repeat} min={SURFACE.minRepeat} max={SURFACE.maxRepeat} step={1} format={(v) => `×${v}`} onChange={(repeat) => onChange({ ...look, repeat })} />
          <span className="tiny muted">{t(props.repeatHint)}</span>
          <Toggle label={t('pixelArt')} checked={look.pixelArt} onChange={(pixelArt) => onChange({ ...look, pixelArt })} />
          <FramesEditor look={look} onChange={onChange} assets={props.assets} />
          {look.color && <span className="tiny muted">{t('surfaceTintHint')}</span>}
        </>
      )}
    </div>
  );
}

/** An animated surface: a GIF plays by itself; any other picture can be a sheet of frames. */
function FramesEditor(props: { look: SurfaceLook; onChange(look: SurfaceLook): void; assets: AssetStore }) {
  const { t } = useI18n();
  const { look, onChange } = props;
  const [gif, setGif] = useState(false);
  useEffect(() => {
    let alive = true;
    setGif(false);
    if (look.texture) void isAnimatedGif(props.assets, look.texture).then((g) => alive && setGif(g));
    return () => {
      alive = false;
    };
  }, [props.assets, look.texture]);

  if (gif) return <span className="tiny muted">{t('gifAnimated')}</span>;
  const frames = look.frames ?? 1;
  return (
    <>
      <NumberField label={t('sheetFrames')} value={frames} min={1} max={MAX_SHEET_FRAMES} step={1} onChange={(v) => onChange({ ...look, frames: Math.round(v) })} />
      {frames > 1 && (
        <>
          <Toggle label={t('sheetVertical')} checked={!!look.vertical} onChange={(vertical) => onChange({ ...look, vertical })} />
          <Slider label={t('fps')} value={look.fps ?? SURFACE.defaultFps} min={1} max={30} step={1} format={String} onChange={(fps) => onChange({ ...look, fps })} />
        </>
      )}
      <span className="tiny muted">{t('surfaceFramesHint')}</span>
    </>
  );
}

/** Cube faces in the order people think of them: up, around, down. */
const FACE_ORDER: readonly SkyFace[] = ['top', 'north', 'east', 'south', 'west', 'bottom'];

/** What surrounds the room: a colour, a 360° panorama or six pictures of a cube. */
function SkyEditor(props: { sky: SkyLook; onChange(sky: SkyLook): void; assets: AssetStore }) {
  const { t } = useI18n();
  const { sky, onChange } = props;
  return (
    <div className="stack-sm">
      <span className="tiny muted">{t('skyHint')}</span>
      <ColorRow color={sky.color} onChange={(color) => onChange({ ...sky, color })} />
      <Segmented<SkyLook['kind']>
        value={sky.kind}
        onChange={(kind) => onChange({ ...sky, kind })}
        options={[
          { value: 'color', label: t('sky_color') },
          { value: 'panorama', label: t('sky_panorama') },
          { value: 'cube', label: t('sky_cube') },
        ]}
      />
      {sky.kind === 'panorama' && (
        <>
          <ImagePicker assetId={sky.panorama} onChange={(panorama) => onChange({ ...sky, panorama })} assets={props.assets} label={t('skyPanorama')} emptyLabel={t('skyNoPicture')} />
          <span className="tiny muted">{t('skyPanoramaHint')}</span>
        </>
      )}
      {sky.kind === 'cube' && (
        <>
          <span className="tiny muted">{t('skyCubeHint')}</span>
          {FACE_ORDER.map((face) => {
            const name = t(`skyFace_${face}` as MessageKey);
            return (
              <ImagePicker
                key={face}
                assetId={sky.cube[face]}
                onChange={(id) => onChange({ ...sky, cube: { ...sky.cube, [face]: id } })}
                assets={props.assets}
                label={name}
                emptyLabel={t('skyFaceEmpty', { face: name })}
              />
            );
          })}
        </>
      )}
    </div>
  );
}

/**
 * The room itself: floor, walls and ceiling — each a colour or a picture laid in tiles. The walls
 * share one look; any wall can be given its own. The ceiling and any wall can be taken away, and
 * whatever is then seen around the room can be a colour or a sky.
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
    // Before an undo: send what is still in flight, then show what the room becomes.
    const c = client.history.events.on('flush', () => {
      send.flush();
      lastLocalEdit.current = 0;
    });
    return () => {
      a();
      b();
      c();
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

  const removed = (id: RemovableSurface) => draft.removed.includes(id);
  const setRemoved = (ids: readonly RemovableSurface[], on: boolean) => {
    const rest = draft.removed.filter((r) => !ids.includes(r));
    set({ ...draft, removed: on ? [...rest, ...ids] : rest });
  };
  const standing = WALL_IDS.filter((id) => !removed(id));

  return (
    <div className="stack-sm">
      <span className="tiny muted">{t('surfacesHint')}</span>
      <Section title={t('surface_floor')} defaultOpen>
        <LookEditor look={draft.floor} onChange={(floor) => set({ ...draft, floor })} assets={props.assets} repeatHint="surfaceRepeatHint" />
      </Section>
      <Section title={t('surface_walls')}>
        <Toggle label={t('surfaceRemoveWalls')} checked={standing.length === 0} onChange={(on) => setRemoved(WALL_IDS, on)} />
        {standing.length === 0 ? (
          <span className="tiny muted">{t('surfaceNoWallsHint')}</span>
        ) : (
          <>
            <span className="tiny muted">{t('surfaceStandingWalls')}</span>
            <div className="grid-2">
              {WALL_IDS.map((id) => (
                <Toggle key={id} label={t(`wall_${id}` as MessageKey)} checked={!removed(id)} onChange={(on) => setRemoved([id], !on)} />
              ))}
            </div>
            <hr className="divider" />
            <LookEditor look={draft.walls} onChange={(walls) => set({ ...draft, walls })} assets={props.assets} repeatHint="surfaceRepeatHint" />
            <hr className="divider" />
            <span className="tiny muted">{t('surfaceOwnWallHint')}</span>
            {standing.map((id) => {
              const own = draft.wallOverrides[id];
              return (
                <div key={id} className="stack-sm">
                  <Toggle label={t('surfaceOwnWall', { wall: t(`wall_${id}` as MessageKey) })} checked={!!own} onChange={(on) => setWall(id, on ? { ...draft.walls } : null)} />
                  {own && <LookEditor look={own} onChange={(look) => setWall(id, look)} assets={props.assets} repeatHint="surfaceRepeatHintWall" />}
                </div>
              );
            })}
          </>
        )}
      </Section>
      <Section title={t('surface_ceiling')}>
        <Toggle label={t('surfaceRemoveCeiling')} checked={removed('ceiling')} onChange={(on) => setRemoved(['ceiling'], on)} />
        {!removed('ceiling') && <LookEditor look={draft.ceiling} onChange={(ceiling) => set({ ...draft, ceiling })} assets={props.assets} repeatHint="surfaceRepeatHint" />}
      </Section>
      <Section title={t('surface_sky')}>
        <SkyEditor sky={draft.sky} onChange={(sky) => set({ ...draft, sky })} assets={props.assets} />
      </Section>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameSession } from '../../game/GameSession';
import { useI18n, type MessageKey } from '../../i18n';
import type { AmbienceFog, AmbienceLight, AmbienceParticles, CameraSide, FogMode, ParticleKind, RoomAmbience, RoomCamera, RoomCameraMode, RoomShadeBan } from '../../types/subspace';
import { CAMERA_SIDES, PARTICLE_KINDS, ROOM_CAMERA_MODES } from '../../types/subspace';
import { CAMERA_LIMITS, isFlatMode, resolveRoomCamera, tiltLimits, withCamera } from '../../model/roomCamera';
import type { AssetStore } from '../../storage/AssetStore';
import { Button, NumberField, Section, Segmented, Select, Slider, Toggle } from '../../ui/primitives/controls';
import { shapeOf } from '../../model/roomShape';
import { PickButton, useCoordMarkers } from './useCoordMarkers';
import { round } from './SpawnSection';
import { debounce } from '../../utils/timing';
import { ColorField } from './FieldEditor';
import { ImagePicker } from './ImagePicker';

/** Same pacing as the surfaces: sliders stream, remote echoes of our own edits don't jump back. */
const SEND_DEBOUNCE_MS = 90;
const LOCAL_EDIT_GRACE_MS = 600;

const percent = (v: number) => `${Math.round(v * 100)}%`;

function FogEditor(props: { fog: AmbienceFog; onChange(fog: AmbienceFog): void }) {
  const { t } = useI18n();
  const { fog, onChange } = props;
  return (
    <div className="stack-sm">
      <Segmented<FogMode>
        value={fog.mode}
        onChange={(mode) => onChange({ ...fog, mode })}
        options={(['off', 'linear', 'dense'] as const).map((m) => ({ value: m, label: t(`fog_${m}`) }))}
      />
      {fog.mode !== 'off' && (
        <>
          <ColorField label={t('field_color')} value={fog.color} auto={t('color_sky')} onChange={(color) => onChange({ ...fog, color })} />
          <Slider label={t('field_density')} value={fog.density} min={0} max={1} step={0.01} format={percent} onChange={(density) => onChange({ ...fog, density })} />
          <Slider label={t('field_fogNear')} value={fog.near} min={0} max={20} step={0.5} format={(v) => String(v)} onChange={(near) => onChange({ ...fog, near })} />
        </>
      )}
    </div>
  );
}

function LightEditor(props: { light: AmbienceLight; onChange(light: AmbienceLight): void }) {
  const { t } = useI18n();
  const { light, onChange } = props;
  return (
    <div className="stack-sm">
      <Slider label={t('field_brightness')} value={light.brightness} min={0} max={1} step={0.01} format={percent} onChange={(brightness) => onChange({ ...light, brightness })} />
      <ColorField label={t('field_tint')} value={light.tint} onChange={(tint) => onChange({ ...light, tint: tint ?? '#ffffff' })} />
      <Slider label={t('field_vignette')} value={light.vignette} min={0} max={1} step={0.01} format={percent} onChange={(vignette) => onChange({ ...light, vignette })} />
      <Toggle label={t('ambienceSkyDims')} checked={light.sky} onChange={(sky) => onChange({ ...light, sky })} />
    </div>
  );
}

/** Both boxes empty is the room as it always was: the field is left out, not kept as two falses. */
function withShadeBan(a: RoomAmbience, ban: RoomShadeBan): RoomAmbience {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- taken out, the rest is kept
  const { shadeBan: _old, ...rest } = a;
  return ban.corners || ban.ssao ? { ...rest, shadeBan: ban } : rest;
}

/** What the player may not turn on in «Настройки графики» here: for rooms where dark seams spoil the picture (pixel art). */
function ShadeBanEditor(props: { ban: RoomShadeBan | undefined; onChange(ban: RoomShadeBan): void }) {
  const { t } = useI18n();
  const ban = props.ban ?? { corners: false, ssao: false };
  return (
    <div className="stack-sm">
      <Toggle label={t('ambienceBanCorners')} checked={ban.corners} onChange={(corners) => props.onChange({ ...ban, corners })} />
      <Toggle label={t('ambienceBanSsao')} checked={ban.ssao} onChange={(ssao) => props.onChange({ ...ban, ssao })} />
      <span className="tiny muted">{t('ambienceBanHint')}</span>
    </div>
  );
}

const times = (v: number) => `×${v.toFixed(1)}`;

/** How near and far players may zoom (equal: locked) and whether they may step into the eyes. Every mode has it. */
function ZoomEditor(props: { camera: RoomCamera; onChange(camera: RoomCamera): void }) {
  const { t } = useI18n();
  const r = resolveRoomCamera(props.camera);
  const L = CAMERA_LIMITS.zoom;
  // Each handle pushes the other along rather than crossing it.
  const setMin = (min: number) => props.onChange({ ...props.camera, zoom: { min, max: Math.max(min, r.zoom.max) } });
  const setMax = (max: number) => props.onChange({ ...props.camera, zoom: { min: Math.min(max, r.zoom.min), max } });
  return (
    <>
      <Slider label={t('field_zoomNear')} value={r.zoom.min} min={L.min} max={L.max} step={L.step} format={times} onChange={setMin} />
      <Slider label={t('field_zoomFar')} value={r.zoom.max} min={L.min} max={L.max} step={L.step} format={times} onChange={setMax} />
      <Toggle label={t('cameraFirstPerson')} checked={r.firstPerson} onChange={(firstPerson) => props.onChange({ ...props.camera, firstPerson })} />
    </>
  );
}

const deg = (v: number) => `${Math.round(v)}°`;
const toDeg = (rad: number) => Math.round((rad * 180) / Math.PI);

/** The fixed camera: taken from the editor's view and tuned by angles. */
function FixedEditor(props: { game: GameSession; camera: RoomCamera; preview: boolean; onChange(camera: RoomCamera): void }) {
  const { t } = useI18n();
  const { game, camera, onChange } = props;
  const r = resolveRoomCamera(camera);
  const box = shapeOf(game.session.client.state.subspace.room).box;
  const L = CAMERA_LIMITS;
  useCoordMarkers(game, r.follow ? null : [{ kind: 'floor', x: r.look.x, z: r.look.z, label: t('marker_cameraLook'), tone: 'object' }]);
  return (
    <>
      {/* The preview shows the camera itself: there is no editor's view to take then. */}
      <Button size="sm" disabled={props.preview} onClick={() => onChange({ ...camera, ...game.cameraViewNow() })}>
        {t('cameraTakeView')}
      </Button>
      <Slider label={t('field_cameraYaw')} value={toDeg(r.yaw)} min={-180} max={180} step={1} format={deg} onChange={(yaw) => onChange({ ...camera, yaw })} />
      <Slider label={t('field_cameraTilt')} value={toDeg(r.pitch)} min={L.pitch.min} max={L.pitch.max} step={1} format={deg} onChange={(pitch) => onChange({ ...camera, pitch })} />
      <Slider label={t('field_cameraDistance')} value={r.distance} min={L.distance.min} max={L.distance.max} step={0.5} format={(v) => String(v)} onChange={(distance) => onChange({ ...camera, distance })} />
      <Slider label={t('field_cameraFov')} value={r.fov} min={L.fov.min} max={L.fov.max} step={1} format={deg} onChange={(fov) => onChange({ ...camera, fov })} />
      <Toggle label={t('cameraFollow')} checked={r.follow} onChange={(follow) => onChange({ ...camera, follow })} />
      {!r.follow && (
        <>
          <span className="tiny muted">{t('field_cameraLook')}</span>
          <PickButton game={game} what="floor" tone="object" onPick={(p) => p.kind === 'floor' && onChange({ ...camera, look: { x: round(p.x), z: round(p.z) } })} />
          <div className="grid-2">
            <NumberField label="X" value={r.look.x} min={box.minX} max={box.maxX} step={0.1} onChange={(x) => onChange({ ...camera, look: { ...r.look, x } })} />
            <NumberField label="Z" value={r.look.z} min={box.minZ} max={box.maxZ} step={0.1} onChange={(z) => onChange({ ...camera, look: { ...r.look, z } })} />
          </div>
        </>
      )}
    </>
  );
}

/**
 * How players look at the room; the editor keeps its own free camera. A rule's «Сменить камеру» uses it
 * too, with `roomOption`: «камера комнаты» first in the list (null: back to the room's own).
 */
export function CameraEditor(props: {
  game: GameSession;
  camera: RoomCamera | null | undefined;
  onChange(camera: RoomCamera | null): void;
  roomOption?: boolean;
  label?: string;
}) {
  const { t } = useI18n();
  const { game } = props;
  const isRoom = props.roomOption && props.camera === null;
  const camera = props.camera ?? { mode: 'normal' };
  const r = resolveRoomCamera(camera);
  const tilt = tiltLimits(camera.mode);
  const onSide = (side: CameraSide, mode: RoomCameraMode) => game.showCameraSide(side, mode);
  // Each flat view has its own «Наклон» range: a new mode starts from its own.
  const setMode = (mode: RoomCameraMode | 'room') => {
    if (mode === 'room') return props.onChange(null);
    const rest = { ...camera };
    delete rest.tilt;
    props.onChange({ ...rest, mode });
    if (isFlatMode(mode)) onSide(r.side, mode);
  };
  const modes = ROOM_CAMERA_MODES.map((m) => ({ value: m as RoomCameraMode | 'room', label: t(`camera_${m}`) }));
  // «Предпросмотр»: the editor's camera shows this one (the room's own for «камера комнаты») and follows
  // every change of the fields; off, or the form gone, the editor gets its own camera back.
  const [preview, setPreview] = useState(previewOn);
  const shown = JSON.stringify(isRoom ? (game.session.client.state.subspace.ambience.camera ?? { mode: 'normal' }) : camera);
  useEffect(() => {
    game.previewCamera(preview ? (JSON.parse(shown) as RoomCamera) : null);
  }, [game, preview, shown]);
  useEffect(() => () => game.previewCamera(null), [game]);
  const togglePreview = (on: boolean) => {
    previewOn = on;
    setPreview(on);
  };
  return (
    <div className="stack-sm">
      <Toggle label={t('cameraPreviewToggle')} checked={preview} onChange={togglePreview} />
      <Select<RoomCameraMode | 'room'>
        label={props.label ?? t('field_cameraView')}
        className="dd-sketch"
        value={isRoom ? 'room' : camera.mode}
        options={props.roomOption ? [{ value: 'room', label: t('camera_room') }, ...modes] : modes}
        onChange={setMode}
      />
      {isRoom ? null : (
        <CameraFields game={game} camera={camera} preview={preview} onChange={props.onChange} onSide={onSide} tilt={tilt} />
      )}
    </div>
  );
}

/** Whether «Предпросмотр» was last left on (kept while the page is open, for the next camera form). */
let previewOn = false;

function CameraFields(props: { game: GameSession; camera: RoomCamera; preview: boolean; onChange(camera: RoomCamera): void; onSide(side: CameraSide, mode: RoomCameraMode): void; tilt: { min: number; max: number } }) {
  const { t } = useI18n();
  const { camera, tilt } = props;
  const r = resolveRoomCamera(camera);
  return (
    <>
      {isFlatMode(camera.mode) && (
        <>
          <Select<CameraSide>
            label={t('field_cameraSide')}
            value={r.side}
            options={CAMERA_SIDES.map((s) => ({ value: s, label: t(`side_${s}`) }))}
            onChange={(side) => {
              props.onChange({ ...camera, side });
              props.onSide(side, camera.mode);
            }}
          />
          <Slider label={t('field_cameraTilt')} value={r.tilt} min={tilt.min} max={tilt.max} step={1} format={(v) => `${Math.round(v)}°`} onChange={(tilt) => props.onChange({ ...camera, tilt })} />
          <Toggle label={t('cameraPlayersTurn')} checked={r.turn} onChange={(turn) => props.onChange({ ...camera, turn })} />
        </>
      )}
      {camera.mode === 'fixed' && <FixedEditor game={props.game} camera={camera} preview={props.preview} onChange={props.onChange} />}
      {camera.mode !== 'first' && <ZoomEditor camera={camera} onChange={props.onChange} />}
    </>
  );
}

function ParticlesEditor(props: { particles: AmbienceParticles; onChange(p: AmbienceParticles): void; assets: AssetStore }) {
  const { t } = useI18n();
  const { particles: p, onChange } = props;
  return (
    <div className="stack-sm">
      <Select<ParticleKind>
        label={t('field_particles')}
        value={p.kind}
        options={PARTICLE_KINDS.map((k) => ({ value: k, label: t(`particles_${k}` as MessageKey) }))}
        onChange={(kind) => onChange({ ...p, kind })}
      />
      {p.kind !== 'none' && (
        <>
          <Slider label={t('field_density')} value={p.density} min={0} max={1} step={0.01} format={percent} onChange={(density) => onChange({ ...p, density })} />
          <ColorField label={t('field_color')} value={p.color} auto={t('color_kind')} onChange={(color) => onChange({ ...p, color })} />
          <Slider label={t('field_speed')} value={p.speed} min={0.1} max={3} step={0.1} format={(v) => `×${v.toFixed(1)}`} onChange={(speed) => onChange({ ...p, speed })} />
          <Slider label={t('field_wind')} value={p.wind} min={-1} max={1} step={0.05} format={(v) => v.toFixed(2)} onChange={(wind) => onChange({ ...p, wind })} />
          <Slider label={t('field_particleSize')} value={p.size} min={0.2} max={5} step={0.1} format={(v) => `×${v.toFixed(1)}`} onChange={(size) => onChange({ ...p, size })} />
          <ImagePicker assetId={p.texture} onChange={(texture) => onChange({ ...p, texture })} assets={props.assets} label={t('field_particleTexture')} emptyLabel={t('surfaceNoTexture')} />
          <span className="tiny muted">{t('particleTextureHint')}</span>
        </>
      )}
    </div>
  );
}

/**
 * The room's air: fog, how light it is, and what floats about (the kind's own shape or an uploaded
 * picture). Interactions can change it later on the fly.
 */
export function RoomAmbienceForm(props: { game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const [draft, set] = useAmbienceDraft(props.game);

  return (
    <div className="stack-sm">
      <Section title={t('ambience_light')} help="ambienceLight" defaultOpen>
        <LightEditor light={draft.light} onChange={(light) => set({ ...draft, light })} />
        <ShadeBanEditor ban={draft.shadeBan} onChange={(shadeBan) => set(withShadeBan(draft, shadeBan))} />
      </Section>
      <Section title={t('ambience_fog')} help="ambienceFog">
        <FogEditor fog={draft.fog} onChange={(fog) => set({ ...draft, fog })} />
      </Section>
      <Section title={t('ambience_particles')} help="ambienceParticles">
        <ParticlesEditor particles={draft.particles} onChange={(particles) => set({ ...draft, particles })} assets={props.assets} />
      </Section>
    </div>
  );
}

/** The room editor's «Камера» tab: how players look at the room. */
export function RoomCameraForm(props: { game: GameSession }) {
  const [draft, set] = useAmbienceDraft(props.game);
  return (
    <div className="stack-sm room-camera-form">
      <CameraEditor game={props.game} camera={draft.camera} onChange={(camera) => set(withCamera(draft, camera ?? { mode: 'normal' }))} />
    </div>
  );
}

/**
 * The room's ambience as being edited: sliders stream it out (debounced), and a change from elsewhere
 * (another editor, a rule, an undo) comes in unless this form was just touched.
 */
function useAmbienceDraft(game: GameSession): [RoomAmbience, (next: RoomAmbience) => void] {
  const client = game.session.client;
  const [draft, setDraft] = useState<RoomAmbience>(() => client.state.subspace.ambience);
  const lastLocalEdit = useRef(0);
  const send = useMemo(() => debounce((a: RoomAmbience) => client.setAmbience(a), SEND_DEBOUNCE_MS), [client]);

  useEffect(() => {
    const sync = () => {
      if (Date.now() - lastLocalEdit.current < LOCAL_EDIT_GRACE_MS) return;
      setDraft(client.state.subspace.ambience);
    };
    const a = client.state.events.on('op', ({ op }) => op.op === 'ambienceSet' && sync());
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

  const set = (next: RoomAmbience) => {
    lastLocalEdit.current = Date.now();
    setDraft(next);
    send(next);
  };
  return [draft, set];
}

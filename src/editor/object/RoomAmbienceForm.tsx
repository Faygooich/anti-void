import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameSession } from '../../game/GameSession';
import { useI18n, type MessageKey } from '../../i18n';
import type { AmbienceFog, AmbienceLight, AmbienceParticles, FogMode, ParticleKind, RoomAmbience, RoomShadeBan } from '../../types/subspace';
import { PARTICLE_KINDS } from '../../types/subspace';
import type { AssetStore } from '../../storage/AssetStore';
import { Section, Segmented, Select, Slider, Toggle } from '../../ui/primitives/controls';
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
  const client = props.game.session.client;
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

import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { normalizeHandle } from '../../model/handle';
import { blinkieAction } from '../../model/subspace';
import type { InteractionAction } from '../../types/interaction';
import type { GameSession } from '../../game/GameSession';
import type { SubspaceObject } from '../../types/subspace';
import { Note, NumberField, Section, Segmented, TextField, Toggle } from '../../ui/primitives/controls';
import { round } from './SpawnSection';
import { PickButton, useArrivalLabel, useCoordMarkers } from './useCoordMarkers';

type GoTo = Extract<InteractionAction, { type: 'goToSubspace' }>;

/** How long typing has to pause before the @id is looked up. */
const LOOKUP_DELAY_MS = 450;

/** A Blinkie's own settings: where it leads and where you come out. Edits its "go to" action in place. */
export function BlinkieSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void; game: GameSession }) {
  const { t } = useI18n();
  const app = useApp();
  const { obj, set } = props;
  const action = blinkieAction(obj);
  const handle = action ? normalizeHandle(action.handle) : null;
  const [missing, setMissing] = useState<string | null>(null);
  const toMenu = !!action?.toMenu;
  const arrival = useArrivalLabel(props.game, action?.handle ?? '');
  useCoordMarkers(props.game, action?.customArrival && !toMenu ? [{ kind: 'floor', x: action.x, z: action.z, label: arrival.label, tone: 'arrival' }] : null);

  useEffect(() => {
    if (!handle || toMenu) return;
    let live = true;
    const timer = setTimeout(() => {
      void app.isHandleFree(handle).then((free) => live && setMissing(free ? handle : null));
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [app, handle, toMenu]);

  if (!action) return null;
  const edit = (patch: Partial<GoTo>) =>
    set({ ...obj, rules: obj.rules.map((r) => ({ ...r, actions: r.actions.map((a) => (a === action ? { ...a, ...patch } : a)) })) });
  const raw = action.handle.trim();

  return (
    <Section title={t('blinkieObject')} defaultOpen>
      <Segmented
        value={toMenu ? 'menu' : 'subspace'}
        options={[
          { value: 'subspace', label: t('blinkieToSubspace') },
          { value: 'menu', label: t('blinkieToMenu') },
        ]}
        onChange={(v) => edit({ toMenu: v === 'menu' })}
      />
      {toMenu ? (
        <span className="tiny muted">{t('blinkieToMenuHint')}</span>
      ) : (
        <>
          <TextField label={t('blinkieTarget')} value={action.handle} maxLength={40} placeholder="@matiya" onChange={(v) => edit({ handle: v })} />
          {raw && !handle ? (
            <Note tone="error">{t('blinkieBadHandle')}</Note>
          ) : handle && missing === handle ? (
            <Note>{t('blinkieMissing')}</Note>
          ) : (
            <span className="tiny muted">{t('blinkieTargetHint')}</span>
          )}
          <Toggle label={t('field_customArrival')} checked={action.customArrival} onChange={(customArrival) => edit({ customArrival })} />
          {action.customArrival && (
            <>
              <PickButton game={props.game} what="floor" tone="arrival" onPick={(p) => p.kind === 'floor' && edit({ x: round(p.x), z: round(p.z) })} />
              <div className="grid-2">
                <NumberField label="X" value={action.x} min={-50} max={50} step={0.1} onChange={(x) => edit({ x })} />
                <NumberField label="Z" value={action.z} min={-50} max={50} step={0.1} onChange={(z) => edit({ z })} />
              </div>
              {arrival.elsewhere && <span className="tiny muted">{t('arrivalOtherRoomHint')}</span>}
            </>
          )}
          <span className="tiny muted">{t('blinkieArrivalHint')}</span>
        </>
      )}
    </Section>
  );
}

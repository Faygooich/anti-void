import { touchUI } from '../../game/input/touch';
import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import type { InteractionTrigger } from '../../types/interaction';
import { useStore } from '../../ui/hooks';
import { Button, NumberField, Toggle } from '../../ui/primitives/controls';
import { colliderEdit, setZoneEdit } from './colliderView';
import { setTransformOn } from './transformTool';

type ZoneTrigger = Extract<InteractionTrigger, { type: 'zone' }>;

/** A new zone's roof: tall enough for a Матия and a jump. */
const DEFAULT_HEIGHT = 3;

/**
 * What a zone has beyond the floor: how high it goes (or no roof at all, as old zones), where it
 * is moved from the object and, for a box, how it is turned; and the button that lets the faces
 * be pulled in the room. A zone with a roof is hit only by a body that reaches into it.
 */
export function ZoneExtras(props: { trigger: ZoneTrigger; onChange(t: ZoneTrigger): void; ruleId: string; game: GameSession; full: boolean }) {
  const { trigger, onChange } = props;
  const { t } = useI18n();
  const edit = useStore(colliderEdit);
  const touch = useStore(touchUI);
  const editing = edit.on && edit.zone === props.ruleId;
  const off = trigger.offset ?? { x: 0, y: 0, z: 0 };
  const setOffset = (patch: Partial<typeof off>) => {
    const next = { ...off, ...patch };
    const out: ZoneTrigger = { ...trigger };
    if (next.x || next.y || next.z) out.offset = next;
    else delete out.offset;
    onChange(out);
  };

  return (
    <div className="stack-sm zone-extras">
      <Toggle
        label={t('zoneEndless')}
        checked={trigger.height === undefined}
        onChange={(endless) => {
          const out: ZoneTrigger = { ...trigger };
          if (endless) delete out.height;
          else out.height = DEFAULT_HEIGHT;
          onChange(out);
        }}
      />
      {trigger.height !== undefined && <NumberField label={t('zoneHeight')} value={trigger.height} min={0.1} max={100} step={0.1} onChange={(height) => onChange({ ...trigger, height })} />}
      {props.full && (
        <>
          <div className="grid-3">
            <NumberField label={`${t('zoneOffset')} X`} value={off.x} min={-100} max={100} step={0.1} onChange={(x) => setOffset({ x })} />
            <NumberField label="Y" value={off.y} min={-50} max={100} step={0.1} onChange={(y) => setOffset({ y })} />
            <NumberField label="Z" value={off.z} min={-100} max={100} step={0.1} onChange={(z) => setOffset({ z })} />
          </div>
          {trigger.shape === 'rect' && (
            <NumberField
              label={t('colliderYaw')}
              value={trigger.yaw ?? 0}
              min={-360}
              max={360}
              step={5}
              onChange={(yaw) => {
                const out: ZoneTrigger = { ...trigger };
                if (yaw) out.yaw = yaw;
                else delete out.yaw;
                onChange(out);
              }}
            />
          )}
        </>
      )}
      {!touch && (
        <div className="row-wrap">
          <Button
            size="sm"
            variant={editing ? 'accent' : 'default'}
            aria-pressed={editing}
            title={t('zoneEditHint')}
            onClick={() => {
              setTransformOn(false);
              setZoneEdit(editing ? null : props.ruleId);
            }}
          >
            {t('colliderEdit')}
          </Button>
        </div>
      )}
    </div>
  );
}

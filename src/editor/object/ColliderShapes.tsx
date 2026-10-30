import { useI18n } from '../../i18n';
import { autoShapes } from '../../game/objects/colliders';
import { LIMITS } from '../../model/schemas';
import type { ColliderShape, SpatialObject } from '../../types/subspace';
import { Button, NumberField, Segmented } from '../../ui/primitives/controls';
import { Icon } from '../../ui/icons';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { useStore } from '../../ui/hooks';
import { touchUI } from '../../game/input/touch';
import { colliderEdit, pickCollider, setColliderEdit } from './colliderView';
import { setTransformOn } from './transformTool';

const BOX: Extract<ColliderShape, { kind: 'box' }> = { kind: 'box', x: 0, y: 0.5, z: 0, w: 1, h: 1, d: 1, yaw: 0 };
const CYLINDER: Extract<ColliderShape, { kind: 'cylinder' }> = { kind: 'cylinder', x: 0, y: 0.5, z: 0, r: 0.5, h: 1 };

/**
 * The hand-made collider of a standing object: a list of boxes and cylinders in the object's own
 * frame. Without it the collider is the automatic one (from the picture's hitbox or the base
 * size); «Ручной коллайдер» writes that out as a list to change by hand, «Автоматический» goes back.
 */
export function ColliderShapes(props: { obj: SpatialObject; set(o: SpatialObject): void }) {
  const { obj, set } = props;
  const { t } = useI18n();
  const shapes = obj.collision.shapes;
  const edit = useStore(colliderEdit);
  const touch = useStore(touchUI);
  const put = (next: ColliderShape[] | undefined) => {
    const collision = { ...obj.collision };
    if (next) collision.shapes = next;
    else delete collision.shapes;
    set({ ...obj, collision });
  };

  const head = (
    <span className="field-label">
      {t('collider')}
      <InfoTip id="collider" title={t('collider')} />
    </span>
  );

  if (!shapes) {
    return (
      <div className="stack-sm">
        {head}
        <div className="row-wrap">
          <Button size="sm" onClick={() => put(autoShapes(obj).slice(0, LIMITS.maxColliderShapes))} title={t('colliderManualHint')}>
            {t('colliderManual')}
          </Button>
        </div>
      </div>
    );
  }

  const change = (i: number, patch: Partial<ColliderShape>) => put(shapes.map((s, j) => (j === i ? ({ ...s, ...patch } as ColliderShape) : s)));
  const turnInto = (i: number, kind: 'box' | 'cylinder') => {
    const s = shapes[i]!;
    if (s.kind === kind) return;
    const at = { x: s.x, y: s.y, z: s.z };
    const next: ColliderShape =
      s.kind === 'cylinder' ? { ...BOX, ...at, w: s.r * 2, d: s.r * 2, h: s.h } : { ...CYLINDER, ...at, r: Math.max(s.w, s.d) / 2, h: s.h };
    put(shapes.map((o, j) => (j === i ? next : o)));
  };
  const full = shapes.length >= LIMITS.maxColliderShapes;

  return (
    <div className="stack-sm collider-shapes">
      {head}
      {shapes.length === 0 && <p className="tiny muted">{t('colliderEmpty')}</p>}
      {shapes.map((s, i) => (
        <div className="collider-shape" key={i} data-picked={edit.on && !edit.zone && Math.min(edit.index, shapes.length - 1) === i ? '' : undefined} onPointerDownCapture={() => pickCollider(i)}>
          <div className="row collider-shape-head">
            <span className="tiny muted">{i + 1}</span>
            <Segmented<'box' | 'cylinder'>
              value={s.kind}
              onChange={(kind) => turnInto(i, kind)}
              options={[
                { value: 'box', label: t('colliderBox') },
                { value: 'cylinder', label: t('colliderCylinder') },
              ]}
            />
            <Button variant="ghost" size="sm" className="btn-icon" onClick={() => put(shapes.filter((_, j) => j !== i))} aria-label={t('colliderRemove')} title={t('colliderRemove')}>
              <Icon name="trash" />
            </Button>
          </div>
          <div className="grid-3">
            <NumberField label="X" value={s.x} min={-50} max={50} step={0.05} onChange={(x) => change(i, { x })} />
            <NumberField label="Y" value={s.y} min={-50} max={50} step={0.05} onChange={(y) => change(i, { y })} />
            <NumberField label="Z" value={s.z} min={-50} max={50} step={0.05} onChange={(z) => change(i, { z })} />
          </div>
          {s.kind === 'box' ? (
            <>
              <div className="grid-3">
                <NumberField label={t('colliderW')} value={s.w} min={0.02} max={50} step={0.05} onChange={(w) => change(i, { w })} />
                <NumberField label={t('colliderH')} value={s.h} min={0.02} max={50} step={0.05} onChange={(h) => change(i, { h })} />
                <NumberField label={t('colliderD')} value={s.d} min={0.02} max={50} step={0.05} onChange={(d) => change(i, { d })} />
              </div>
              <NumberField label={t('colliderYaw')} value={s.yaw} min={-360} max={360} step={5} onChange={(yaw) => change(i, { yaw })} />
            </>
          ) : (
            <div className="grid-2">
              <NumberField label={t('colliderRadius')} value={s.r} min={0.01} max={25} step={0.05} onChange={(r) => change(i, { r })} />
              <NumberField label={t('colliderH')} value={s.h} min={0.02} max={50} step={0.05} onChange={(h) => change(i, { h })} />
            </div>
          )}
        </div>
      ))}
      <div className="row-wrap">
        <Button size="sm" disabled={full} onClick={() => put([...shapes, { ...BOX }])}>
          {t('colliderAddBox')}
        </Button>
        <Button size="sm" disabled={full} onClick={() => put([...shapes, { ...CYLINDER }])}>
          {t('colliderAddCylinder')}
        </Button>
        {!touch && shapes.length > 0 && (
          <Button
            size="sm"
            variant={edit.on && !edit.zone ? 'accent' : 'default'}
            aria-pressed={edit.on && !edit.zone}
            title={t('colliderEditHint')}
            onClick={() => {
              setTransformOn(false);
              setColliderEdit(!(edit.on && !edit.zone));
            }}
          >
            {t('colliderEdit')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => put(undefined)} title={t('colliderAutoHint')}>
          {t('colliderAuto')}
        </Button>
      </div>
    </div>
  );
}

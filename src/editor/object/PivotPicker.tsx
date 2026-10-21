import { useI18n } from '../../i18n';
import type { Vec2 } from '../../types/character';
import type { SubspaceObject } from '../../types/subspace';
import { Slider } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';

const STOPS = [0, 0.5, 1] as const;

/**
 * The point an object turns around, like the anchor grid in Figma or a pivot in Unity: nine
 * presets (corners, edge middles, centre) plus fine sliders. (0,0) is bottom-left.
 */
export function PivotPicker(props: { label: string; value: Vec2; onChange(v: Vec2): void; hint?: string }) {
  const { t } = useI18n();
  const { value } = props;
  return (
    <div className="field">
      <span className="field-label">
        {props.label}
        <InfoTip id="pivot" title={props.label} more={props.hint ? [props.hint] : undefined} />
      </span>
      <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div className="pivot-grid" role="radiogroup" aria-label={props.label}>
          {[...STOPS].reverse().map((y) =>
            STOPS.map((x) => {
              const on = Math.abs(value.x - x) < 1e-3 && Math.abs(value.y - y) < 1e-3;
              return (
                <button
                  key={`${x}-${y}`}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={t(`pivot_${y === 0 ? 'b' : y === 1 ? 't' : 'm'}${x === 0 ? 'l' : x === 1 ? 'r' : 'c'}`)}
                  className="pivot-dot"
                  data-on={on}
                  onClick={() => props.onChange({ x, y })}
                />
              );
            }),
          )}
        </div>
        <div className="stack-sm grow">
          <Slider label={t('pivotX')} value={value.x} min={0} max={1} step={0.01} onChange={(x) => props.onChange({ ...value, x })} />
          <Slider label={t('pivotY')} value={value.y} min={0} max={1} step={0.01} onChange={(y) => props.onChange({ ...value, y })} />
        </div>
      </div>
    </div>
  );
}

/**
 * Moves a standing object's anchor without moving its picture: the position follows the anchor
 * by the same share of the size. Across the picture that is only known for a sprite that does not
 * turn to the camera; a tipped one keeps its position (its picture then shifts).
 */
export function withAnchor(obj: SubspaceObject, next: Vec2): SubspaceObject {
  if (obj.kind === 'npc') return obj;
  if (obj.kind !== 'spatial') return { ...obj, pivot: next };
  const tipped = obj.billboard === 'none' && (obj.tilt.x % 360 !== 0 || obj.tilt.z % 360 !== 0);
  if (tipped) return { ...obj, anchor: next };
  const w = obj.size.w * obj.scale;
  const h = obj.size.h * obj.scale;
  const along = obj.billboard === 'none' ? (next.x - obj.anchor.x) * w : 0;
  const a = (obj.rotation * Math.PI) / 180;
  return {
    ...obj,
    anchor: next,
    position: {
      x: obj.position.x + along * Math.cos(a),
      y: Math.max(0, obj.position.y + (next.y - obj.anchor.y) * h),
      z: obj.position.z - along * Math.sin(a),
    },
  };
}

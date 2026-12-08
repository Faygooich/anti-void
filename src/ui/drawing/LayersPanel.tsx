import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { Icon } from '../icons';
import { Dropdown } from '../primitives/Dropdown';
import { Button, RangeBar, Toggle } from '../primitives/controls';
import { useDragSort } from '../useDragSort';
import { LAYER_MAX, type DrawingDoc, type DrawingState } from './DrawingDoc';
import { BLEND_MODES, type BlendMode, type LayerInfo } from './model';

/** A layer's picture, small, on a see-through checker; drawn again when the drawing changes. */
function LayerThumb(props: { doc: DrawingDoc; id: string; rev: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { doc, id, rev } = props;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    // Drawn on the next idle-ish frame, so a stroke's end isn't slowed by thumbnails.
    const raf = requestAnimationFrame(() => {
      const g = c.getContext('2d')!;
      g.clearRect(0, 0, c.width, c.height);
      const pic = doc.layerPicture(id);
      if (pic) {
        g.imageSmoothingQuality = 'high';
        g.drawImage(pic, 0, 0, c.width, c.height);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [doc, id, rev]);
  const k = Math.min(64 / doc.width, 64 / doc.height);
  return <canvas ref={ref} className="draw-layer-thumb" width={Math.max(1, Math.round(doc.width * k))} height={Math.max(1, Math.round(doc.height * k))} aria-hidden />;
}

/** A layer's name; a tap on the active layer's name (or a double click) renames it. */
function LayerName(props: { layer: LayerInfo; active: boolean; onPick(): void; onRename(name: string): void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(props.layer.name);
  useEffect(() => setText(props.layer.name), [props.layer.name]);
  if (editing) {
    const done = (keep: boolean) => {
      setEditing(false);
      const name = text.trim().slice(0, 40);
      if (keep && name && name !== props.layer.name) props.onRename(name);
      else setText(props.layer.name);
    };
    return (
      <input
        className="draw-layer-rename"
        value={text}
        autoFocus
        maxLength={40}
        aria-label={t('drawLayerRename')}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => done(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done(true);
          else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            done(false);
          }
        }}
      />
    );
  }
  return (
    <button
      type="button"
      className="draw-layer-name"
      title={props.active ? t('drawLayerRenameHint') : undefined}
      onClick={() => (props.active ? setEditing(true) : props.onPick())}
      onDoubleClick={() => setEditing(true)}
    >
      {props.layer.name}
    </button>
  );
}

/**
 * The drawing's layers, top one first, as in a drawing app: an eye to show or hide one, its
 * picture, its name, the grip to drag it up or down. Under the list's head the active layer's
 * blend mode, opacity and clipping; the buttons add, copy, merge down and remove.
 */
export function LayersPanel(props: { doc: DrawingDoc; state: DrawingState; onClear?(): void }) {
  const { t } = useI18n();
  const { doc, state } = props;
  const layers = state.layers;
  const n = layers.length;
  // Shown top first: row i is layer n - 1 - i.
  const shown = [...layers].reverse();
  const sort = useDragSort(n, (from, to) => {
    const id = shown[from]?.id;
    if (id) doc.moveLayer(id, n - 1 - to);
  });
  const active = layers.find((l) => l.id === state.activeLayer) ?? layers[0]!;
  const activeIndex = layers.indexOf(active);
  const blendOptions = BLEND_MODES.map((m) => ({ value: m, label: t(`drawBlend_${m}`) }));

  return (
    <div className="draw-layers">
      <div className="draw-layers-props">
        <Dropdown<BlendMode> className="draw-layers-blend dd-sketch" aria-label={t('drawLayerBlend')} value={active.blend} options={blendOptions} onChange={(blend) => doc.setLayerProps(active.id, { blend })} />
        <label className="draw-slider draw-layers-opacity" title={t('drawLayerOpacity')}>
          <RangeBar label={t('drawLayerOpacity')} min={0} max={100} value={Math.round(active.opacity * 100)} onChange={(v) => doc.setLayerProps(active.id, { opacity: v / 100 })} />
          <span className="tiny draw-value">{Math.round(active.opacity * 100)}%</span>
        </label>
        <Toggle label={t('drawLayerClip')} checked={active.clip} disabled={activeIndex === 0} onChange={(clip) => doc.setLayerProps(active.id, { clip })} />
      </div>
      <div className="draw-layers-list" role="listbox" aria-label={t('drawLayers')}>
        {shown.map((l, i) => {
          const row = sort.rowProps(i);
          const on = l.id === active.id;
          return (
            <div
              key={l.id}
              ref={row.ref}
              style={row.style}
              data-sort-row=""
              data-sort-dragging={row['data-sort-dragging']}
              data-sort-settling={row['data-sort-settling']}
              onPointerDown={row.onPointerDown}
              onClickCapture={row.onClickCapture}
              className="draw-layer"
              role="option"
              aria-selected={on}
              data-active={on || undefined}
              data-hidden={!l.visible || undefined}
              data-clip={l.clip || undefined}
              onClick={() => doc.selectLayer(l.id)}
            >
              <button
                type="button"
                className="object-list-toggle"
                data-on={!l.visible || undefined}
                aria-pressed={!l.visible}
                aria-label={`${l.visible ? t('drawLayerHide') : t('drawLayerShow')}: ${l.name}`}
                title={l.visible ? t('drawLayerHide') : t('drawLayerShow')}
                onClick={(e) => {
                  e.stopPropagation();
                  doc.setLayerVisible(l.id, !l.visible);
                }}
              >
                <Icon name={l.visible ? 'eye' : 'eyeClosed'} />
              </button>
              {l.clip && <span className="draw-layer-clip" title={t('drawLayerClip')} aria-label={t('drawLayerClip')} />}
              <LayerThumb doc={doc} id={l.id} rev={state.rev} />
              <span className="draw-layer-text">
                <LayerName layer={l} active={on} onPick={() => doc.selectLayer(l.id)} onRename={(name) => doc.setLayerProps(l.id, { name })} />
                {(l.blend !== 'normal' || l.opacity < 1) && (
                  <span className="tiny muted draw-layer-meta">
                    {l.blend !== 'normal' ? t(`drawBlend_${l.blend}`) : ''}
                    {l.blend !== 'normal' && l.opacity < 1 ? ' · ' : ''}
                    {l.opacity < 1 ? `${Math.round(l.opacity * 100)}%` : ''}
                  </span>
                )}
              </span>
              {n > 1 && (
                <span className="object-list-grip" title={t('drawLayerDrag')} {...sort.handleProps(i)}>
                  <Icon name="grip" />
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="draw-layers-actions">
        <Button variant="ghost" className="btn-icon" disabled={n >= LAYER_MAX} onClick={() => doc.addLayer()} title={n >= LAYER_MAX ? t('drawLayerLimit', { max: LAYER_MAX }) : t('drawLayerAdd')} aria-label={t('drawLayerAdd')}>
          <Icon name="plus" />
        </Button>
        <Button variant="ghost" className="btn-icon" disabled={n >= LAYER_MAX} onClick={() => doc.duplicateLayer(active.id)} title={t('drawLayerCopy')} aria-label={t('drawLayerCopy')}>
          <Icon name="copy" />
        </Button>
        <Button variant="ghost" className="btn-icon" disabled={activeIndex === 0} onClick={() => doc.mergeDown(active.id)} title={t('drawLayerMerge')} aria-label={t('drawLayerMerge')}>
          <Icon name="down" />
        </Button>
        <Button variant="ghost" className="btn-icon" disabled={state.layerEmpty} onClick={() => doc.beginTransform()} title={`${t('drawTfTitle')} (T)`} aria-label={t('drawTfTitle')}>
          <Icon name="transform" />
        </Button>
        <span className="tiny muted draw-layers-count">
          {n}/{LAYER_MAX}
        </span>
        <span className="grow" />
        {props.onClear && (
          <Button variant="ghost" className="btn-icon draw-layers-clear" disabled={state.layerEmpty} onClick={props.onClear} aria-label={t('drawClearLayer')} title={t('drawClearKey')}>
            <Icon name="eraser" />
          </Button>
        )}
        <Button variant="ghost" className="btn-icon btn-quiet-danger" disabled={n < 2} onClick={() => doc.removeLayer(active.id)} title={t('drawLayerDelete')} aria-label={t('drawLayerDelete')}>
          <Icon name="trash" />
        </Button>
      </div>
    </div>
  );
}

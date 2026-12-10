import { useEffect, useRef, useState } from 'react';
import { ValueEdit } from './ValueEdit';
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

/** How long a finger holds a layer to start ticking layers (to merge them). */
const HOLD_MS = 500;

/**
 * The drawing's layers, top one first, as in a drawing app: an eye to show or hide one, its
 * picture, its name, the grip to drag it up or down. Under the list's head the active layer's
 * blend mode, opacity and clipping; the buttons add, copy, merge (down, or the layers picked),
 * bring in a photo and remove. Several layers are picked with Ctrl+click (one more) and Shift+click (a run) on a PC, or
 * by ticks on a phone (a finger held on a layer starts them).
 */
export function LayersPanel(props: { doc: DrawingDoc; state: DrawingState; onClear?(): void; onPhoto?(): void }) {
  const { t } = useI18n();
  const { doc, state } = props;
  const layers = state.layers;
  const n = layers.length;
  // Shown top first: row i is layer n - 1 - i.
  const shown = [...layers].reverse();
  /** The layers there when the panel opened: only those added later come in softly (the mark stays, the animation runs once on mount). */
  const [known] = useState(() => new Set(layers.map((l) => l.id)));
  const sort = useDragSort(n, (from, to) => {
    const id = shown[from]?.id;
    if (id) doc.moveLayer(id, n - 1 - to);
  });
  const active = layers.find((l) => l.id === state.activeLayer) ?? layers[0]!;
  const activeIndex = layers.indexOf(active);
  /** The layers picked besides the active one (to merge), and whether a phone's ticks are on. */
  const [extra, setExtra] = useState<string[]>([]);
  const [ticking, setTicking] = useState(false);
  const picked = [active.id, ...extra.filter((id) => id !== active.id && layers.some((l) => l.id === id))];
  const many = picked.length > 1;
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const held = useRef(false);
  const stopHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const toggle = (id: string) => {
    if (id === active.id) {
      // The active one unticked: another picked one takes its place.
      const rest = picked.filter((x) => x !== id);
      if (rest.length) {
        doc.selectLayer(rest[0]!);
        setExtra(rest.slice(1));
      }
      return;
    }
    setExtra(extra.includes(id) ? extra.filter((x) => x !== id) : [...extra, id]);
  };
  const pick = (e: React.MouseEvent, id: string) => {
    if (held.current) {
      held.current = false;
      return;
    }
    if (ticking) toggle(id);
    else if (e.ctrlKey || e.metaKey) toggle(id);
    else if (e.shiftKey) {
      const a = layers.findIndex((l) => l.id === active.id);
      const b = layers.findIndex((l) => l.id === id);
      setExtra(layers.slice(Math.min(a, b), Math.max(a, b) + 1).map((l) => l.id).filter((x) => x !== active.id));
    } else {
      setExtra([]);
      doc.selectLayer(id);
    }
  };
  const mergePicked = () => {
    doc.mergeLayers(picked);
    setExtra([]);
    setTicking(false);
  };
  const blendOptions = BLEND_MODES.map((m) => ({ value: m, label: t(`drawBlend_${m}`) }));

  return (
    <div className="draw-layers">
      <div className="draw-layers-props">
        <Dropdown<BlendMode> className="draw-layers-blend dd-sketch" aria-label={t('drawLayerBlend')} value={active.blend} options={blendOptions} onChange={(blend) => doc.setLayerProps(active.id, { blend })} />
        <label className="draw-slider draw-layers-opacity" title={t('drawLayerOpacity')}>
          <RangeBar label={t('drawLayerOpacity')} min={0} max={100} value={Math.round(active.opacity * 100)} onChange={(v) => doc.setLayerProps(active.id, { opacity: v / 100 })} />
          <ValueEdit className="tiny draw-value" label={t('drawLayerOpacity')} suffix="%" min={0} max={100} value={Math.round(active.opacity * 100)} onChange={(v) => doc.setLayerProps(active.id, { opacity: v / 100 })} />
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
              onPointerDown={(e) => {
                row.onPointerDown?.(e);
                // A finger held on a layer starts the ticks, with that layer ticked.
                if (!ticking && e.pointerType === 'touch') {
                  stopHold();
                  hold.current = {
                    x: e.clientX,
                    y: e.clientY,
                    timer: window.setTimeout(() => {
                      hold.current = null;
                      held.current = true;
                      setTicking(true);
                      if (l.id !== active.id) setExtra([...extra, l.id]);
                    }, HOLD_MS),
                  };
                }
              }}
              onPointerMove={(e) => {
                const h = hold.current;
                if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) stopHold();
              }}
              onPointerUp={stopHold}
              onPointerCancel={stopHold}
              onClickCapture={row.onClickCapture}
              className="draw-layer"
              data-new={!known.has(l.id) || undefined}
              role="option"
              aria-selected={on || picked.includes(l.id)}
              data-active={on || undefined}
              data-picked={(many && picked.includes(l.id)) || undefined}
              data-hidden={!l.visible || undefined}
              data-locked={l.locked || undefined}
              data-clip={l.clip || undefined}
              onClick={(e) => pick(e, l.id)}
            >
              {ticking && <span className="draw-layer-tick" data-on={picked.includes(l.id) || undefined} aria-hidden />}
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
              <button
                type="button"
                className="object-list-toggle draw-layer-lock"
                data-on={l.locked || undefined}
                aria-pressed={!!l.locked}
                aria-label={`${l.locked ? t('drawLayerUnlock') : t('drawLayerLock')}: ${l.name}`}
                title={l.locked ? t('drawLayerUnlock') : t('drawLayerLock')}
                onClick={(e) => {
                  e.stopPropagation();
                  doc.setLayerLocked(l.id, !l.locked);
                }}
              >
                <Icon name={l.locked ? 'lock' : 'unlock'} />
              </button>
              {l.clip && <span className="draw-layer-clip" title={t('drawLayerClip')} aria-label={t('drawLayerClip')} />}
              <LayerThumb doc={doc} id={l.id} rev={state.rev} />
              <span className="draw-layer-text">
                <LayerName layer={l} active={on && !ticking && !many} onPick={() => undefined} onRename={(name) => doc.setLayerProps(l.id, { name })} />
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
        {many ? (
          <Button variant="ghost" className="btn-icon draw-layers-merge-many" onClick={mergePicked} title={t('drawLayerMergePicked', { n: picked.length })} aria-label={t('drawLayerMergePicked', { n: picked.length })}>
            <Icon name="down" />
            <span className="tiny">{picked.length}</span>
          </Button>
        ) : (
          <Button variant="ghost" className="btn-icon" disabled={activeIndex === 0 || !!active.locked} onClick={() => doc.mergeDown(active.id)} title={t('drawLayerMerge')} aria-label={t('drawLayerMerge')}>
            <Icon name="down" />
          </Button>
        )}
        {ticking && (
          <Button
            variant="ghost"
            size="sm"
            className="draw-layers-ticks-done"
            onClick={() => {
              setTicking(false);
              setExtra([]);
            }}
          >
            {t('drawLayerTicksDone')}
          </Button>
        )}
        {props.onPhoto && (
          <Button variant="ghost" className="btn-icon draw-layers-photo" onClick={props.onPhoto} title={t('drawPhotoHint')} aria-label={t('drawPhotoHint')}>
            <Icon name="camera" />
          </Button>
        )}
        <span className="grow" />
        {props.onClear && (
          <Button variant="ghost" className="btn-icon draw-layers-clear" disabled={state.layerEmpty} onClick={props.onClear} aria-label={t('drawClearLayer')} title={t('drawClearKey')}>
            <Icon name="eraser" />
          </Button>
        )}
        <Button variant="ghost" className="btn-icon btn-quiet-danger" disabled={n < 2 || !!active.locked} onClick={() => doc.removeLayer(active.id)} title={t('drawLayerDelete')} aria-label={t('drawLayerDelete')}>
          <Icon name="trash" />
        </Button>
      </div>
    </div>
  );
}

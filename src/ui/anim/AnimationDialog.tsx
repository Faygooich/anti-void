import './anim.css';
import { useEffect, useRef, useState } from 'react';
import { MAX_IMAGE_SIDE, MAX_SHEET_FRAMES } from '../../config/character';
import { useI18n, type MessageKey } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import type { FrameState } from '../../types/character';
import { pickFile } from '../../utils/download';
import { DrawDialog, framesOf, type DrawBase, type DrawPlace, type DrawResult } from '../drawing/DrawDialog';
import { FPS_RANGE, packSheet } from '../drawing/exportFrames';
import { Icon } from '../icons';
import { Button, Note, NumberField, Segmented, Slider, Toggle } from '../primitives/controls';
import { isGif } from '../../game/rendering/gif';
import { useLeaveGuard } from '../drawing/leaveGuard';
import { Dialog } from '../primitives/Dialog';
import { useGridSort } from '../useGridSort';
import { actedOn, densityFor, fitted, frameSize, newFrameId, pingPonged, reversedIn, sheetLongSide, toCanvas, type AnimFrame } from './frames';
import { sheetOf } from '../drawing/exportFrames';

/** What «Готово» hands over: the sheet, how many frames, how big one is, how fast, which way they run. */
export interface AnimationResult {
  file: File;
  frames: number;
  fps: number;
  width: number;
  height: number;
  vertical: boolean;
  /** For a Матия's part: the frames each state plays, in the new numbering. */
  states?: Record<FrameState, number[]>;
}

export interface AnimationProps {
  open: boolean;
  onClose(): void;
  assets: AssetStore;
  /** The picture the slot has now (a sheet or a GIF), if any. */
  assetId: string | null;
  sheet: NonNullable<DrawBase['sheet']>;
  /** A Матия's part: the frames each state plays (empty = all). The dialog picks them by a click on the frames. */
  states?: Record<FrameState, number[]>;
  onApply(result: AnimationResult): void;
  /** The full editor: picking many frames and acting on them, frame by frame stepping, sizes in px. */
  full?: boolean;
  /** Opens the drawing editor on this picture (the window closes first, asking if something was changed). */
  onDraw?(): void;
}

/** How long a finger holds a frame before it starts picking many, ms. */
const HOLD_MS = 350;

const STATES: readonly FrameState[] = ['idle', 'walk', 'run', 'jump'];

/** The frame's picture, small. */
function Thumb(props: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = props.canvas.width;
    c.height = props.canvas.height;
    c.getContext('2d')!.drawImage(props.canvas, 0, 0);
  }, [props.canvas]);
  return <canvas ref={ref} className="anim-thumb-canvas" />;
}

/**
 * «Анимация»: the frames of a sheet laid out as a strip of cards. Drag to reorder, copy, take away,
 * add from files and GIFs; the speed; a preview that plays. «Готово» packs the frames into one sheet
 * (the game's format does not change). A part of a Матия also picks its states' frames here.
 */
export function AnimationDialog(props: AnimationProps) {
  const { t, lang } = useI18n();
  const full = !!props.full;
  const [frames, setFrames] = useState<AnimFrame[]>([]);
  const [loading, setLoading] = useState(false);
  const [fps, setFps] = useState<number>(FPS_RANGE.start);
  const [vertical, setVertical] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [mixed, setMixed] = useState(false);
  const [state, setState] = useState<FrameState | null>(null);
  /** Each state's picks, as frame ids in the order they play. */
  const [picks, setPicks] = useState<Record<FrameState, string[]>>({ idle: [], walk: [], run: [], jump: [] });
  const preview = useRef<HTMLCanvasElement>(null);
  /** Something was changed since the window opened: closing asks first. */
  const [touched, setTouched] = useState(false);
  const guard = useLeaveGuard(() => (touched ? 'animation' : null));
  const close = () => guard.leave(props.onClose);
  const hasStates = !!props.states;
  /** The frame the preview shows. */
  const [cur, setCur] = useState(0);
  /** Picked frames (full mode), and where a Shift-click run starts. */
  const [sel, setSel] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  /** The slot's own picture, to cut into frames again («Кадров в листе»); null for a GIF or none. */
  const [source, setSource] = useState<Blob | null>(null);
  const [cutN, setCutN] = useState(1);
  const hold = useRef<{ timer: number; fired: boolean; touch: boolean } | null>(null);

  useEffect(() => {
    if (!props.open) return;
    let alive = true;
    setProblem(null);
    setMixed(false);
    setTouched(false);
    setState(props.states && !props.full ? 'idle' : null);
    setSel([]);
    setCur(0);
    setSource(null);
    setCutN(Math.max(1, props.sheet.count));
    anchor.current = null;
    setVertical(props.sheet.vertical);
    setFps(Math.min(FPS_RANGE.max, Math.max(FPS_RANGE.min, Math.round(props.sheet.fps ?? FPS_RANGE.start))));
    setPlaying(true);
    if (!props.assetId) {
      setFrames([]);
      setPicks({ idle: [], walk: [], run: [], jump: [] });
      return;
    }
    setLoading(true);
    void (async () => {
      try {
        await props.assets.ensure([props.assetId!]).catch(() => undefined);
        const blob = await props.assets.getBlob(props.assetId!);
        if (!blob) return;
        const read = await framesOf(blob, props.sheet);
        if (!alive) return;
        if (!isGif(new Uint8Array(await blob.slice(0, 8).arrayBuffer()))) setSource(blob);
        const list = read.frames.map((f, i): AnimFrame => ({ id: newFrameId(), canvas: toCanvas(f), from: i }));
        setFrames(list);
        if (read.fps && !props.sheet.fps) setFps(Math.min(FPS_RANGE.max, Math.max(FPS_RANGE.min, Math.round(read.fps))));
        const initial = { idle: [], walk: [], run: [], jump: [] } as Record<FrameState, string[]>;
        if (props.states) for (const s of STATES) initial[s] = props.states[s].map((i) => list[i]?.id).filter((x): x is string => !!x);
        setPicks(initial);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // Only on opening: what the slot holds is read then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  // The preview: the frames one after another at the chosen speed, on a chequered ground.
  const n = frames.length;
  const shown = n ? Math.min(cur, n - 1) : 0;
  useEffect(() => {
    if (!playing || n < 2) return;
    const id = window.setInterval(() => setCur((i) => (i + 1) % n), 1000 / fps);
    return () => window.clearInterval(id);
  }, [playing, fps, n]);
  useEffect(() => {
    const c = preview.current;
    const size = frameSize(frames);
    const f = frames[shown];
    if (!c || !size || !f) return;
    if (c.width !== size.w || c.height !== size.h) {
      c.width = size.w;
      c.height = size.h;
    }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(fitted(f.canvas, size.w, size.h), 0, 0);
  }, [frames, shown]);
  /** One frame on or back, stopped (full mode). */
  const step = (d: number) => {
    if (!n) return;
    setPlaying(false);
    setCur((i) => (Math.min(i, n - 1) + d + n) % n);
  };

  const sorter = useGridSort(frames.length, (from, to) => {
    setTouched(true);
    setFrames((fs) => {
      const next = [...fs];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return next;
    });
  });

  const room = MAX_SHEET_FRAMES - frames.length;
  /** Frames from picked files and GIFs, added at the end. */
  const add = async () => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (!file) return;
    try {
      const read = await framesOf(file, undefined);
      const made = read.frames.slice(0, Math.max(0, room)).map((f): AnimFrame => ({ id: newFrameId(), canvas: toCanvas(f), from: null }));
      if (!made.length) return setProblem(t('animFull', { max: MAX_SHEET_FRAMES }));
      setProblem(null);
      setTouched(true);
      if (frames.length && made.some((m) => m.canvas.width !== frames[0]!.canvas.width || m.canvas.height !== frames[0]!.canvas.height)) setMixed(true);
      if (!frames.length && read.fps) setFps(Math.min(FPS_RANGE.max, Math.max(FPS_RANGE.min, Math.round(read.fps))));
      setFrames((fs) => [...fs, ...made]);
    } catch {
      setProblem(t('imageUnreadable'));
    }
  };
  const copy = (i: number) => {
    setTouched(true);
    setFrames((fs) => {
      if (fs.length >= MAX_SHEET_FRAMES) return fs;
      const next = [...fs];
      next.splice(i + 1, 0, { id: newFrameId(), canvas: toCanvas(fs[i]!.canvas), from: null });
      return next;
    });
  };
  const remove = (i: number) => {
    setTouched(true);
    const id = frames[i]!.id;
    setFrames((fs) => fs.filter((f) => f.id !== id));
    setPicks((p) => ({ idle: p.idle.filter((x) => x !== id), walk: p.walk.filter((x) => x !== id), run: p.run.filter((x) => x !== id), jump: p.jump.filter((x) => x !== id) }));
  };
  /** The slot's picture cut again into `cutN` equal frames along the chosen direction: the frames start over from it. */
  const cut = async () => {
    if (!source) return;
    const bmp = await createImageBitmap(source);
    const along = vertical ? bmp.height : bmp.width;
    bmp.close();
    if (along % cutN !== 0) return setProblem(vertical ? t('sheetDoesNotSplitV', { h: along, n: cutN }) : t('sheetDoesNotSplit', { w: along, n: cutN }));
    const read = await framesOf(source, { count: cutN, vertical });
    setProblem(null);
    setMixed(false);
    setTouched(true);
    setSel([]);
    setCur(0);
    setPicks({ idle: [], walk: [], run: [], jump: [] });
    setFrames(read.frames.map((f, i): AnimFrame => ({ id: newFrameId(), canvas: toCanvas(f), from: i })));
  };
  /** The picked frames (or all) in reverse, «Туда-обратно», copied, taken away (full mode). */
  const act = (what: 'reverse' | 'pingPong' | 'copy' | 'remove') => {
    const ids = actedOn(frames, sel);
    if (!ids.length) return;
    setTouched(true);
    if (what === 'reverse') return setFrames((fs) => reversedIn(fs, ids));
    if (what === 'pingPong') return setFrames((fs) => pingPonged(fs, ids, (f) => ({ id: newFrameId(), canvas: f.canvas, from: null }), MAX_SHEET_FRAMES));
    if (what === 'copy') {
      return setFrames((fs) => {
        const set = new Set(ids);
        const out: AnimFrame[] = [];
        for (const f of fs) {
          out.push(f);
          if (set.has(f.id) && fs.length + out.length - fs.indexOf(f) - 1 < MAX_SHEET_FRAMES) out.push({ id: newFrameId(), canvas: f.canvas, from: null });
        }
        return out.slice(0, MAX_SHEET_FRAMES);
      });
    }
    const gone = new Set(ids);
    setFrames((fs) => fs.filter((f) => !gone.has(f.id)));
    setPicks((p) => ({ idle: p.idle.filter((x) => !gone.has(x)), walk: p.walk.filter((x) => !gone.has(x)), run: p.run.filter((x) => !gone.has(x)), jump: p.jump.filter((x) => !gone.has(x)) }));
    setSel([]);
  };
  /** A click on a frame in the full editor: shows it, and picks it (Ctrl adds, Shift a run; a finger held starts picking many). */
  const choose = (i: number, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }, touch: boolean) => {
    const id = frames[i]!.id;
    setPlaying(false);
    setCur(i);
    if (e.shiftKey && anchor.current) {
      const from = frames.findIndex((f) => f.id === anchor.current);
      if (from >= 0) {
        const [lo, hi] = from < i ? [from, i] : [i, from];
        return setSel(frames.slice(lo, hi + 1).map((f) => f.id));
      }
    }
    anchor.current = id;
    if (e.ctrlKey || e.metaKey || (touch && sel.length)) return setSel((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
    setSel([id]);
  };
  // Keys in the full editor: ← → a frame, Delete takes the picked away, Ctrl+A picks all.
  useEffect(() => {
    if (!props.open || !full) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.closest('input, textarea, select, [contenteditable]') || guard.dialog)) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        step(e.key === 'ArrowLeft' ? -1 : 1);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
        e.preventDefault();
        act('remove');
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA') {
        e.preventDefault();
        setSel(frames.map((f) => f.id));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  /** A click on a frame puts it into (or takes it out of) the state being picked. */
  const pick = (id: string) => {
    if (!state) return;
    setTouched(true);
    setPicks((p) => ({ ...p, [state]: p[state].includes(id) ? p[state].filter((x) => x !== id) : [...p[state], id] }));
  };

  const done = async () => {
    const size = frameSize(frames);
    if (!size) return setProblem(t('animNone'));
    if (sheetLongSide(frames, vertical) > MAX_IMAGE_SIDE) return setProblem(t('animTooLong', { max: MAX_IMAGE_SIDE }));
    const canvases = frames.map((f) => fitted(f.canvas, size.w, size.h));
    const blob = canvases.length > 1 ? await packSheet(canvases, vertical) : await new Promise<Blob | null>((r) => canvases[0]!.toBlob(r, 'image/png'));
    if (!blob) return setProblem(t('imageUnreadable'));
    const states = hasStates
      ? (Object.fromEntries(STATES.map((s) => [s, picks[s].map((id) => frames.findIndex((f) => f.id === id)).filter((i) => i >= 0)])) as Record<FrameState, number[]>)
      : undefined;
    props.onApply({ file: new File([blob], 'animation.png', { type: 'image/png' }), frames: canvases.length, fps, width: size.w, height: size.h, vertical, states });
    props.onClose();
  };

  const ms = Math.round(1000 / fps);
  const order = state ? picks[state] : [];
  const stateLabel = (x: FrameState) => t(`state_${x}` as MessageKey);
  const size = frameSize(frames);
  const sheet = size ? sheetOf(n, size.w, size.h, vertical) : null;
  const loop = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(n / fps);
  const many = sel.length;
  const playBtn = (
    <Button size="sm" className={full ? 'btn-icon' : 'btn-icon anim-play'} disabled={n < 2} onClick={() => setPlaying((p) => !p)} aria-label={playing ? t('animPause') : t('animPlay')} title={playing ? t('animPause') : t('animPlay')}>
      <Icon name={playing ? 'pause' : 'play'} />
    </Button>
  );
  return (
    <Dialog open={props.open} onClose={close} label={t('animTitle')} width={full ? 680 : 600} phone="tall">
      <div className="stack anim-dialog" data-full={full || undefined}>
        <span className="h3">{t('animTitle')}</span>
        <div className="anim-top">
          <div className="stack-sm anim-preview-col">
            <div className="anim-preview" data-empty={!n || undefined}>
              {n ? <canvas ref={preview} className="anim-preview-canvas" /> : <span className="small muted">{loading ? t('loading') : t('animNone')}</span>}
              {!full && n > 1 && playBtn}
            </div>
            {full && n > 0 && (
              <div className="row anim-transport">
                <Button size="sm" variant="ghost" className="btn-icon" disabled={n < 2} onClick={() => step(-1)} aria-label={t('animPrev')} title={t('animPrev')}>
                  <Icon name="left" />
                </Button>
                {playBtn}
                <Button size="sm" variant="ghost" className="btn-icon" disabled={n < 2} onClick={() => step(1)} aria-label={t('animNext')} title={t('animNext')}>
                  <Icon name="right" />
                </Button>
              </div>
            )}
          </div>
          <div className="stack-sm anim-controls">
            <Slider label={t('fps')} value={fps} min={FPS_RANGE.min} max={FPS_RANGE.max} step={1} format={String} onChange={(v) => (setTouched(true), setFps(Math.round(v)))} />
            <span className="tiny muted anim-ms">{t('animMsPerFrame', { ms })}</span>
            {/* The author's layout: direction (and the sizes in «Полный») on the left, the sheet cut in its own little column on the right. */}
            <div className="anim-opts">
              <div className="stack-sm anim-dir">
                <Toggle label={t('sheetVertical')} checked={vertical} onChange={(v) => (setTouched(true), setVertical(v))} />
                {full && size && sheet && (
                  <span className="tiny muted anim-info">{t('animInfo', { w: size.w, h: size.h, sw: sheet.w, sh: sheet.h, sec: loop })}</span>
                )}
              </div>
              {source && (
                <div className="stack-sm anim-cut">
                  <NumberField label={t('sheetFrames')} help="sheetFrames" value={cutN} min={1} max={MAX_SHEET_FRAMES} step={1} onChange={(v) => setCutN(Math.round(v))} />
                  <Button size="sm" onClick={() => void cut()} title={t('animCutHint')}>
                    {t('animCut')}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
        {hasStates && (full || state) && (
          <div className="stack-sm anim-states">
            <Segmented<'frames' | FrameState>
              value={state ?? 'frames'}
              options={[
                ...(full ? [{ value: 'frames' as const, label: t('animFramesTitle') }] : []),
                ...STATES.map((x) => ({ value: x, label: picks[x].length ? `${stateLabel(x)} · ${picks[x].length}` : stateLabel(x) })),
              ]}
              onChange={(v) => setState(v === 'frames' ? null : v)}
            />
            <span className="tiny muted">{state ? t('animStateHint', { state: stateLabel(state) }) : t('animStatesPick')}</span>
          </div>
        )}
        <div className="stack-sm">
          <div className="row anim-strip-head">
            <span className="small field-label anim-strip-label">
              {t('animFramesTitle')} <span className="muted">{n || ''}</span>
            </span>
            {full && n > 0 && !state && (
              <div className="row-wrap anim-selbar">
                <span className="tiny muted anim-selcount">{many ? t('animSelected', { n: many }) : t('animSelAll')}</span>
                <Button size="sm" variant="ghost" onClick={() => setSel(many === n ? [] : frames.map((f) => f.id))}>
                  {many === n ? t('animSelNone') : t('animSelectAll')}
                </Button>
                <Button size="sm" variant="ghost" className="btn-icon" disabled={!many || n >= MAX_SHEET_FRAMES} onClick={() => act('copy')} aria-label={t('animCopy')} title={t('animCopy')}>
                  <Icon name="copy" />
                </Button>
                <Button size="sm" variant="ghost" disabled={actedOn(frames, sel).length < 2} onClick={() => act('reverse')} title={t('animReverseHint')}>
                  {t('animReverse')}
                </Button>
                <Button size="sm" variant="ghost" disabled={actedOn(frames, sel).length < 3 || n >= MAX_SHEET_FRAMES} onClick={() => act('pingPong')} title={t('animPingPongHint')}>
                  {t('animPingPong')}
                </Button>
                <Button size="sm" variant="ghost" className="btn-icon btn-quiet-danger" disabled={!many} onClick={() => act('remove')} aria-label={t('animRemove')} title={t('animRemove')}>
                  <Icon name="trash" />
                </Button>
              </div>
            )}
          </div>
          <div className="anim-strip scroll" data-loading={loading || undefined} data-density={full ? densityFor(n) : undefined}>
            {frames.map((f, i) => {
              const at = order.indexOf(f.id);
              const rp = sorter.rowProps(i);
              const picked = full && !state && sel.includes(f.id);
              return (
                <div
                  key={f.id}
                  {...rp}
                  className="anim-card"
                  data-new={f.from === null || undefined}
                  data-picked={at >= 0 || picked || undefined}
                  data-playing={(full && i === shown) || undefined}
                  data-pickable={!!state || full || undefined}
                  role={state || full ? 'button' : undefined}
                  aria-pressed={state ? at >= 0 : full ? picked : undefined}
                  aria-label={t('animFrameN', { n: i + 1 })}
                  onPointerDown={(e) => {
                    rp.onPointerDown(e);
                    if (!full || state || e.pointerType === 'mouse') return;
                    const h = { timer: 0, fired: false, touch: true };
                    h.timer = window.setTimeout(() => {
                      h.fired = true;
                      setSel((x) => (x.includes(f.id) ? x : [...x, f.id]));
                      anchor.current = f.id;
                    }, HOLD_MS);
                    hold.current = h;
                  }}
                  onPointerUp={() => hold.current && window.clearTimeout(hold.current.timer)}
                  onPointerCancel={() => hold.current && window.clearTimeout(hold.current.timer)}
                  onClick={(e) => {
                    const h = hold.current;
                    hold.current = null;
                    if (state) return pick(f.id);
                    if (!full) return;
                    if (h?.fired) return;
                    choose(i, e, !!h?.touch);
                  }}
                >
                  <Thumb canvas={f.canvas} />
                  <span className="anim-card-n tiny">{i + 1}</span>
                  {at >= 0 && <span className="anim-card-pick tiny">{at + 1}</span>}
                  <span className="anim-card-ops">
                    {n > 1 && (
                      <span className="anim-op anim-grip" title={t('animDragHint')} aria-hidden {...sorter.handleProps(i)}>
                        <Icon name="grip" />
                      </span>
                    )}
                    {!full && (
                      <>
                        <button type="button" className="anim-op" aria-label={t('animCopy')} title={t('animCopy')} disabled={n >= MAX_SHEET_FRAMES} onClick={(e) => (e.stopPropagation(), copy(i))}>
                          <Icon name="copy" />
                        </button>
                        <button type="button" className="anim-op anim-op-danger" aria-label={t('animRemove')} title={t('animRemove')} onClick={(e) => (e.stopPropagation(), remove(i))}>
                          <Icon name="close" />
                        </button>
                      </>
                    )}
                  </span>
                </div>
              );
            })}
            <button type="button" className="anim-card anim-add" disabled={room <= 0} title={t('animAdd')} aria-label={t('animAdd')} onClick={() => void add()}>
              <Icon name="plus" />
              <span className="tiny anim-add-label">{t('animAddShort')}</span>
            </button>
          </div>
          {n > 1 && <span className="tiny muted">{full ? t('animFullHint') : t('animDragHint')}</span>}
        </div>
        {mixed && <Note tone="calm">{t('animMixed')}</Note>}
        {problem && <Note tone="error">{problem}</Note>}
        <div className="row anim-foot">
          <Button variant="primary" disabled={!n} onClick={() => void done()}>
            {t('animDone')}
          </Button>
          <Button variant="ghost" onClick={close}>
            {t('animCancel')}
          </Button>
          {props.onDraw && (
            <Button className="anim-draw" onClick={() => guard.leave(() => (props.onClose(), props.onDraw!()))} title={t('animDrawHint')}>
              <Icon name="crayon" />
              {t('animDraw')}
            </Button>
          )}
        </div>
      </div>
      {guard.dialog}
    </Dialog>
  );
}

/** The button that opens the dialog, in a slot's panel. With `draw`, the dialog has a way into the drawing editor of the same slot. */
export function AnimationButton(
  props: Omit<AnimationProps, 'open' | 'onClose' | 'onDraw'> & { disabled?: boolean; draw?: DrawPlace & { onFile(file: File, result: DrawResult): void } },
) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const { draw, ...rest } = props;
  return (
    <>
      <Button size="sm" disabled={props.disabled} onClick={() => setOpen(true)}>
        {t('animOpen')}
      </Button>
      <AnimationDialog {...rest} open={open} onClose={() => setOpen(false)} onDraw={draw ? () => setDrawing(true) : undefined} />
      {draw && (
        <DrawDialog
          open={drawing}
          startExpanded
          onClose={() => setDrawing(false)}
          onDone={draw.onFile}
          base={draw.base}
          fixed={draw.fixed}
          canvasMax={draw.canvasMax}
          lockAspect={draw.lockAspect}
          smallAs={draw.smallAs}
          animation={draw.animation}
        />
      )}
    </>
  );
}

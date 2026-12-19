import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { touchUI } from '../../game/input/touch';
import { useI18n } from '../../i18n';
import { useStore } from '../hooks';
import { Icon, type IconName } from '../icons';
import { DropZone } from '../dnd';
import { Button, Note, RangeBar, Segmented, Toggle } from '../primitives/controls';
import { InfoTip } from '../primitives/InfoTip';
import { BRUSH_TOOLS, isBounce, OPACITY_MIN, penErases, PressureTracker, SIZE_MAX, SIZE_MIN, toolHasOpacity, toolHasSize, TOOLS, toolSmooths, type ShapeFill, type ShapeKind, type ToolId } from './brushes';
import { BrushCard } from './BrushPanel';
import { ColorPicker, ColorPopover, DrawPopover } from './ColorPicker';
import { DrawingDoc, type StrokeStyle } from './DrawingDoc';
import { LayersPanel } from './LayersPanel';
import { FramesBar } from './FramesBar';
import { FPS_RANGE, upscaled } from './exportFrames';
import { CanvasSize, type CanvasRules } from './CanvasSize';
import { usePresence } from '../motion/usePresence';
import { claimKeys, digitOpacity, hasKeys, stepSize, TOOL_KEYS, toolKeyLabel, typingIn } from './keys';
import { discardAsked } from './leaveGuard';
import { TransformFrame } from './TransformFrame';
import { TransformBar } from './TransformBar';
import { lassoPath, rectPath, SelectionAnts } from './SelectionAnts';
import { SELECT_KINDS, SELECT_MODES, WAND_MAX, type SelectKind, type SelectMode } from './selection';
import { decodeGifAsync, isGif } from '../../game/rendering/gif';
import { activePreset, backgroundFill, DRAW_BACKGROUNDS, DRAW_COLORS, drawSettings, nextPreset, pickColor, setDrawSettings, setToolSetting, type DrawBackground } from './settings';
import { Dropdown } from '../primitives/Dropdown';
import type { MessageKey } from '../../i18n/ru';
import { SMOOTHINGS, type StrokePoint } from './stroke';
import { ValueEdit } from './ValueEdit';
import { checkSize, clampView, gridShown, zoomAt, zoomMax, type View } from './zoom';
import type { DrawTemplate } from './templates';
import './drawing.css';

/** The background list's names. */
const BG_LABEL: Record<DrawBackground, MessageKey> = {
  white: 'drawBgWhite',
  clearWhite: 'drawBgClearWhite',
  black: 'drawBgBlack',
  clearBlack: 'drawBgClearBlack',
  checkLight: 'drawBgCheckLight',
  checkDark: 'drawBgCheckDark',
};

/** ⌘ on a Mac, Ctrl elsewhere. */
export const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

/** The drawing is kept at this many times the size it is shown at (so it stays sharp); the PNG is that big too. */
export const DRAWING_SCALE = 2;

/** How long the strong smoothing's rope is, in screen px (whatever the canvas is scaled to). */
const ROPE_PX = 14;
/** A tool button (bigger for a finger) and the gap between them in the form's tool column, px. */
const TOOL_CELL = 30;
/** The PC form's tools (the author's pick): the line, shapes, selection and transform only over the whole screen. */
const MINI_TOOLS = ['brush', 'pixel', 'eraser', 'fill', 'picker'] as const;
const TOOL_CELL_TOUCH = 40;
const TOOL_GAP = 2;

const TOOL_ICONS: Record<ToolId, IconName> = {
  brush: 'crayon',
  pixel: 'pixelPen',
  eraser: 'eraser',
  line: 'line',
  shape: 'shapes',
  fill: 'bucket',
  picker: 'pipette',
  select: 'selRect',
  transform: 'transform',
};
/** The selection tool's button shows the way it selects now. */
const SELECT_ICONS: Record<SelectKind, IconName> = { rect: 'selRect', lasso: 'lasso', wand: 'wand' };

/** The last piece copied (Ctrl+C / Ctrl+X) and where it was cut from: pasted back in place, also when the system clipboard refused it. */
let copied: { canvas: HTMLCanvasElement; x: number; y: number } | null = null;

const NO_VIEW: View = { zoom: 1, x: 0, y: 0 };

/** A phone-sized screen: the whole-screen editor is laid out as in ibisPaint (bars, sliders, sheets). */
const PHONE_QUERY = '(max-width: 720px)';

function usePhone(): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(PHONE_QUERY);
    const change = () => setOn(mq.matches);
    mq.addEventListener('change', change);
    return () => mq.removeEventListener('change', change);
  }, []);
  return on;
}

type Sheet = 'tools' | 'color' | 'layers' | 'picture' | 'brush';
/** A stroke this young when a second finger comes down was the start of a pinch, not a line: it is dropped. */
const PINCH_GRACE_MS = 300;

/** Once a pen has drawn here, fingers (and the palm resting on the screen) don't draw any more: they zoom and move. */
let penSeen = false;

export interface DrawingEditorHandle {
  /** PNG of the drawing (with the picture under it), or null when there is nothing. */
  toBlob(): Promise<Blob | null>;
  /** A clean sheet: paint, picture and history gone (after the drawing was sent). */
  reset(): void;
  isEmpty(): boolean;
  /** Something was done since it opened (the picture it started with doesn't count). */
  edited(): boolean;
  /** How many frames the drawing has (1 without animation). */
  frameCount(): number;
  /** Every frame as it shows, first to last. */
  frameCanvases(): HTMLCanvasElement[];
  /** The speed chosen for the frames, per second. */
  fps(): number;
  /** The canvas was made smaller than it started (pixel art). */
  pixelated(): boolean;
  /** The drawing as it is, layers and frames (to keep on this device, see sources.ts). */
  snapshot(): ReturnType<DrawingDoc['snapshot']>;
  /** The canvas becomes `w` × `h`, the drawing stretched to it (one step). */
  resize(w: number, h: number): void;
}

/**
 * What the editor opens with in place of a clean sheet: a drawing kept on this device (its layers
 * and frames), or the place's picture as frames (a sheet cut up, a GIF; one for a still picture).
 */
export type DrawOpening = { kind: 'source'; src: Parameters<DrawingDoc['restore']>[0] } | { kind: 'frames'; frames: (CanvasImageSource & { width: number; height: number })[] };

/**
 * The game's drawing editor — one for every place a player draws (a guestbook entry, a sticker).
 * The places differ only in the canvas size, what shows behind it (`className`) and what they do
 * with the PNG. A picture handed in as `image` lies under the drawing. It sits in the form and
 * opens over the whole screen (at once on a phone); `fullscreenExtra` is shown there too (the
 * room's chat, for a guestbook in a room). While it is on screen the keys are its own: the game
 * behind it doesn't hear them (text fields keep theirs).
 */
export const DrawingEditor = forwardRef<
  DrawingEditorHandle,
  {
    width: number;
    height: number;
    image?: File | null;
    /** The picture it starts with under the drawing (where the history starts; the frame doesn't come up). */
    base?: Blob | null;
    /** Opens with this instead of a clean sheet (see DrawOpening); read once. */
    opening?: DrawOpening | null;
    /** The frames' speed it starts with, per second. */
    startFps?: number;
    /** The drawing is kept with its layers on this device: «Слои» says so. */
    keepsLayers?: boolean;
    /** How many canvas pixels make one shown pixel (DRAWING_SCALE unless the PNG must be exactly the shown size). */
    scale?: number;
    className?: string;
    fullscreenExtra?: ReactNode;
    /** Put away (the drawing and its history are kept): nothing on screen, no keys. */
    hidden?: boolean;
    /** Frame by frame animation (over the whole screen): not in the guestbook or a sticker. */
    frames?: boolean;
    /** Opens straight over the whole screen (on a PC too): from «Анимация...» → «Рисовать кадры». */
    startExpanded?: boolean;
    /** «Холст»: the biggest side, px (the size it starts at by default), and whether the shape is the place's. */
    canvasMax?: number;
    lockAspect?: boolean;
    /**
     * A picture made smaller than it started: `upscale` (a place that shows pictures at its own size,
     * smooth) gets it enlarged by whole pixels back to about that size, crisp; `file` (a place that
     * knows pixel art) gets the small file as it is.
     */
    smallAs?: 'file' | 'upscale';
    onEmptyChange?(empty: boolean): void;
    /** A template for a picture with rules (an avatar's frame, a panels' frame): lines, where paint goes, a live preview. */
    template?: DrawTemplate;
    /** The canvas's size, px, at first and whenever it changes. */
    onSizeChange?(w: number, h: number): void;
  }
>(function DrawingEditor(props, ref) {
  const { width: W, height: H } = props;
  const { t } = useI18n();
  const [doc] = useState(() => {
    const scale = props.scale ?? DRAWING_SCALE;
    const d = new DrawingDoc(W * scale, H * scale, scale, (n) => t('drawLayerName', { n }));
    return d;
  });
  const state = useStore(doc.state);
  const settings = useStore(drawSettings);
  const touch = useStore(touchUI);
  const tool = settings.tool;
  const view = useRef<HTMLCanvasElement | null>(null);
  const pointer = useRef<number | null>(null);
  /** The tool to go back to after the pipette. */
  const lastPainter = useRef<ToolId>(tool === 'picker' ? 'brush' : tool);
  const [pickerAt, setPickerAt] = useState<HTMLElement | null>(null);
  /** The ⚙ button whose brush card is open. */
  const [brushAt, setBrushAt] = useState<HTMLElement | null>(null);
  /** The form's current-colour circle whose menu of colours is open (as the phone's colour sheet). */
  const [colorsAt, setColorsAt] = useState<HTMLElement | null>(null);
  const [ring, setRing] = useState<{ x: number; y: number } | null>(null);
  const [shownWidth, setShownWidth] = useState(W);
  // On a phone the form is too small to draw in: straight to the whole screen.
  const [expanded, setExpanded] = useState(() => !!props.startExpanded || touchUI.get());
  // The PC form starts on «Кисть: Карандаш» (the author's pick); the whole screen and a phone keep the last tool.
  useEffect(() => {
    if (!touchUI.get()) setDrawSettings({ tool: 'brush', preset: 'pencil' });
  }, []);
  /** Zoom and pan over the whole screen. */
  const [zoom, setZoom] = useState<View>(NO_VIEW);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  /** Held keys: Space pans, Alt picks a colour for a moment. */
  const [held, setHeld] = useState({ space: false, alt: false });
  const heldRef = useRef(held);
  heldRef.current = held;
  const pan = useRef<{ id: number; x: number; y: number; from: View } | null>(null);
  /** Fingers on the whole-screen stage, a pinch under way, and whether fingers are still down after one. */
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{
    dist: number;
    mx: number;
    my: number;
    from: View;
  } | null>(null);
  const afterGesture = useRef(false);
  const strokeAt = useRef(0);
  /** The pen's pressure over the stroke under way (a lift reads 0, which isn't a light touch). */
  const pressure = useRef(new PressureTracker()).current;
  /** Where and when the last pen stroke ended, to tell the tip bouncing off from a new stroke. */
  const penEnd = useRef<{ x: number; y: number; at: number } | null>(null);
  const phone = usePhone();
  /** On a phone: the sheet open over the bottom bar, and whether the size and opacity sliders are put away. */
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const sheetShown = usePresence(sheet !== null);
  const lastSheet = useRef<Sheet>('tools');
  if (sheet) lastSheet.current = sheet;
  const [slidersAway, setSlidersAway] = useState(false);
  /** Moving the picture under the drawing instead of drawing. */
  const [pictureBad, setPictureBad] = useState(false);
  const photoPick = useRef<HTMLInputElement>(null);
  /** A transform under way (T, or a picture brought in): the panels wait, the frame is on the canvas. */
  const tfOn = !!state.transform;
  /** The corners keep the picture's shape (Shift: the other way round). */
  const [tfKeep, setTfKeep] = useState(true);
  /**
   * What waits while a transform is under way: a picture brought in, or T's frame from another tool.
   * The transform tool's own frame doesn't hold the panels: pressing one first lands what was moved.
   */
  const tfLock = tfOn && tool !== 'transform';
  const lock = tfLock ? ({ inert: '' } as Record<string, string>) : tfOn ? { onPointerDownCapture: () => doc.settleTransform() } : {};
  const stageBox = useRef<HTMLDivElement | null>(null);
  /** How a new selection joins the old one («Новое | Добавить | Вычесть»; Shift and Alt for one go). */
  const [selMode, setSelMode] = useState<SelectMode>('new');
  /** A rectangle or a lasso being dragged out, and its outline on screen. */
  const selDrag = useRef<{ kind: 'rect' | 'lasso'; mode: SelectMode; pts: StrokePoint[] } | null>(null);
  const [selDraft, setSelDraft] = useState<string | null>(null);
  const preset = activePreset(settings);
  /** «Кисть»'s preset in use, by its name. */
  const presetName = preset.name ?? t(`drawTool_${preset.id as 'pen' | 'pencil' | 'soft'}`);
  const iconOf = (id: ToolId): IconName => (id === 'select' ? SELECT_ICONS[settings.selectKind] : id === 'brush' ? preset.icon : TOOL_ICONS[id]);
  /** A tool's name; «Кисть» with its preset's. */
  const toolName = (id: ToolId) => (id === 'brush' ? `${t('drawTool_brush')}: ${presetName}` : t(`drawTool_${id}`));

  // The canvas on screen changes between the form and the whole screen; the drawing follows it.
  const resize = useRef<ResizeObserver | null>(null);
  const attachView = useCallback(
    (el: HTMLCanvasElement | null) => {
      view.current = el;
      resize.current?.disconnect();
      if (el) {
        doc.attach(el);
        // The laid-out width, not the zoomed one: the zoom is a transform on top.
        resize.current = new ResizeObserver(() => setShownWidth(el.offsetWidth || W));
        resize.current.observe(el);
      }
    },
    [doc, W],
  );
  useEffect(() => {
    // Mounted again with the same canvas (React's Strict Mode in development): show the drawing on it again.
    if (view.current) doc.attach(view.current);
    return () => {
      resize.current?.disconnect();
      doc.dispose();
    };
  }, [doc]);
  /** Screen px per brush unit (the brush ring's size). */
  const scale = (shownWidth * doc.unit) / doc.width;
  /** The form's row (tools + canvas): its width and how wide the canvas may get in it. */
  const [row, setRow] = useState({ width: 0, stageMax: Infinity });
  const rowObserver = useRef<ResizeObserver | null>(null);
  const mainRef = useCallback((el: HTMLDivElement | null) => {
    rowObserver.current?.disconnect();
    if (!el) return;
    const measure = () => {
      const stage = el.querySelector<HTMLElement>('.draw-stage');
      const max = stage ? parseFloat(getComputedStyle(stage).maxWidth) : NaN;
      setRow((r) => {
        const next = { width: el.clientWidth, stageMax: Number.isFinite(max) ? max : Infinity };
        return r.width === next.width && r.stageMax === next.stageMax ? r : next;
      });
    };
    rowObserver.current = new ResizeObserver(measure);
    rowObserver.current.observe(el);
    measure();
  }, []);

  const onEmptyChange = useRef(props.onEmptyChange);
  onEmptyChange.current = props.onEmptyChange;
  useEffect(() => onEmptyChange.current?.(state.empty), [state.empty]);

  useEffect(() => doc.setBackground(backgroundFill(settings.background)), [doc, settings.background]);
  const template = props.template;
  useEffect(() => {
    doc.setGuard(template?.allowed ?? null);
    return () => doc.setGuard(null);
  }, [doc, template]);
  /** The drawing as a picture for the template's preview, a few times a second while it changes. */
  const [tplPicture, setTplPicture] = useState<string | null>(null);
  useEffect(() => {
    if (!template?.preview) return;
    let timer = 0;
    const take = () => {
      timer = 0;
      const v = view.current;
      setTplPicture(v && !doc.isEmpty() ? v.toDataURL('image/png') : null);
    };
    const changed = () => {
      if (!timer) timer = window.setTimeout(take, 120);
    };
    doc.rendered.add(changed);
    changed();
    return () => {
      doc.rendered.delete(changed);
      clearTimeout(timer);
    };
  }, [doc, template]);
  const onSizeChange = useRef(props.onSizeChange);
  onSizeChange.current = props.onSizeChange;
  useEffect(() => onSizeChange.current?.(state.width, state.height), [state.width, state.height]);
  const tplPreview = template?.preview?.(tplPicture, state.width, state.height) ?? null;
  /** The size it started at, px: «Холст» goes up to it (or the place's own limit). */
  const startLong = Math.max(W, H) * (props.scale ?? DRAWING_SCALE);
  const rules: CanvasRules = { max: props.canvasMax ?? startLong, lockAspect: props.lockAspect ?? true };
  const reduced = () => Math.max(doc.width, doc.height) < startLong;
  /** A small picture enlarged by whole pixels to about the size it started at (see smallAs). */
  const enlarge = (c: HTMLCanvasElement): HTMLCanvasElement => (props.smallAs === 'file' || !reduced() ? c : upscaled(c, Math.max(1, Math.floor(startLong / Math.max(c.width, c.height)))));
  /** What the handle below needs of this render (it is made once per doc). */
  const out = useRef({ enlarge, reduced, smallAs: props.smallAs });
  out.current = { enlarge, reduced, smallAs: props.smallAs };
  const [fps, setFps] = useState<number>(() => Math.min(FPS_RANGE.max, Math.max(FPS_RANGE.min, Math.round(props.startFps ?? FPS_RANGE.start))));
  const fpsRef = useRef(fps);
  fpsRef.current = fps;
  const [playing, setPlaying] = useState(false);
  // Playing: the frames come round one after another at the chosen speed; nothing is drawn meanwhile.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const st = doc.state.get();
      if (st.frames.length < 2) return setPlaying(false);
      doc.selectFrame(st.frames[(st.frames.indexOf(st.activeFrame) + 1) % st.frames.length]!);
    }, 1000 / fps);
    return () => clearInterval(id);
  }, [playing, fps, doc]);
  useImperativeHandle(
    ref,
    () => ({
      toBlob: () => {
        const o = out.current;
        if (!o.reduced() || o.smallAs === 'file' || doc.isEmpty()) return doc.toBlob();
        const st = doc.state.get();
        const big = o.enlarge(doc.frameCanvases()[st.frames.indexOf(st.activeFrame)]!);
        return new Promise<Blob | null>((resolve) => big.toBlob(resolve, 'image/png'));
      },
      reset: () => doc.reset(),
      isEmpty: () => doc.isEmpty(),
      edited: () => doc.state.get().canUndo || doc.state.get().canRedo,
      frameCount: () => doc.frameCount,
      frameCanvases: () => doc.frameCanvases().map((c) => out.current.enlarge(c)),
      fps: () => fpsRef.current,
      pixelated: () => out.current.reduced(),
      snapshot: () => doc.snapshot(),
      resize: (w, h) => doc.resize(w, h, 'stretch', { x: 0.5, y: 0.5 }),
    }),
    [doc],
  );

  /** A picture (a file, a drop, a paste) comes in on a new layer with the transform frame round it; a GIF as its frames. */
  const addPicture = useCallback(
    (file: Blob, pasted = false) => {
      setPictureBad(false);
      void (async () => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (isGif(bytes)) {
          const gif = await decodeGifAsync(bytes);
          if (gif && gif.frames.length > 1) {
            const frames = gif.frames.map((px) => {
              const c = document.createElement('canvas');
              c.width = gif.width;
              c.height = gif.height;
              c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), gif.width, gif.height), 0, 0);
              return c;
            });
            doc.importPicture(props.frames ? frames : frames.slice(0, 1));
            return;
          }
        }
        const bmp = await createImageBitmap(file);
        // Our own piece coming back from the clipboard lands where it was cut from.
        const own = pasted && copied && copied.canvas.width === bmp.width && copied.canvas.height === bmp.height ? { x: copied.x, y: copied.y } : undefined;
        doc.importPicture([bmp], own);
      })().catch(() => setPictureBad(true));
    },
    [doc, props.frames],
  );
  useEffect(() => {
    if (props.image) addPicture(props.image);
  }, [props.image, addPicture]);
  const baseName = useRef(t('drawBaseLayer'));
  useEffect(() => {
    if (!props.base) return;
    let alive = true;
    void createImageBitmap(props.base)
      .then((bmp) => alive && doc.putBase(bmp, baseName.current))
      .catch(() => alive && setPictureBad(true));
    return () => {
      alive = false;
    };
  }, [props.base, doc]);
  const opening = useRef(props.opening);
  useEffect(() => {
    const o = opening.current;
    if (!o) return;
    // Once (an effect may run twice in development): a second time would lay the picture again.
    opening.current = null;
    if (o.kind === 'source') doc.restore(o.src);
    else doc.putBaseFrames(o.frames, baseName.current);
  }, [doc]);

  // The on-screen keyboard: the whole-screen editor keeps to what is visible above it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!expanded || !vv) return;
    const root = document.documentElement.style;
    const apply = () => {
      root.setProperty('--draw-vh', `${vv.height}px`);
      root.setProperty('--draw-vtop', `${vv.offsetTop}px`);
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      root.removeProperty('--draw-vh');
      root.removeProperty('--draw-vtop');
    };
  }, [expanded]);

  // Leaving the whole screen forgets the zoom.
  useEffect(() => {
    if (!expanded) setZoom(NO_VIEW);
  }, [expanded]);

  // Esc closes the colour menu, then leaves the whole screen — before the dialog under it hears it.
  useEffect(() => {
    if (!expanded && !pickerAt && !tfOn && !sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || typingIn(e.target) || discardAsked()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (pickerAt) setPickerAt(null);
      // The transform tool's frame, unmoved, lets Esc go on (to the sheet, out of the whole screen).
      else if (doc.transforming && (drawSettings.get().tool !== 'transform' || doc.transformChanged)) doc.cancelTransform();
      else if (sheet) setSheet(null);
      else setExpanded(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [expanded, pickerAt, tfOn, sheet, doc]);

  // The transform tool: the frame is on the active layer (or the selected piece) whenever there is
  // paint there; after «Применить», a layer or a frame picked, a step undone, it comes back.
  useEffect(() => {
    if (props.hidden || tool !== 'transform' || state.transform || state.layerEmpty || playing) return;
    doc.beginTransform();
  }, [props.hidden, tool, state, playing, doc]);

  // A phone's small form is not drawn in: a picture brought in to be placed opens the whole screen.
  useEffect(() => {
    if (phone && !expanded && !props.hidden && state.transform) setExpanded(true);
  }, [phone, expanded, props.hidden, state.transform]);

  const addPictureRef = useRef(addPicture);
  addPictureRef.current = addPicture;
  const docRef = useRef(doc);

  /** Ctrl+C / Ctrl+X: what is selected on the layer goes to the clipboard (and, cut, off the layer). */
  const copyOut = (cut: boolean) => {
    const piece = doc.copySelection();
    if (!piece) return;
    copied = piece;
    try {
      const blob = new Promise<Blob>((resolve, reject) => piece.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no png'))), 'image/png'));
      void navigator.clipboard?.write?.([new ClipboardItem({ 'image/png': blob })]).catch(() => undefined);
    } catch {
      // No image clipboard here: Ctrl+V pastes our own copy.
    }
    if (cut) doc.clear();
  };

  const chooseTool = (next: ToolId) => {
    // Leaving the transform tool lands what was moved.
    if (next !== 'transform' && doc.transforming) doc.settleTransform();
    // The phone's row of tools goes once one is picked.
    if (sheet === 'tools') setSheet(null);
    if (next !== 'picker') lastPainter.current = next;
    setDrawSettings({ tool: next });
  };
  /** A colour from the palette: the eraser or the pipette gives way to the last drawing tool. */
  const chooseColor = (c: string, remember: boolean) => {
    pickColor(c, remember);
    const now = drawSettings.get().tool;
    if (now === 'eraser' || now === 'picker') setDrawSettings({ tool: lastPainter.current === 'eraser' ? 'brush' : lastPainter.current });
  };

  // The editor's keys. It takes every key while on screen, so the game behind doesn't walk,
  // turn or open its chat; Esc, Tab and F1…F12 go on as usual, text fields keep theirs.
  const onKeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false);
  onKeyRef.current = (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const code = e.code;
    // A transform under way has the keys: Enter lands it, Ctrl+Z (or Esc) calls it off. With the
    // transform tool the other keys go on as usual, once what was moved has landed.
    if (doc.transforming) {
      if (code === 'Enter' || code === 'NumpadEnter') {
        if (!e.repeat) doc.applyTransform();
        return true;
      }
      if (mod && code === 'KeyZ') {
        if (!e.repeat) doc.undo();
        return true;
      }
      const lone = /^(Shift|Control|Alt|Meta)(Left|Right)$|^Space$/.test(code);
      if (drawSettings.get().tool !== 'transform' || lone || code === 'KeyT') return true;
      if (e.repeat) return true;
      doc.settleTransform();
    }
    if (mod && !e.altKey) {
      if (code === 'KeyZ' || code === 'KeyY') {
        if (!e.repeat) void (code === 'KeyY' || e.shiftKey ? doc.redo() : doc.undo());
        return true;
      }
      if ((code === 'Digit0' || code === 'Numpad0') && expanded) {
        setZoom(NO_VIEW);
        return true;
      }
      if (e.repeat && (code === 'KeyD' || code === 'KeyA' || code === 'KeyI' || code === 'KeyC' || code === 'KeyX')) return true;
      if (code === 'KeyD') {
        doc.deselect();
        return true;
      }
      if (code === 'KeyA') {
        doc.selectAll();
        return true;
      }
      if (code === 'KeyI' && e.shiftKey) {
        doc.invertSelection();
        return true;
      }
      if ((code === 'KeyC' || code === 'KeyX') && doc.hasSelection) {
        copyOut(code === 'KeyX');
        return true;
      }
      // Ctrl+V goes on to the browser: the paste comes back as a 'paste' event (see below).
      return false;
    }
    if (code === 'AltLeft' || code === 'AltRight') {
      if (!heldRef.current.alt) setHeld((h) => ({ ...h, alt: true }));
      return true;
    }
    if (e.altKey) return false;
    if (code === 'Space') {
      if (expanded && !heldRef.current.space) setHeld((h) => ({ ...h, space: true }));
      return expanded;
    }
    if (e.repeat && code !== 'BracketLeft' && code !== 'BracketRight') return !!TOOL_KEYS[code];
    const s = drawSettings.get();
    if (props.frames && expanded && (code === 'Comma' || code === 'Period')) {
      // , and . : the frame before or after (round the ends).
      const st = doc.state.get();
      const i = st.frames.indexOf(st.activeFrame) + (code === 'Period' ? 1 : -1);
      setPlaying(false);
      doc.selectFrame(st.frames[(i + st.frames.length) % st.frames.length]!);
      return true;
    }
    if (props.frames && expanded && code === 'KeyO') {
      doc.setOnion(!doc.state.get().onion);
      return true;
    }
    if (code === 'KeyN' && e.shiftKey) {
      // Layers are a whole-screen thing.
      if (expanded) doc.addLayer();
      return true;
    }
    const toolFor = TOOL_KEYS[code];
    if (toolFor && !e.shiftKey) {
      // U again switches the shape between a rectangle and an oval; W again goes round the ways to select.
      if (toolFor === 'shape' && s.tool === 'shape') setDrawSettings({ shape: s.shape === 'rect' ? 'ellipse' : 'rect' });
      else if (toolFor === 'brush' && s.tool === 'brush') nextPreset();
      else if (toolFor === 'select' && s.tool === 'select') setDrawSettings({ selectKind: SELECT_KINDS[(SELECT_KINDS.indexOf(s.selectKind) + 1) % SELECT_KINDS.length]! });
      else chooseTool(toolFor);
      return true;
    }
    if (code === 'BracketLeft' || code === 'BracketRight') {
      if (toolHasSize(s.tool)) setToolSetting(s.tool, { size: stepSize(s.tools[s.tool].size, code === 'BracketRight') });
      return true;
    }
    const opacity = digitOpacity(code);
    if (opacity !== null) {
      if (toolHasOpacity(s.tool)) setToolSetting(s.tool, { opacity: Math.max(OPACITY_MIN, opacity) });
      return true;
    }
    if (code === 'Delete' || code === 'Backspace') {
      doc.clear();
      return true;
    }
    if (code === 'KeyF') {
      setExpanded((x) => !x);
      return true;
    }
    return false;
  };
  const onKeyUpRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  onKeyUpRef.current = (e) => {
    if (e.code === 'Space' && heldRef.current.space) setHeld((h) => ({ ...h, space: false }));
    if ((e.code === 'AltLeft' || e.code === 'AltRight') && heldRef.current.alt) {
      // Alt alone would open Firefox's menu bar on release.
      e.preventDefault();
      setHeld((h) => ({ ...h, alt: false }));
    }
  };
  useEffect(() => {
    if (props.hidden) return;
    // The newest editor on screen hears the keys (not while a "throw it away?" card asks).
    const claim = claimKeys();
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typingIn(e.target) || !hasKeys(claim.id) || discardAsked()) return;
      if (e.code === 'Escape' || e.code === 'Tab' || /^F\d+$/.test(e.code)) return;
      if (onKeyRef.current(e)) e.preventDefault();
      e.stopImmediatePropagation();
    };
    // Releases go on to the game too, so a key held since before the editor opened lets go there.
    const up = (e: KeyboardEvent) => hasKeys(claim.id) && onKeyUpRef.current(e);
    const blur = () => setHeld({ space: false, alt: false });
    // Ctrl+V with a picture in the clipboard puts it under the drawing (not in a text field).
    const paste = (e: ClipboardEvent) => {
      if (!hasKeys(claim.id) || typingIn(e.target)) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (!file) {
        // The system clipboard didn't take our piece: it comes from our own copy, as a new layer in place.
        const text = e.clipboardData?.getData('text/plain');
        if (!copied || text) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        docRef.current.importPicture([copied.canvas], { x: copied.x, y: copied.y });
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      addPictureRef.current(file, true);
    };
    window.addEventListener('paste', paste, true);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => {
      claim.release();
      window.removeEventListener('paste', paste, true);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
    };
  }, [props.hidden]);
  // Put away, it isn't open over the whole screen either; brought back on a phone, it opens there again.
  useEffect(() => {
    setExpanded(!props.hidden && (!!props.startExpanded || touchUI.get()));
  }, [props.hidden, props.startExpanded]);

  const toCanvas = (e: { clientX: number; clientY: number; pointerType: string; pressure: number }): StrokePoint => {
    const r = view.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * doc.width) / r.width, y: ((e.clientY - r.top) * doc.height) / r.height, p: pressure.read(e) };
  };
  /** The tool's style for a stroke; `pointerType`: a mouse or a finger gets the fake pressure if the brush wants it. */
  const styleFor = (use: ToolId, pointerType: string): StrokeStyle => {
    const s = drawSettings.get();
    const preset = use === 'brush' ? activePreset(s) : null;
    const dynamics = preset ? preset.dynamics : use === 'eraser' && !s.eraserPixels ? s.dynamics.eraser : undefined;
    return {
      dynamics,
      fakePressure: !!dynamics?.fakePressure && pointerType !== 'pen',
      tool: preset ? (preset.kind === 'soft' ? 'soft' : 'pencil') : (use as Exclude<ToolId, 'brush'>),
      color: s.color,
      size: s.tools[use].size,
      opacity: s.tools[use].opacity,
      smoothing: s.smoothing,
      rope: (ROPE_PX * doc.width) / view.current!.getBoundingClientRect().width,
      perScreenPx: doc.width / view.current!.getBoundingClientRect().width,
      shape: s.shape,
      shapeFill: s.shapeFill,
      pixelEraser: s.eraserPixels,
    };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // The phone's small form only shows the picture: a tap opens it over the whole screen.
    if (phone && !expanded) {
      e.preventDefault();
      setExpanded(true);
      return;
    }
    if (playing) setPlaying(false);
    // One pointer draws at a time; the right mouse button doesn't; Space or the middle button pans.
    if (pointer.current !== null || pan.current || (e.pointerType === 'mouse' && e.button !== 0) || heldRef.current.space || doc.transforming || drawSettings.get().tool === 'transform') return;
    if (e.pointerType === 'pen') penSeen = true;
    if (e.pointerType === 'touch' && (penSeen || afterGesture.current || pinch.current)) return;
    // The tip bouncing off the screen right after a stroke would leave a stray dot.
    if (e.pointerType === 'pen' && isBounce(penEnd.current, { x: e.clientX, y: e.clientY, at: e.timeStamp })) return;
    pressure.reset();
    const pt = toCanvas(e);
    const s = drawSettings.get();
    if (s.tool === 'picker' || (heldRef.current.alt && s.tool !== 'select')) {
      const c = doc.colorAt(pt);
      if (c) pickColor(c, true);
      if (s.tool === 'picker') setDrawSettings({ tool: lastPainter.current });
      return;
    }
    if (s.tool === 'fill') {
      doc.fillAt(pt, s.color, s.tools.fill.opacity, s.fillPixels);
      return;
    }
    if (s.tool === 'select') {
      // Shift adds to the selection, Alt takes from it, for this one go.
      const mode: SelectMode = e.shiftKey ? 'add' : e.altKey || heldRef.current.alt ? 'sub' : selMode;
      if (s.selectKind === 'wand') {
        doc.selectWand(pt, s.wandTolerance, s.wandContiguous, mode);
        return;
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Followed without capture.
      }
      pointer.current = e.pointerId;
      strokeAt.current = performance.now();
      selDrag.current = { kind: s.selectKind, mode, pts: [pt] };
      setSelDraft(null);
      return;
    }
    const use = penErases(e) ? 'eraser' : s.tool;
    if (e.shiftKey && BRUSH_TOOLS.includes(use) && doc.straightTo(pt, styleFor(use, e.pointerType))) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A pointer the browser doesn't track (a synthetic one) draws without capture.
    }
    pointer.current = e.pointerId;
    strokeAt.current = performance.now();
    doc.begin(pt, styleFor(use, e.pointerType));
  };

  /** A rectangle or lasso let go: it joins the selection; a mere click (no drag) clears a fresh one. */
  const finishSel = (end: StrokePoint | null) => {
    const d = selDrag.current;
    selDrag.current = null;
    setSelDraft(null);
    if (!d || !end) return;
    if (d.kind === 'rect') d.pts = [d.pts[0]!, end];
    else d.pts.push(end);
    const r = view.current!.getBoundingClientRect();
    const xs = d.pts.map((p) => p.x);
    const ys = d.pts.map((p) => p.y);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * (r.width / doc.width);
    if (span < 3) {
      if (d.mode === 'new') doc.deselect();
      return;
    }
    if (d.kind === 'rect') doc.selectRect(d.pts[0]!, d.pts[1]!, d.mode);
    else doc.selectLasso(d.pts, d.mode);
  };

  // The wheel zooms around the pointer over the whole screen (a listener of its own: React's can't stop the page).
  const stageRef = useCallback((el: HTMLDivElement | null) => {
    const old = stageBox.current;
    if (old) old.removeEventListener('wheel', onWheel);
    stageBox.current = el;
    el?.addEventListener('wheel', onWheel, { passive: false });
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const box = stageBox.current;
      const canvasEl = view.current;
      if (!box || !canvasEl) return;
      const r = box.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      const next = zoomAt(zoomRef.current, factor, e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), zoomMax(canvasEl.offsetWidth, docRef.current.width));
      setZoom(clampView(next, canvasEl.offsetWidth, canvasEl.offsetHeight));
    }
  }, []);
  const onStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!(heldRef.current.space || (e.pointerType === 'mouse' && e.button === 1)) || pointer.current !== null) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Panning goes on without capture.
    }
    pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: zoomRef.current };
  };
  /** Two fingers: how far apart, and their middle from the stage's middle. */
  const fingers = () => {
    const [a, b] = [...touches.current.values()];
    const r = stageBox.current!.getBoundingClientRect();
    return { dist: Math.max(1, Math.hypot(b!.x - a!.x, b!.y - a!.y)), mx: (a!.x + b!.x) / 2 - (r.left + r.width / 2), my: (a!.y + b!.y) / 2 - (r.top + r.height / 2) };
  };
  // Before the canvas hears it: a second finger turns the touch into a pinch (a stroke just begun
  // is dropped, a longer one kept); with a pen about, one finger moves the zoomed canvas.
  const onStageDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const grab = () => {
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Followed without capture.
      }
    };
    if (touches.current.size === 2) {
      if (pointer.current !== null) {
        if (performance.now() - strokeAt.current < PINCH_GRACE_MS) doc.cancel();
        else doc.end(null);
        pointer.current = null;
        selDrag.current = null;
        setSelDraft(null);
      }
      pan.current = null;
      pinch.current = { ...fingers(), from: zoomRef.current };
      afterGesture.current = true;
      grab();
    } else if (touches.current.size === 1 && penSeen) {
      pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: zoomRef.current };
      grab();
    }
  };
  const onStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const canvasEl = view.current;
    if (!canvasEl) return;
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pz = pinch.current;
    if (pz && touches.current.size >= 2) {
      const now = fingers();
      const v = zoomAt(pz.from, now.dist / pz.dist, pz.mx, pz.my, zoomMax(canvasEl.offsetWidth, docRef.current.width));
      setZoom(clampView({ zoom: v.zoom, x: v.x + now.mx - pz.mx, y: v.y + now.my - pz.my }, canvasEl.offsetWidth, canvasEl.offsetHeight));
      return;
    }
    const p = pan.current;
    if (!p || p.id !== e.pointerId) return;
    setZoom(clampView({ ...p.from, x: p.from.x + e.clientX - p.x, y: p.from.y + e.clientY - p.y }, canvasEl.offsetWidth, canvasEl.offsetHeight));
  };
  const onStageUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pan.current?.id === e.pointerId) pan.current = null;
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    // The finger left after a pinch doesn't start drawing; all up, fingers draw again.
    if (!touches.current.size) afterGesture.current = false;
  };

  // The pixel pencil and the pixel eraser count in the canvas's own pixels (DrawingDoc.paint), the rest in `unit`s.
  const wholePixels = tool === 'pixel' || (tool === 'eraser' && settings.eraserPixels);
  const sizeShown = toolHasSize(tool) ? (settings.tools[tool].size * scale) / (wholePixels ? doc.unit : 1) : 0;
  const z = expanded ? zoom.zoom : 1;
  const effective = held.alt && tool !== 'select' ? 'picker' : tool;
  // The pixel pencil zoomed in all the way (or a wheel notch short of it): a grid over the canvas's pixels.
  const grid = expanded && tool === 'pixel' && gridShown(z, zoomMax(shownWidth, doc.width));
  // At the closest zooms (where the grid shows) the picture itself, its background, the grid and the
  // pencil's square are drawn on a canvas of their own under the zoomed stage, in screen px: every edge
  // between two of the picture's pixels on the device pixel nearest it, the same edge for the picture,
  // the checks and the grid. Firefox paints a canvas scaled up this far several screen px off where it
  // lays it out (and where a click lands), so a grid laid over it missed the pixels.
  const stageEl = useRef<HTMLDivElement>(null);
  const gridEl = useRef<HTMLCanvasElement>(null);
  const pencilAt = grid && ring && !held.space && !tfOn ? ring : null;
  useLayoutEffect(() => {
    const g = gridEl.current;
    const c = view.current;
    const st = stageEl.current;
    const host = g?.parentElement;
    if (!grid || !g || !c || !st || !host) return;
    const draw = () => {
      const cr = c.getBoundingClientRect();
      const hr = host.getBoundingClientRect();
      const dpr = devicePixelRatio || 1;
      // Only the part of the picture on the screen, its edges on device pixels.
      const l = Math.floor(Math.max(cr.left, hr.left) * dpr) / dpr;
      const t = Math.floor(Math.max(cr.top, hr.top) * dpr) / dpr;
      const r = Math.ceil(Math.min(cr.right, hr.right) * dpr) / dpr;
      const b = Math.ceil(Math.min(cr.bottom, hr.bottom) * dpr) / dpr;
      if (r <= l || b <= t) return;
      Object.assign(g.style, { left: `${l - hr.left}px`, top: `${t - hr.top}px`, width: `${r - l}px`, height: `${b - t}px` });
      g.width = Math.round((r - l) * dpr);
      g.height = Math.round((b - t) * dpr);
      const cs = getComputedStyle(st);
      // Cut along the canvas's drawn edge, as the picture is (its mask, scaled with the zoom).
      const out = (parseFloat(cs.getPropertyValue('--sk-out')) || 0) * z;
      const mask = cs.getPropertyValue('--sk-fill-mask').trim();
      if (mask) {
        g.style.setProperty('mask-image', mask);
        g.style.setProperty('mask-size', `${cr.width + 2 * out}px ${cr.height + 2 * out}px`);
        g.style.setProperty('mask-position', `${cr.left - l - out}px ${cr.top - t - out}px`);
      }
      const cw = cr.width / doc.width;
      const ch = cr.height / doc.height;
      const i0 = Math.max(0, Math.floor((l - cr.left) / cw));
      const i1 = Math.min(doc.width, Math.ceil((r - cr.left) / cw));
      const j0 = Math.max(0, Math.floor((t - cr.top) / ch));
      const j1 = Math.min(doc.height, Math.ceil((b - cr.top) / ch));
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = i0; i <= i1; i++) xs.push(Math.round((cr.left + i * cw - l) * dpr));
      for (let j = j0; j <= j1; j++) ys.push(Math.round((cr.top + j * ch - t) * dpr));
      const ctx = g.getContext('2d')!;
      ctx.clearRect(0, 0, g.width, g.height);
      const ni = i1 - i0;
      const nj = j1 - j0;
      if (ni <= 0 || nj <= 0) return;
      const px = c.getContext('2d')!.getImageData(i0, j0, ni, nj).data;
      const bg = settings.background;
      const checks = checkSize(doc.width, doc.height);
      const under = (i: number, j: number) => {
        if (bg === 'black' || bg === 'clearBlack') return '#000';
        if (bg === 'white' || bg === 'clearWhite') return '#fff';
        const odd = (Math.floor(i / checks) + Math.floor(j / checks)) % 2 === 1;
        return bg === 'checkDark' ? (odd ? '#2b2a28' : '#3d3b38') : odd ? '#e4e2dd' : '#fff';
      };
      for (let j = 0; j < nj; j++) {
        for (let i = 0; i < ni; i++) {
          const x = xs[i]!;
          const y = ys[j]!;
          const w = xs[i + 1]! - x;
          const h = ys[j + 1]! - y;
          ctx.fillStyle = under(i0 + i, j0 + j);
          ctx.fillRect(x, y, w, h);
          const k = (j * ni + i) * 4;
          if (px[k + 3]) {
            ctx.fillStyle = `rgba(${px[k]}, ${px[k + 1]}, ${px[k + 2]}, ${px[k + 3]! / 255})`;
            ctx.fillRect(x, y, w, h);
          }
        }
      }
      const line = Math.max(1, Math.round(dpr));
      ctx.fillStyle = cs.getPropertyValue('--grid-line').trim() || 'rgba(44, 42, 39, 0.28)';
      for (let i = i0 === 0 ? 1 : 0; i < xs.length && i0 + i < doc.width; i++) ctx.fillRect(xs[i]!, 0, line, g.height);
      for (let j = j0 === 0 ? 1 : 0; j < ys.length && j0 + j < doc.height; j++) ctx.fillRect(0, ys[j]!, g.width, line);
      // The pencil's square: the very pixels a click puts down.
      if (pencilAt) {
        const n = Math.max(1, Math.round(settings.tools[tool].size));
        const ax = Math.floor((pencilAt.x * z) / cw - (n - 1) / 2) - i0;
        const ay = Math.floor((pencilAt.y * z) / ch - (n - 1) / 2) - j0;
        const at = (a: number, list: number[], first: number) => list[Math.max(0, Math.min(list.length - 1, a))]! + (a < 0 ? a * first : a >= list.length ? (a - list.length + 1) * first : 0);
        const x0 = at(ax, xs, cw * dpr);
        const y0 = at(ay, ys, ch * dpr);
        const x1 = at(ax + n, xs, cw * dpr);
        const y1 = at(ay + n, ys, ch * dpr);
        ctx.fillStyle = 'rgba(44, 42, 39, 0.75)';
        ctx.fillRect(x0 - line, y0 - line, x1 - x0 + 2 * line, line * 3);
        ctx.fillRect(x0 - line, y1 - 2 * line, x1 - x0 + 2 * line, line * 3);
        ctx.fillRect(x0 - line, y0 - line, line * 3, y1 - y0 + 2 * line);
        ctx.fillRect(x1 - 2 * line, y0 - line, line * 3, y1 - y0 + 2 * line);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.fillRect(x0, y0, x1 - x0, line);
        ctx.fillRect(x0, y1 - line, x1 - x0, line);
        ctx.fillRect(x0, y0, line, y1 - y0);
        ctx.fillRect(x1 - line, y0, line, y1 - y0);
      }
    };
    draw();
    doc.onRender = draw;
    addEventListener('resize', draw);
    return () => {
      if (doc.onRender === draw) doc.onRender = null;
      removeEventListener('resize', draw);
    };
  }, [grid, z, zoom.x, zoom.y, shownWidth, doc, state.width, state.height, settings.background, pencilAt, tool, settings.tools]);
  // A tile of the checks' pattern holds two of them each way.
  const checks = checkSize(doc.width, doc.height);

  const canvas = (
    <div
      ref={stageEl}
      className="draw-stage"
      data-pixview={grid || undefined}
      style={
        expanded
          ? { width: `min(100cqw, calc(100cqh * ${doc.width} / ${doc.height}))`, transform: z !== 1 || zoom.x || zoom.y ? `translate(${zoom.x}px, ${zoom.y}px) scale(${z})` : undefined }
          : // The PC form: as wide as the row lets it, but no taller than 60 % of the window (CSS reads the shape).
            ({ ['--draw-ar' as string]: doc.width / doc.height } as CSSProperties)
      }
    >
      <canvas
        ref={attachView}
        data-small={reduced() || undefined}
        className={`drawing-pad draw-canvas ${props.className ?? ''}`}
        data-tool={tfOn ? 'transform' : effective}
        data-bg={settings.background}
        data-zoomed={z > 1 || undefined}
        style={{ aspectRatio: `${doc.width} / ${doc.height}`, ['--check-x' as string]: `${(200 * checks) / doc.width}%`, ['--check-y' as string]: `${(200 * checks) / doc.height}%` }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={onDown}
        onPointerMove={(e) => {
          if (e.pointerType !== 'touch') {
            const r = e.currentTarget.getBoundingClientRect();
            // Inside the stage, which the zoom scales: back to its own units.
            setRing({ x: (e.clientX - r.left) / z, y: (e.clientY - r.top) / z });
          }
          if (e.pointerId !== pointer.current) return;
          // Every point the device reported since the last frame, not just the latest.
          const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
          const pts = (events.length ? events : [e.nativeEvent]).map(toCanvas);
          const d = selDrag.current;
          if (d) {
            if (d.kind === 'rect') d.pts = [d.pts[0]!, pts[pts.length - 1]!];
            else d.pts.push(...pts);
            setSelDraft(d.kind === 'rect' ? rectPath(d.pts[0]!, d.pts[1]!) : lassoPath(d.pts));
            return;
          }
          doc.move(pts, e.shiftKey);
        }}
        onPointerLeave={() => setRing(null)}
        onPointerUp={(e) => {
          if (e.pointerId !== pointer.current) return;
          pointer.current = null;
          if (selDrag.current) return finishSel(toCanvas(e));
          if (e.pointerType === 'pen') penEnd.current = { x: e.clientX, y: e.clientY, at: e.timeStamp };
          doc.end(toCanvas(e), e.shiftKey);
        }}
        onPointerCancel={(e) => {
          if (e.pointerId !== pointer.current) return;
          pointer.current = null;
          if (selDrag.current) return finishSel(null);
          doc.end(null);
        }}
      />
      {template && (
        <svg className="draw-tpl" viewBox={`0 0 ${doc.width} ${doc.height}`} preserveAspectRatio="none" aria-hidden>
          {template.guides(doc.width, doc.height)}
        </svg>
      )}
      {!tfOn && <SelectionAnts path={state.selection?.path ?? null} draft={selDraft} width={doc.width} height={doc.height} />}
      {state.transform && <TransformFrame place={state.transform.place} width={doc.width} height={doc.height} keep={tfKeep} onChange={(pl) => doc.setPlacement(pl)} />}
      {ring && !grid && sizeShown > 0 && !held.space && !tfOn && effective !== 'picker' && (
        <span className="draw-ring" data-square={tool === 'pixel' || (tool === 'eraser' && settings.eraserPixels) || undefined} style={{ left: ring.x, top: ring.y, width: Math.max(4, sizeShown), height: Math.max(4, sizeShown) }} aria-hidden />
      )}
      {!expanded && (
        <Button variant="ghost" className="btn-icon draw-expand" onClick={() => setExpanded(true)} title={t('drawExpand')} aria-label={t('drawExpand')}>
          <Icon name="expand" />
        </Button>
      )}
    </div>
  );

  const backgroundPick = (
    <Dropdown<DrawBackground>
      className="draw-bg-pick dd-sketch"
      aria-label={t('drawBackground')}
      value={settings.background}
      options={DRAW_BACKGROUNDS.map((b) => ({ value: b, label: t(BG_LABEL[b]) }))}
      onChange={(background) => setDrawSettings({ background })}
    />
  );
  // «Фон и Холст»: what lies under the drawing and its size.
  const picturePanel = (
    <div className="draw-picture stack-sm">
      <div className="draw-bg-row">
        <span className="draw-bg-label small muted">{t('drawBackground')}</span>
        {backgroundPick}
      </div>
      <CanvasSize doc={doc} state={state} rules={rules} />
      {pictureBad && <Note tone="error">{t('imageUnreadable')}</Note>}
    </div>
  );

  // In the form the tools stand left of the canvas in two columns (as in the layout), three if it is low.
  const cell = touch ? TOOL_CELL_TOUCH : TOOL_CELL;
  // As few columns as fit beside the canvas's height. Worked out from the whole row's width (not
  // the canvas's, which the columns themselves narrow — that would feed on itself).
  const toolsHigh = (cols: number) => Math.ceil(TOOLS.length / cols) * (cell + TOOL_GAP) - TOOL_GAP + 6;
  const canvasHigh = (cols: number) => (Math.min(row.stageMax, row.width - cols * (cell + TOOL_GAP) - 16) * doc.height) / doc.width;
  const cols = row.width ? ([2, 3].find((c) => toolsHigh(c) <= canvasHigh(c)) ?? 3) : 2;
  const rows = Math.ceil(TOOLS.length / cols);
  const tools = (
    <div
      className="draw-tools"
      role="group"
      style={expanded ? undefined : { gridTemplateRows: `repeat(${Math.min(rows, TOOLS.length)}, ${cell}px)`, gridAutoColumns: `${cell}px` }}
      data-grid={expanded ? undefined : true}
    >
      {TOOLS.map((id) => {
        const label = `${toolName(id)} (${toolKeyLabel(id)})`;
        return (
          <button key={id} type="button" className="draw-tool" data-tool={id} aria-pressed={tool === id} title={label} aria-label={toolName(id)} onClick={() => chooseTool(id)}>
            <Icon name={iconOf(id)} />
          </button>
        );
      })}
    </div>
  );

  /** Where the layers are kept (only on this device), by «Слои». */
  const layersTip = props.keepsLayers && <InfoTip id="drawLayersKept" title={t('drawLayers')} />;
  const manyLayers = state.layers.length > 1;
  const manyFrames = state.frames.length > 1;
  const framesBar = props.frames && (
    <div className="draw-frames-wrap" {...lock}>
      <FramesBar doc={doc} state={state} fps={fps} onFps={setFps} playing={playing} onPlay={setPlaying} />
    </div>
  );
  const tfBar = state.transform && <TransformBar doc={doc} place={state.transform.place} smooth={state.transform.smooth} keep={tfKeep} onKeep={setTfKeep} />;
  const activeLayer = state.layers.find((l) => l.id === state.activeLayer) ?? state.layers[0]!;
  const history = (
    <div className="draw-history">
      <Button variant="ghost" className="btn-icon" disabled={!state.canUndo} onClick={() => doc.undo()} title={t('drawUndo', { mod: MOD_KEY })} aria-label={t('drawUndo', { mod: MOD_KEY })}>
        <Icon name="undo" />
      </Button>
      <Button variant="ghost" className="btn-icon" disabled={!state.canRedo} onClick={() => doc.redo()} title={t('drawRedo', { mod: MOD_KEY })} aria-label={t('drawRedo', { mod: MOD_KEY })}>
        <Icon name="redo" />
      </Button>
      <Button size="sm" variant="ghost" className="draw-clear" disabled={state.layerEmpty} onClick={() => doc.clear()} title={t('drawClearKey')} aria-label={manyLayers ? t('drawClearLayer') : t('drawClear')}>
        <Icon name="trash" className="draw-clear-icon" />
        <span className="draw-clear-label">{manyLayers ? t('drawClearLayer') : t('drawClear')}</span>
      </Button>
    </div>
  );

  const ownColor = !DRAW_COLORS.includes(settings.color as (typeof DRAW_COLORS)[number]) && !settings.recent.includes(settings.color);
  // The ready colours and «any colour» on one line (they shrink rather than wrap); the recent ones on a line of their own.
  const colors = (
    <div className="draw-colors">
      {DRAW_COLORS.map((c) => (
        <button key={c} type="button" className="swatch" aria-pressed={c === settings.color} style={{ background: c, ['--sw' as string]: c }} onClick={() => chooseColor(c, false)} title={t('drawColor', { color: c })} />
      ))}
      <button
        type="button"
        className="swatch swatch-own draw-any"
        data-on={!!pickerAt || ownColor}
        aria-expanded={!!pickerAt}
        title={t('drawAnyColor')}
        aria-label={t('drawAnyColor')}
        onClick={(e) => setPickerAt(pickerAt ? null : e.currentTarget)}
      />
    </div>
  );
  const recent = settings.recent.length > 0 && (
    <div className="draw-recent" role="group" aria-label={t('drawRecent')}>
      <span className="tiny muted">{t('drawRecentShort')}</span>
      {settings.recent.map((c) => (
        <button key={c} type="button" className="swatch swatch-sm" aria-pressed={c === settings.color} style={{ background: c, ['--sw' as string]: c }} onClick={() => chooseColor(c, true)} title={t('drawColor', { color: c })} />
      ))}
    </div>
  );

  const opacity = settings.tools[tool].opacity;
  // The tool's own choices (in the options, and in the phone's row of tools).
  const shapeChoice = tool === 'shape' && (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <div className="draw-tools" role="group">
        {(['rect', 'ellipse'] as ShapeKind[]).map((k) => (
          <button key={k} type="button" className="draw-tool" aria-pressed={settings.shape === k} title={t(`drawShape_${k}`)} aria-label={t(`drawShape_${k}`)} onClick={() => setDrawSettings({ shape: k })}>
            <Icon name={k} />
          </button>
        ))}
      </div>
      <Segmented<ShapeFill>
        value={settings.shapeFill}
        options={(['outline', 'filled'] as ShapeFill[]).map((f) => ({ value: f, label: t(`drawShape_${f}`) }))}
        onChange={(shapeFill) => setDrawSettings({ shapeFill })}
      />
    </div>
  );
  const edgesChoice = (tool === 'eraser' || tool === 'fill') && (
    <div className="draw-bar">
      <span className="tiny muted field-label">
        {t('drawEdges')}
        <InfoTip id="drawEdges" title={t('drawEdges')} />
      </span>
      <Segmented<'smooth' | 'pixels'>
        value={(tool === 'eraser' ? settings.eraserPixels : settings.fillPixels) ? 'pixels' : 'smooth'}
        options={[
          { value: 'smooth', label: t('drawEdges_smooth') },
          { value: 'pixels', label: t('drawEdges_pixels') },
        ]}
        onChange={(v) => setDrawSettings(tool === 'eraser' ? { eraserPixels: v === 'pixels' } : { fillPixels: v === 'pixels' })}
      />
    </div>
  );
  const smoothChoice = toolSmooths(tool) && tool !== 'pixel' && !(tool === 'eraser' && settings.eraserPixels) && (
    <div className="draw-bar">
      <span className="tiny muted field-label">
        {t('drawSmoothing')}
        <InfoTip id="drawSmoothing" title={t('drawSmoothing')} />
      </span>
      <Segmented value={settings.smoothing} options={SMOOTHINGS.map((s) => ({ value: s, label: t(`drawSmoothing_${s}`) }))} onChange={(smoothing) => setDrawSettings({ smoothing })} />
    </div>
  );
  // The selection: how it is made (in the selection tool's options), and what to do with it (while something is selected, whatever the tool).
  const selectChoice = tool === 'select' && (
    <div className="draw-bar draw-select-bar">
      <div className="draw-tools" role="group" aria-label={t('drawTool_select')}>
        {SELECT_KINDS.map((k) => (
          <button key={k} type="button" className="draw-tool" data-kind={k} aria-pressed={settings.selectKind === k} title={t(`drawSelect_${k}`)} aria-label={t(`drawSelect_${k}`)} onClick={() => setDrawSettings({ selectKind: k })}>
            <Icon name={SELECT_ICONS[k]} />
          </button>
        ))}
      </div>
      <span className="draw-sel-mode" title={t('drawSelModeHint')}>
        <Segmented<SelectMode> value={selMode} options={SELECT_MODES.map((m) => ({ value: m, label: t(`drawSelMode_${m}`) }))} onChange={setSelMode} />
      </span>
      {settings.selectKind === 'wand' && (
        <>
          <label className="draw-slider draw-wand-tol">
            <span className="tiny muted">{t('drawWandTolerance')}</span>
            <RangeBar label={t('drawWandTolerance')} min={0} max={WAND_MAX} value={settings.wandTolerance} onChange={(wandTolerance) => setDrawSettings({ wandTolerance })} />
            <ValueEdit className="tiny draw-value" label={t('drawWandTolerance')} min={0} max={WAND_MAX} value={settings.wandTolerance} onChange={(wandTolerance) => setDrawSettings({ wandTolerance })} />
          </label>
          <Toggle label={t('drawWandContiguous')} checked={settings.wandContiguous} onChange={(wandContiguous) => setDrawSettings({ wandContiguous })} />
        </>
      )}
    </div>
  );
  const selActions = state.selection && !tfOn && (
    <div className="draw-bar draw-sel-actions" role="group" aria-label={t('drawTool_select')}>
      <Button size="sm" variant="ghost" onClick={() => doc.deselect()} title={t('drawSelNoneHint', { mod: MOD_KEY })}>
        {t('drawSelNone')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => doc.invertSelection()} title={t('drawSelInvertHint', { mod: MOD_KEY })}>
        {t('drawSelInvert')}
      </Button>
      <Button size="sm" variant="ghost" disabled={state.layerEmpty} onClick={() => doc.clear()} title={t('drawSelEraseHint')}>
        <Icon name="trash" /> {t('drawSelErase')}
      </Button>
    </div>
  );
  /** The tool whose card the brush's circle opens: «Кисть» (its presets) or the eraser (its settings); not the pixel pencil, nor the eraser taking whole pixels. */
  const dynamicBrush = tool === 'brush' ? 'brush' : tool === 'eraser' && !settings.eraserPixels ? 'eraser' : null;
  const cardTitle = dynamicBrush === 'eraser' ? `${t('drawBrushSettings')}: ${t('drawTool_eraser')}` : t('drawPresets');
  const previewDot = (
    <span
      data-square={tool === 'pixel' || (tool === 'eraser' && settings.eraserPixels) || undefined}
      // Under 10 px the hand-drawn blot is not drawn at all (too small for a pencil line): CSS fills it plainly.
      data-tiny={Math.min(40, Math.max(2, sizeShown)) < 10 || undefined}
      style={{
        width: Math.min(40, Math.max(2, sizeShown)),
        height: Math.min(40, Math.max(2, sizeShown)),
        ['--dot' as string]: tool === 'eraser' ? 'transparent' : settings.color,
        opacity: tool === 'eraser' ? 1 : opacity,
      }}
    />
  );
  const sizeBar = toolHasSize(tool) && (
    <>
      {dynamicBrush ? (
        <button
          type="button"
          className="draw-preview draw-preview-btn"
          aria-pressed={!!brushAt}
          aria-haspopup="dialog"
          onClick={(e) => setBrushAt(brushAt ? null : e.currentTarget)}
          title={dynamicBrush === 'brush' ? `${t('drawPresetsHint')} (${presetName})` : cardTitle}
          aria-label={dynamicBrush === 'brush' ? `${t('drawPresetsHint')} (${presetName})` : cardTitle}
        >
          {previewDot}
        </button>
      ) : (
        <span className="draw-preview" aria-hidden>
          {previewDot}
        </span>
      )}
      <label className="draw-slider" title={t('drawSizeKeys')}>
        <span className="tiny muted">{t('brushSize')}</span>
        <RangeBar label={t('brushSize')} min={SIZE_MIN} max={SIZE_MAX} value={settings.tools[tool].size} onChange={(size) => setToolSetting(tool, { size })} />
        <ValueEdit className="tiny draw-value" label={t('brushSize')} min={SIZE_MIN} max={SIZE_MAX} value={settings.tools[tool].size} onChange={(size) => setToolSetting(tool, { size })} />
      </label>
    </>
  );
  const opacityBar = toolHasOpacity(tool) && (
    <label className="draw-slider" title={t('drawOpacityKeys')}>
      <span className="tiny muted">{t('drawOpacity')}</span>
      <RangeBar
        label={t('drawOpacity')}
        min={Math.round(OPACITY_MIN * 100)}
        max={100}
        value={Math.round(opacity * 100)}
        onChange={(v) => setToolSetting(tool, { opacity: v / 100 })}
      />
      <ValueEdit className="tiny draw-value" label={t('drawOpacity')} suffix="%" min={Math.round(OPACITY_MIN * 100)} max={100} value={Math.round(opacity * 100)} onChange={(v) => setToolSetting(tool, { opacity: v / 100 })} />
    </label>
  );
  const options = (
    <>
      {tool === 'transform' && !tfOn && state.layerEmpty && <span className="small muted">{t('drawTfNothing')}</span>}
      {selectChoice}
      {selActions}
      {(toolHasSize(tool) || toolHasOpacity(tool) || tool === 'shape') && (
        <div className="draw-bar draw-options">
          {sizeBar}
          {opacityBar}
          {shapeChoice}
        </div>
      )}
      {edgesChoice}
      {smoothChoice}
    </>
  );
  // The form on a PC (the author's layout): one row over the canvas with only what drawing needs (the
  // tool, its size, its own choices, «Фон», «Очистить», ↶ ↷); the rest is over the whole screen (⤢).
  const leanOptions = (
    <>
      {tool === 'transform' && !tfOn && state.layerEmpty && <span className="small muted">{t('drawTfNothing')}</span>}
      {selectChoice}
      {selActions}
      {(toolHasSize(tool) || tool === 'shape') && (
        <div className="draw-bar draw-options">
          {/* No brush sample and no number here (the author's layout): just the size. */}
          {toolHasSize(tool) && (
            <label className="draw-slider" title={`${t('brushSize')}: ${settings.tools[tool].size} (${t('drawSizeKeys')})`}>
              <span className="tiny muted">{t('brushSize')}</span>
              <RangeBar label={t('brushSize')} min={SIZE_MIN} max={SIZE_MAX} value={settings.tools[tool].size} onChange={(size) => setToolSetting(tool, { size })} />
            </label>
          )}
          {shapeChoice}
        </div>
      )}
    </>
  );
  // «Фото»: a picture from the device (on a phone also the camera), the same way a dropped or pasted one comes in.
  const photoInput = (
    <input
      ref={photoPick}
      type="file"
      accept="image/*"
      hidden
      onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        // The same photo again must count as a change.
        e.currentTarget.value = '';
        if (!file) return;
        setPlaying(false);
        setSheet(null);
        addPicture(file);
      }}
    />
  );
  const pickPhoto = () => photoPick.current?.click();
  /** The form's camera, a button like the tools'. */
  const photoTool = (
    <>
      <button type="button" className="draw-tool draw-photo-tool" onClick={pickPhoto} title={t('drawPhotoHint')} aria-label={t('drawPhotoHint')}>
        <Icon name="camera" />
      </button>
      {photoInput}
    </>
  );

  // The form's five tools in one column, and on the canvas's right the current colour (its menu of
  // colours on a click, as on a phone) over the last four colours used.
  const miniTools = (
    <div className="draw-tools draw-mini-tools" role="group">
      {MINI_TOOLS.map((id) => (
        <button key={id} type="button" className="draw-tool" data-tool={id} aria-pressed={tool === id} title={`${toolName(id)} (${toolKeyLabel(id)})`} aria-label={toolName(id)} onClick={() => chooseTool(id)}>
          <Icon name={iconOf(id)} />
        </button>
      ))}
    </div>
  );
  const miniColors = (
    <div className="draw-mini-colors" role="group" aria-label={t('drawColorTitle')}>
      <button
        type="button"
        className="swatch draw-mini-current"
        aria-pressed={!!colorsAt}
        aria-haspopup="dialog"
        style={{ background: settings.color, ['--sw' as string]: settings.color }}
        onClick={(e) => setColorsAt(colorsAt ? null : e.currentTarget)}
        title={t('drawColorTitle')}
        aria-label={t('drawColorTitle')}
      />
      {settings.recent
        .filter((c) => c !== settings.color)
        .slice(0, 4)
        .map((c) => (
          <button key={c} type="button" className="swatch swatch-sm" style={{ background: c, ['--sw' as string]: c }} onClick={() => chooseColor(c, true)} title={t('drawColor', { color: c })} />
        ))}
      {photoTool}
    </div>
  );
  const colorsCard = colorsAt && (
    <DrawPopover anchor={colorsAt} onClose={() => setColorsAt(null)} className="draw-colors-popover" label={t('drawColorTitle')}>
      <span className="h3 draw-dock-head">{t('drawColorTitle')}</span>
      {colors}
      {recent}
    </DrawPopover>
  );

  const popover = (
    <>
      {pickerAt && <ColorPopover anchor={pickerAt} color={settings.color} onChange={(c) => chooseColor(c, false)} onPick={(c) => chooseColor(c, true)} onClose={() => setPickerAt(null)} />}
      {brushAt && dynamicBrush && (
        <DrawPopover anchor={brushAt} onClose={() => setBrushAt(null)} className="draw-brush-popover" label={cardTitle}>
          <span className="h3 draw-dock-head">{cardTitle}</span>
          <BrushCard key={dynamicBrush} which={dynamicBrush} />
        </DrawPopover>
      )}
    </>
  );

  if (props.hidden) return null;

  if (expanded && !phone) {
    const t1 = toolName(tool);
    return (
      <>
        <div className="draw stack-sm">
          <div className="draw-away small muted" style={{ aspectRatio: `${doc.width} / ${doc.height}` }}>
            <span>{t('drawOpenFull')}</span>
            <Button size="sm" onClick={() => setExpanded(false)}>
              {t('drawCollapse')}
            </Button>
          </div>
        </div>
        {createPortal(
          <DropZone className="draw-full" kinds={['image']} hint={t('drawDropHint')} onFiles={([f]) => addPicture(f!)} onReject={() => setPictureBad(true)}>
            {/* One row: the tool and its options, then undo, zoom and «Свернуть». */}
            <div className="draw draw-full-top draw-optbar">
              <span className="draw-optbar-tool" title={tfOn ? t('drawTfTitle') : t1}>
                <Icon name={tfOn ? 'transform' : iconOf(tool)} />
                <span className="small">{tfOn ? t('drawTfTitle') : t1.split(' - ')[0]}</span>
              </span>
              <div className="draw-optbar-scroll">{tfBar ?? options}</div>
              <div className="draw-optbar-end">
                {/* A tablet or a phone on its side: the labelled button up here, where a short screen can't hide it. */}
                {touch && (
                  <Button variant="primary" size="sm" className="draw-photo-main" onClick={pickPhoto} disabled={tfLock} aria-label={t('drawPhotoHint')}>
                    <Icon name="camera" /> <span className="draw-photo-label">{t('drawPhoto')}</span>
                  </Button>
                )}
                {history}
                <span className="draw-sep" aria-hidden />
                <button type="button" className="draw-zoom-chip small" disabled={z === 1 && !zoom.x && !zoom.y} onClick={() => setZoom(NO_VIEW)} title={`${t('drawZoomReset')} (${MOD_KEY}+0)`}>
                  {Math.round(z * 100)}%
                </button>
                <Button variant="primary" size="sm" className="draw-collapse" onClick={() => setExpanded(false)} aria-label={t('drawCollapse')} title={`${t('drawCollapse')} (F, Esc)`}>
                  <Icon name="collapse" /> <span className="draw-collapse-label">{t('drawCollapse')}</span>
                </Button>
              </div>
            </div>
            <div className="draw draw-full-main">
              <aside className="draw-full-tools" {...lock}>
                {tools}
              </aside>
              <div className="draw-full-center">
                {framesBar}
                <div
                className="draw-full-stage"
                ref={stageRef}
                data-panning={held.space || !!pan.current || undefined}
                onPointerDown={onStageDown}
                onPointerDownCapture={onStageDownCapture}
                onPointerMove={onStageMove}
                onPointerUp={onStageUp}
                onPointerCancel={onStageUp}
                onAuxClick={(e) => e.preventDefault()}
              >
                {grid && <canvas ref={gridEl} className="draw-grid" aria-hidden />}
                {canvas}
              </div>
                <div className="draw-status tiny muted">
                  <span>
                    {doc.width}×{doc.height}
                  </span>
                  <span>{t('drawStatusLayer', { name: activeLayer.name })}</span>
                  <span className="grow" />
                  <span>{Math.round(z * 100)}%</span>
                </div>
                {props.fullscreenExtra && <div className="draw-full-chat">{props.fullscreenExtra}</div>}
              </div>
              <aside className="draw-full-side draw-dock" {...lock}>
                {tplPreview && <section className="card draw-dock-panel">{tplPreview}</section>}
                <section className="card draw-dock-panel">
                  <h3 className="draw-dock-head">{t('drawColorTitle')}</h3>
                  <ColorPicker inline color={settings.color} onChange={(c) => chooseColor(c, false)} onPick={(c) => chooseColor(c, true)} onClose={() => undefined} />
                  <div className="draw-full-quick">{colors}</div>
                  {recent}
                </section>
                <section className="card draw-dock-panel">
                  <h3 className="draw-dock-head">{t('drawBgCanvas')}</h3>
                  {picturePanel}
                </section>
                <section className="card draw-dock-panel draw-dock-layers">
                  <h3 className="draw-dock-head">
                    {t('drawLayers')}
                    {layersTip}
                  </h3>
                  <LayersPanel doc={doc} state={state} onClear={() => doc.clear()} onPhoto={pickPhoto} />
                </section>
              </aside>
            </div>
            {popover}
            {photoInput}
          </DropZone>,
          document.body,
        )}
      </>
    );
  }

  if (expanded) {
    const size = settings.tools[tool].size;
    const step = (v: number, d: number, min: number, max: number) => Math.min(max, Math.max(min, v + d));
    const sheetTitle: Record<Sheet, string> = { tools: t('drawToolsTitle'), color: t('drawColorTitle'), layers: t('drawLayers'), picture: t('drawBgCanvas'), brush: cardTitle };
    const open = (which: Sheet) => setSheet(sheet === which ? null : which);
    const shown = sheet ?? lastSheet.current;
    return (
      <>
        <div className="draw stack-sm">
          <div className="draw-away small muted" style={{ aspectRatio: `${doc.width} / ${doc.height}` }}>
            <span>{t('drawOpenFull')}</span>
            <Button size="sm" onClick={() => setExpanded(false)}>
              {t('drawCollapse')}
            </Button>
          </div>
        </div>
        {createPortal(
          <DropZone className="draw-full draw-full-phone" kinds={['image']} hint={t('drawDropHint')} onFiles={([f]) => addPicture(f!)} onReject={() => setPictureBad(true)}>
            <div className="draw draw-full-top">
              <Button variant="ghost" className="btn-icon draw-round" disabled={!state.canUndo} onClick={() => doc.undo()} aria-label={t('drawUndo', { mod: MOD_KEY })}>
                <Icon name="undo" />
              </Button>
              <Button variant="ghost" className="btn-icon draw-round" disabled={!state.canRedo} onClick={() => doc.redo()} aria-label={t('drawRedo', { mod: MOD_KEY })}>
                <Icon name="redo" />
              </Button>
              <Button variant="ghost" className="btn-icon draw-round draw-clear" disabled={state.layerEmpty} onClick={() => doc.clear()} aria-label={manyLayers ? t('drawClearLayer') : t('drawClear')}>
                <Icon name="trash" />
              </Button>
              {/* The zoom and «Сбросить» in the middle of the row, between «Очистить» and the canvas's button. */}
              <span className="draw-top-mid">
                {z !== 1 && (
                  <span className="draw-zoom">
                    <span className="small">{Math.round(z * 100)}%</span>
                    <Button size="sm" variant="ghost" onClick={() => setZoom(NO_VIEW)} title={`${MOD_KEY}+0`}>
                      {t('drawZoomReset')}
                    </Button>
                  </span>
                )}
              </span>
              {props.fullscreenExtra}
              <Button variant="primary" className="draw-photo-main" onClick={pickPhoto} disabled={tfLock} aria-label={t('drawPhotoHint')}>
                <Icon name="camera" /> <span className="draw-photo-label">{t('drawPhoto')}</span>
              </Button>
              {photoInput}
              <Button variant="ghost" className="btn-icon draw-round" data-sheet="picture" aria-pressed={sheet === 'picture'} onClick={() => open('picture')} aria-label={t('drawBgCanvas')}>
                <Icon name="image" />
              </Button>
            </div>
            {tplPreview && <div className="draw-tpl-strip">{tplPreview}</div>}
            <div className="draw draw-full-main">
              <div
                className="draw-full-stage"
                ref={stageRef}
                data-panning={held.space || !!pan.current || undefined}
                onPointerDown={onStageDown}
                onPointerDownCapture={onStageDownCapture}
                onPointerMove={onStageMove}
                onPointerUp={onStageUp}
                onPointerCancel={onStageUp}
                onAuxClick={(e) => e.preventDefault()}
              >
                {grid && <canvas ref={gridEl} className="draw-grid" aria-hidden />}
                {canvas}
              </div>
            </div>
            <div className="draw draw-phone-low">
              {/* What lies over the canvas above the bar: a paper card of its own when the zoomed picture runs under it. */}
              <div className="draw draw-phone-deck">
                {tfBar}
                {!tfLock && framesBar}
                {/* The selection's actions while something is selected, then the tool's own choices (shape, edges,
                    smoothing, how to select), always there over the sliders. */}
                {!tfOn && selActions && <div className="draw-phone-selrow sk-scroll">{selActions}</div>}
                {!tfOn && !slidersAway && (shapeChoice || edgesChoice || smoothChoice || selectChoice) && (
                  <div className="draw-phone-selrow draw-phone-opts sk-scroll">
                    {shapeChoice}
                    {edgesChoice}
                    {smoothChoice}
                    {selectChoice}
                  </div>
                )}
                {!slidersAway && !tfOn && (toolHasSize(tool) || toolHasOpacity(tool)) && (
                  <div className="draw-phone-sliders">
                    {toolHasSize(tool) && (
                      <div className="draw-phone-slider draw-slider">
                        <ValueEdit className="small draw-value" label={t('brushSize')} min={SIZE_MIN} max={SIZE_MAX} value={size} onChange={(v) => setToolSetting(tool, { size: v })} />
                        <button type="button" className="draw-step" aria-label={t('drawSizeLess')} onClick={() => setToolSetting(tool, { size: step(size, -1, SIZE_MIN, SIZE_MAX) })}>
                          <span aria-hidden>−</span>
                        </button>
                        <RangeBar label={t('brushSize')} min={SIZE_MIN} max={SIZE_MAX} value={size} onChange={(v) => setToolSetting(tool, { size: v })} />
                        <button type="button" className="draw-step" aria-label={t('drawSizeMore')} onClick={() => setToolSetting(tool, { size: step(size, 1, SIZE_MIN, SIZE_MAX) })}>
                          <span aria-hidden>+</span>
                        </button>
                      </div>
                    )}
                    {toolHasOpacity(tool) && (
                      <div className="draw-phone-slider draw-slider">
                        <ValueEdit className="small draw-value" label={t('drawOpacity')} min={Math.round(OPACITY_MIN * 100)} max={100} value={Math.round(opacity * 100)} onChange={(v) => setToolSetting(tool, { opacity: v / 100 })} />
                        <button type="button" className="draw-step" aria-label={t('drawOpacityLess')} onClick={() => setToolSetting(tool, { opacity: step(opacity, -0.05, OPACITY_MIN, 1) })}>
                          <span aria-hidden>−</span>
                        </button>
                        <RangeBar label={t('drawOpacity')} min={Math.round(OPACITY_MIN * 100)} max={100} value={Math.round(opacity * 100)} onChange={(v) => setToolSetting(tool, { opacity: v / 100 })} />
                        <button type="button" className="draw-step" aria-label={t('drawOpacityMore')} onClick={() => setToolSetting(tool, { opacity: step(opacity, 0.05, OPACITY_MIN, 1) })}>
                          <span aria-hidden>+</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <nav className="draw-phone-bar" aria-label={t('drawToolsTitle')} {...lock}>
                <button type="button" className="draw-bar-btn" data-sheet="tools" aria-pressed={sheet === 'tools'} onClick={() => open('tools')} aria-label={t('drawToolsTitle')} title={toolName(tool)}>
                  <Icon name={iconOf(tool)} />
                </button>
                <button
                  type="button"
                  className="draw-bar-btn draw-bar-size"
                  data-sheet={dynamicBrush ? 'brush' : undefined}
                  aria-pressed={dynamicBrush ? sheet === 'brush' : undefined}
                  onClick={() => open(dynamicBrush ? 'brush' : 'tools')}
                  aria-label={dynamicBrush ? cardTitle : t('brushSize')}
                >
                  {/* The brush's sample, as on a PC, not its size again (the slider says it). */}
                  {toolHasSize(tool) ? (
                    <span className="draw-preview draw-bar-preview" aria-hidden>
                      {previewDot}
                    </span>
                  ) : (
                    '-'
                  )}
                </button>
                <button
                  type="button"
                  className="draw-bar-btn draw-bar-color"
                  data-sheet="color"
                  aria-pressed={sheet === 'color'}
                  onClick={() => open('color')}
                  aria-label={t('drawColorTitle')}
                >
                  <span style={{ ['--chip-color' as string]: settings.color }} />
                </button>
                <button type="button" className="draw-bar-btn" aria-pressed={slidersAway} onClick={() => setSlidersAway(!slidersAway)} aria-label={slidersAway ? t('drawShowPanels') : t('drawHidePanels')}>
                  <Icon name={slidersAway ? 'up' : 'down'} />
                </button>
                <button type="button" className="draw-bar-btn draw-bar-layers" data-sheet="layers" aria-pressed={sheet === 'layers'} onClick={() => open('layers')} aria-label={t('drawLayers')}>
                  <i className="draw-bar-layers-back" aria-hidden />
                  <span>{state.layers.length}</span>
                </button>
                <button type="button" className="draw-bar-btn draw-collapse" onClick={() => setExpanded(false)} aria-label={t('drawCollapse')}>
                  <Icon name="left" />
                </button>
              </nav>
            </div>
            {sheetShown.mounted && (
              <div className={`card draw draw-sheet ${sheetShown.className}`} role="dialog" aria-label={sheetTitle[shown]} data-sheet={sheet ?? undefined}>
                <div className="draw-sheet-head">
                  <h3 className="draw-dock-head">
                    {sheetTitle[shown]}
                    {shown === 'layers' && layersTip}
                  </h3>
                  <span className="grow" />
                  <button type="button" className="draw-sheet-close" onClick={() => setSheet(null)} aria-label={t('close')}>
                    <Icon name="close" />
                  </button>
                </div>
                <div className="sk-scroll draw-sheet-body">
                  {/* The tools on one row; picking one closes the sheet (chooseTool). */}
                  {shown === 'tools' && <div className="draw-sheet-tools">{tools}</div>}
                  {shown === 'color' && (
                    <>
                      <div className="draw-full-quick">{colors}</div>
                      {recent}
                    </>
                  )}
                  {shown === 'layers' && <LayersPanel doc={doc} state={state} onClear={() => doc.clear()} onPhoto={pickPhoto} />}
                  {shown === 'picture' && picturePanel}
                  {shown === 'brush' && dynamicBrush && <BrushCard key={dynamicBrush} which={dynamicBrush} />}
                </div>
              </div>
            )}
            {popover}
          </DropZone>,
          document.body,
        )}
      </>
    );
  }

  // A phone's small form: the picture to look at (a tap or ⤢ opens it over the whole screen) and the background; drawn on only there.
  if (phone) {
    return (
      <div className="draw draw-mini stack-sm">
        <div className="draw-main">{canvas}</div>
        {tplPreview}
        <Button variant="primary" className="draw-photo-main draw-photo-wide" onClick={pickPhoto}>
          <Icon name="camera" /> <span className="draw-photo-label">{t('drawPhoto')}</span>
        </Button>
        {photoInput}
        {pictureBad && <Note tone="error">{t('imageUnreadable')}</Note>}
        <div className="draw-bg-row">
          <span className="draw-bg-label small muted">{t('drawBackground')}</span>
          {backgroundPick}
        </div>
      </div>
    );
  }

  return (
    <DropZone className="draw draw-drop-all stack-sm" kinds={['image']} hint={t('drawDropHint')} onFiles={([f]) => addPicture(f!)} onReject={() => setPictureBad(true)}>
      <div className="draw-bar draw-mini-top">
        <span className="draw-optbar-tool" title={tfOn ? t('drawTfTitle') : toolName(tool)}>
          <Icon name={tfOn ? 'transform' : iconOf(tool)} />
          <span className="small">{tfOn ? t('drawTfTitle') : toolName(tool).split(' - ')[0]}</span>
        </span>
        <div className="draw-mini-opts">{tfBar ?? leanOptions}</div>
        <span className="draw-mini-bg">
          <span className="small muted">{t('drawBackground')}</span>
          {backgroundPick}
        </span>
        <span className="draw-mini-end">
          <Button variant="ghost" className="btn-icon" disabled={state.layerEmpty} onClick={() => doc.clear()} title={`${manyLayers ? t('drawClearLayer') : t('drawClear')} (${t('drawClearKey')})`} aria-label={manyLayers ? t('drawClearLayer') : t('drawClear')}>
            <Icon name="trash" />
          </Button>
          <Button variant="ghost" className="btn-icon" disabled={!state.canUndo} onClick={() => doc.undo()} title={t('drawUndo', { mod: MOD_KEY })} aria-label={t('drawUndo', { mod: MOD_KEY })}>
            <Icon name="undo" />
          </Button>
          <Button variant="ghost" className="btn-icon" disabled={!state.canRedo} onClick={() => doc.redo()} title={t('drawRedo', { mod: MOD_KEY })} aria-label={t('drawRedo', { mod: MOD_KEY })}>
            <Icon name="redo" />
          </Button>
        </span>
      </div>
      <div className="draw-main" ref={mainRef}>
        {miniTools}
        {canvas}
        {miniColors}
      </div>
      {tplPreview}
      {(manyLayers || manyFrames) && (
        <div className="draw-layer-chip tiny">
          <span>
            {[
              manyLayers && t('drawLayerChip', { name: activeLayer.name, index: state.layers.indexOf(activeLayer) + 1, count: state.layers.length }),
              manyFrames && t('drawFrameChip', { index: state.frames.indexOf(state.activeFrame) + 1, count: state.frames.length }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span className="grow" />
          <span className="muted">{t(manyFrames ? 'drawFramesOnlyFull' : 'drawLayersOnlyFull')}</span>
        </div>
      )}
      {pictureBad && <Note tone="error">{t('imageUnreadable')}</Note>}
      {popover}
      {colorsCard}
    </DropZone>
  );
});

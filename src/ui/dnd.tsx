import { useEffect, useRef, useState, type DragEvent as ReactDragEvent, type ReactNode } from 'react';

/** What a drop target takes. */
export type FileKind = 'image' | 'audio' | 'subspace';

const IMAGE = /^image\/(png|webp|jpeg|gif)$/;
const IMAGE_EXT = /\.(png|webp|jpe?g|gif)$/i;
const AUDIO_EXT = /\.(mp3|ogg|oga|wav|m4a|aac|flac|webm|opus)$/i;

export function fileKind(file: File): FileKind | null {
  if (/\.subspace$/i.test(file.name)) return 'subspace';
  if (IMAGE.test(file.type) || (!file.type && IMAGE_EXT.test(file.name))) return 'image';
  if (file.type.startsWith('audio/') || AUDIO_EXT.test(file.name)) return 'audio';
  if (/\.zip$/i.test(file.name) || file.type === 'application/zip') return 'subspace';
  return null;
}

/** Files carried by a drag (not text, links or our own list items). */
function carriesFiles(dt: DataTransfer | null): boolean {
  return !!dt && [...dt.types].includes('Files');
}

/**
 * During a drag only the MIME types are visible (and not in every browser). Says "no" only when
 * the types are known and none can match, so the target can stay quiet for the wrong kind.
 */
function mightAccept(dt: DataTransfer, kinds: readonly FileKind[]): boolean {
  const types = [...dt.items].filter((i) => i.kind === 'file').map((i) => i.type);
  if (!types.length) return true;
  return types.some(
    (t) =>
      t === '' ||
      (kinds.includes('image') && IMAGE.test(t)) ||
      // .webm / .ogg songs are often labelled video/* by the browser.
      (kinds.includes('audio') && /^(audio|video)\//.test(t)) ||
      (kinds.includes('subspace') && /zip|octet-stream/.test(t)),
  );
}

function pickFiles(dt: DataTransfer, kinds: readonly FileKind[], multiple: boolean): File[] {
  const files = [...dt.files].filter((f) => {
    const k = fileKind(f);
    return k !== null && kinds.includes(k);
  });
  return multiple ? files : files.slice(0, 1);
}

export interface FileDropOptions {
  kinds: readonly FileKind[];
  onFiles(files: File[], event: DragEvent): void;
  /** Files were dropped, but none of the accepted kind. */
  onReject?(): void;
  disabled?: boolean;
  multiple?: boolean;
}

/**
 * Makes an element a file drop target. Spread `handlers` on it; `active` is true while files
 * hover over it. Drops are stopped here, so a screen-wide target around it doesn't also get them.
 */
export function useFileDrop(opts: FileDropOptions) {
  const [active, setActive] = useState(false);
  const depth = useRef(0);
  const latest = useRef(opts);
  latest.current = opts;

  const reset = () => {
    depth.current = 0;
    setActive(false);
  };

  const handlers = {
    onDragEnter(e: ReactDragEvent) {
      const o = latest.current;
      if (o.disabled || !carriesFiles(e.dataTransfer) || !mightAccept(e.dataTransfer, o.kinds)) return;
      e.preventDefault();
      e.stopPropagation();
      depth.current += 1;
      setActive(true);
    },
    onDragOver(e: ReactDragEvent) {
      if (!depth.current) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave(e: ReactDragEvent) {
      if (!depth.current) return;
      e.stopPropagation();
      depth.current -= 1;
      if (depth.current <= 0) reset();
    },
    onDrop(e: ReactDragEvent) {
      if (!depth.current) return;
      e.preventDefault();
      e.stopPropagation();
      reset();
      const o = latest.current;
      const files = pickFiles(e.dataTransfer, o.kinds, o.multiple ?? false);
      if (files.length) o.onFiles(files, e.nativeEvent);
      else o.onReject?.();
    },
  };
  return { active, handlers };
}

/** A block that accepts dropped files and shows a hint over itself while they hover. */
export function DropZone(props: FileDropOptions & { hint: string; className?: string; children: ReactNode }) {
  const { active, handlers } = useFileDrop(props);
  return (
    <div className={`drop-zone ${props.className ?? ''}`} data-drop={active || undefined} {...handlers}>
      {props.children}
      {active && (
        <div className="drop-hint" aria-hidden>
          <span>{props.hint}</span>
        </div>
      )}
    </div>
  );
}

/**
 * The whole window as a drop target (a screen's main action, e.g. importing a .subspace).
 * Local DropZones inside take precedence. Returns whether files hover over the window.
 */
export function useWindowFileDrop(opts: FileDropOptions): boolean {
  const [active, setActive] = useState(false);
  const latest = useRef(opts);
  latest.current = opts;
  const disabled = !!opts.disabled;

  useEffect(() => {
    if (disabled) return;
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer || !carriesFiles(e.dataTransfer) || !mightAccept(e.dataTransfer, latest.current.kinds)) return;
      depth += 1;
      setActive(true);
    };
    const over = (e: DragEvent) => {
      if (!depth || !e.dataTransfer) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    };
    const leave = () => {
      if (!depth) return;
      depth -= 1;
      if (!depth) setActive(false);
    };
    const drop = (e: DragEvent) => {
      if (!depth || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setActive(false);
      const o = latest.current;
      const files = pickFiles(e.dataTransfer, o.kinds, o.multiple ?? false);
      if (files.length) o.onFiles(files, e);
      else o.onReject?.();
    };
    const end = () => {
      depth = 0;
      setActive(false);
    };
    document.addEventListener('dragenter', enter);
    document.addEventListener('dragover', over);
    document.addEventListener('dragleave', leave);
    document.addEventListener('drop', drop);
    window.addEventListener('dragend', end);
    return () => {
      document.removeEventListener('dragenter', enter);
      document.removeEventListener('dragover', over);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('drop', drop);
      window.removeEventListener('dragend', end);
      setActive(false);
    };
  }, [disabled]);

  return active && !disabled;
}

/** Full-window hint shown while a screen-wide drop target is armed. */
export function DropOverlay(props: { active: boolean; hint: string }) {
  if (!props.active) return null;
  return (
    <div className="drop-overlay" aria-hidden>
      <div className="drop-overlay-card">{props.hint}</div>
    </div>
  );
}

/**
 * A file dropped anywhere nothing takes it would make the browser open it in place of the app
 * (and lose the session). Refuse such drops instead.
 */
export function guardStrayFileDrops(): void {
  const refuse = (e: DragEvent) => {
    if (e.defaultPrevented || !carriesFiles(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  };
  window.addEventListener('dragover', refuse);
  window.addEventListener('drop', refuse);
}

/**
 * Reordering a list by dragging its rows. `rowProps(i)` goes on each row; `onMove(from, to)`
 * fires on drop. `overIndex`/`dragIndex` let the rows draw where the item will land.
 */
export function useReorder(onMove: (from: number, to: number) => void) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const MIME = 'application/x-antivoid-row';
  const rowProps = (i: number) => ({
    draggable: true,
    onDragStart(e: ReactDragEvent) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(MIME, String(i));
      setDragIndex(i);
    },
    onDragOver(e: ReactDragEvent) {
      if (dragIndex === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (overIndex !== i) setOverIndex(i);
    },
    onDrop(e: ReactDragEvent) {
      if (dragIndex === null) return;
      e.preventDefault();
      if (dragIndex !== i) onMove(dragIndex, i);
      setDragIndex(null);
      setOverIndex(null);
    },
    onDragEnd() {
      setDragIndex(null);
      setOverIndex(null);
    },
    'data-dragging': dragIndex === i || undefined,
    'data-drop-before': dragIndex !== null && overIndex === i && dragIndex > i ? true : undefined,
    'data-drop-after': dragIndex !== null && overIndex === i && dragIndex < i ? true : undefined,
  });
  return { rowProps, dragging: dragIndex !== null };
}
